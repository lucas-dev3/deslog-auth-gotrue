# Deslog aleatório: correção pelo backend (NestJS)

Este é o bug do deslog aleatório: numa plataforma que usa **Supabase (GoTrue)**,
com sessão por cookie httpOnly no Next.js App Router e API/Worker/Front dividindo o
mesmo segredo de assinatura, os usuários caíam sem hora marcada. Ataquei o problema
**pelo backend/autenticação**. O GoTrue está **mockado**, fielmente o suficiente pra
reproduzir o bug e provar a correção com teste, que era o que eu queria antes de
escrever qualquer linha de solução.

Resumo do que encontrei e fiz: a causa que consegui reproduzir é o **refresh token de
uso único sendo rotacionado por requisições concorrentes**. Corrigi com um
`RefreshService` resistente a concorrência com **single-flight + grace window**, e provei
com 20 testes, incluindo um que reproduz o bug antes da correção. Existe uma segunda
causa provável, no front/SSR, que não corrigi aqui mas explico abaixo porque ela dá
exatamente o mesmo sintoma.

---

## O problema

Os usuários deslogavam sem padrão de tempo, às vezes ao trocar de aba ou depois de um
tempo parado. Quando fui atrás, o que explicou tudo foi como o GoTrue trata o refresh
token: ele é de uso único e rotaciona. Um refresh bem-sucedido lê o token `R1`, marca
`R1` como revogado e emite um `R2` novo na mesma família de sessão.

Entre "ler `R1` como válido" e "marcar `R1` como revogado" existe uma janelinha, o
round-trip com o banco. Se o mesmo login está aberto em duas abas, as duas guardam o
mesmo `R1`. Quando o access token expira, ou pior, quando você volta o foco na aba
depois de um tempo parado e várias coisas disparam refresh de uma vez, o "thundering
herd", as duas mandam `refresh(R1)` quase juntas:

```
Aba A: refresh(R1) ─┐
Aba B: refresh(R1) ─┤  (concorrentes)
                    │
Aba A chega 1º → revoga R1, emite R2                       ✅
Aba B reapresenta R1 (já revogado) → "reuse detected"      ❌
        → GoTrue REVOGA A FAMÍLIA inteira → cai tudo
```

O que transforma "uma request falhou" em "deslogou de todas as abas" é a detecção de
reuso do GoTrue: ao ver um token já rotacionado sendo reapresentado, ele assume possível
roubo e revoga a família inteira daquela sessão. Não os tokens de outros usuários, só
aquela família. Por isso o usuário some de todas as abas de uma vez.

Isso bate com os três sintomas do enunciado. "Sem padrão de tempo" porque depende do
timing da corrida, não do TTL. "Ao trocar de aba ou dispositivo" porque são as duas abas
com o mesmo `R1`. "Depois de um período inativo" porque o access já expirou e, ao focar,
vários disparam refresh ao mesmo tempo.

Antes de corrigir, reproduzi. O `npm run repro` mostra o cenário sem proteção falhando
com `REUSE DETECTED` e a família revogada, e o teste `refresh.concurrency.spec.ts` falha
contra a implementação ingênua com `isFamilyRevoked === true`. Ou seja, a hipótese estava
certa.

---

## A correção: single-flight + grace window

Escolhi duas defesas que se complementam, e escolhi de propósito as mais simples que
resolvem o caso real sem exigir infra nova.

**Single-flight.** Se várias requisições chegam com o mesmo `R1` e uma rotação já está
em voo, as outras não batem no GoTrue de novo: elas esperam e recebem o mesmo
resultado. Isso mata o thundering herd, que é o caso mais comum: o mesmo cliente
disparando refresh várias vezes quase junto.

**Grace window.** Quando a rotação termina, eu mantenho `R1` mapeado pra sessão
resultante por uma janela curta, 10s por padrão. Uma aba atrasada que reapresenta `R1`
logo depois, quando o single-flight já não a pega mais, recebe a **mesma sessão** em
vez de disparar a detecção de reuso.

As duas juntas cobrem os dois recortes da corrida: a sobreposição em voo, que o
single-flight resolve, e a reapresentação logo em seguida, que a grace resolve. O
resultado é que requisições concorrentes
nunca produzem uma segunda chamada de rotação pro mesmo token, então o GoTrue nunca vê o
"reuso" que revogaria a família; e a aba que "perdeu" a corrida sai com uma sessão
válida em vez de um 401.

Fiz questão de não abrir mão da segurança. A janela é curta e **escopada ao token
específico**, não é um "aceita qualquer coisa". Fora da janela, o token realmente morre
e a detecção de reuso volta a valer: um token roubado e reapresentado mais tarde continua
sendo bloqueado e derruba a família. Isso está provado em `refresh.grace.spec.ts`, no
caso que reapresenta o token **fora** da janela e espera a detecção disparar.

Vale dizer que isso não é um truque exótico: o próprio GoTrue tem um *reuse interval* com
a mesma ideia. Eu só repliquei o conceito de forma explícita e controlada no backend, que
era o que o enunciado pedia pra justificar.

---

## Outras causas prováveis que eu considerei

Não quis assumir que a corrida era a única explicação, porque nesse stack existem outras
coisas que produzem **o mesmo sintoma** de deslog. A que eu considero co-dominante com a
corrida vive no front/SSR:

**Cookie perdido no Server Component.** No Next.js App Router, Server Components **não
podem escrever cookies**: só Route Handler, Server Action e middleware podem. Se o
`@supabase/ssr` dispara o refresh durante o render de um RSC, o GoTrue rotaciona o token
normal, mas o `Set-Cookie` do token novo é **silenciosamente descartado** pelo framework.
A próxima requisição ainda manda o `R1` antigo, já revogado, e cai na mesma detecção de
reuso: mesma família revogada, mesmo deslog. É idêntico ao sintoma da corrida, mas a
origem é outra: não é concorrência entre abas, é um cookie que nunca foi persistido.

Isso importa por um motivo prático: a minha correção de backend **mascara** essa segunda
causa por um tempo, já que a grace window aceitaria o `R1` reapresentado, mas **não resolve**:
o cookie continua defasado e o problema volta assim que a janela fecha. A correção real
dela é no front: mover o refresh pro middleware (`updateSession`) ou Route Handler, onde
o `Set-Cookie` é honrado, e garantir que o middleware propague o cookie pros dois lados:
a response do browser **e** a request que segue pros componentes abaixo. Essa é a
pegadinha clássica do `@supabase/ssr`.

Além dessa, deixei mapeadas outras hipóteses menores que os logs daqui conseguiriam
isolar em produção: **cookie chunking dessincronizado** do `@supabase/ssr`; **duas fontes
de verdade**, cookie SSR vs. `localStorage` do `supabase-js`; **drift do segredo** de
assinatura entre réplicas; e **clock skew** entre servidores. As duas últimas eu mitigo
direto no guard, com algoritmo travado, segredo e `clockTolerance`. As de front/SSR ficam
fora do escopo deste backend mockado, mas o `reason` estruturado de cada 401 aponta pra
qual delas olhar.

---

## Como rodar

```bash
npm install
npm test           # 17 testes unitários
npm run test:e2e   # 3 testes e2e (fluxo HTTP real)
npm run repro      # reproduz o bug (sem proteção) vs. a correção, lado a lado
npm run lint       # ESLint (config oficial do Nest, typed)
npm run start:dev  # sobe a API em http://localhost:3000
```

Com a API no ar, a documentação interativa do Scalar fica em
`http://localhost:3000/reference`, navegável e com "try it", e o spec OpenAPI 3.0 cru,
gerado dos decorators, em `http://localhost:3000/openapi.json`.

Pra testar o fluxo na mão:

```bash
# login (mock) → devolve access_token + refresh_token
curl -sX POST localhost:3000/auth/login -H 'content-type: application/json' -d '{"userId":"user-1"}'

# refresh
curl -sX POST localhost:3000/auth/refresh -H 'content-type: application/json' -d '{"refresh_token":"<TOKEN>"}'

# rota protegida
curl -s localhost:3000/auth/me -H 'authorization: Bearer <ACCESS_TOKEN>'
```

O projeto foi gerado com `nest new`, na estrutura oficial do Nest CLI 11: specs de unidade
em `src/**/*.spec.ts` e e2e em `test/**/*.e2e-spec.ts`, 20 testes no total.

---

## Como está arquitetado

Organizei por subdomínio, deixando o **refresh**, que é o coração do bug, isolado
no seu próprio diretório, com o mock do GoTrue ao lado dele.

```
src/auth/
  auth.module.ts             Fiação (DI por fábrica)
  auth.controller.ts         POST /auth/login, POST /auth/refresh, GET /auth/me
  auth.config.ts             Segredo, TTLs, janela de grace, clockTolerance
  dto/                       LoginDto, RefreshDto, TokenPairDto (schemas OpenAPI)
  refresh/
    refresh.service.ts       A correção: single-flight + grace window
    refresh-token.store.ts   Mock fiel do GoTrue (rotação de uso único + reuse detection)
    refresh.*.spec.ts        Base, concorrência, grace/segurança, observabilidade
  jwt/
    jwt.verifier.ts          Validação de JWT (assinatura, exp, clock skew, alg travado)
    jwt.guard.ts             CanActivate do Nest + emissão de auth_rejected
    access-token.service.ts  Assinatura do access token (HS256)
    jwt.*.spec.ts            Verifier e guard
  events/
    auth.events.ts           Tipos + sink dos logs estruturados
test/auth.e2e-spec.ts        3 testes e2e (fluxo HTTP real)
scripts/repro.ts             Reprodução bug vs. correção no terminal
```

Três peças merecem contexto além do mapa:

O **`refresh-token.store.ts`** é o mock do GoTrue, e fiz ele fiel de propósito: rotação
de uso único, revogação de família na detecção de reuso, e até uma latência simulada de
round-trip, o `storeLatencyMs` de 5ms: é dentro dessa latência que a corrida acontece. Sem
ela, o bug não reproduziria de forma determinística.

O **guard de JWT**, nos arquivos `jwt.verifier.ts` e `jwt.guard.ts`, valida assinatura com
o segredo compartilhado, `exp` com tolerância a clock skew de 30s no `clockTolerance`, e
algoritmo travado numa allowlist `HS256`, o que rejeita `alg:none` e troca de algoritmo,
que é um vetor clássico de bypass de assinatura. Cada rejeição sai com um motivo
estruturado: `expired`, `invalid_signature`, `algorithm_not_allowed`, `malformed` ou
`missing_token`.

Os **eventos**, no `auth.events.ts`, não são `console.log`: são logs estruturados, uma
linha JSON por evento, e existem pra fazer diagnóstico diferencial. O refresh emite um
`outcome`, que é `rotated`, `single_flight_joined`, `reused_within_grace` ou `rejected`, e
os 401 emitem `reason` + `path`. É esse campo que, num Datadog/Loki, separa "foi a corrida" de
"foi cookie perdido no RSC" de "foi drift de segredo" sem precisar chutar. O sink é
injetável, então em teste eu coleto os eventos num array e faço asserção em cima deles.

A fiação é toda por fábrica no `auth.module.ts`, e os parâmetros de segredo, TTLs, janela
e tolerância ficam centralizados no `auth.config.ts` lendo de env com default de dev.

---

## Como isso evolui daqui

O single-flight é **in-process**. Ele resolve o caso real, que é o mesmo cliente disparando
refresh várias vezes quase junto, mas num ambiente multi-instância abas diferentes podem
cair em pods diferentes, e o dedupe local de um pod não enxerga o do outro. A evolução
natural, e eu já deixei a arquitetura pronta pra ela, é promover a coordenação pro Redis:
o lock por `familyId`/`refreshToken` vira um lock distribuído com `SET NX PX` ou Redlock,
pra só uma rotação por vez no cluster, e a grace window vira um registro compartilhado com
`SETEX` do `token_anterior → sessão`, tolerando a reapresentação em qualquer instância.

Como o `RefreshService` já está atrás de uma interface e a fiação é por fábrica, isso é
uma implementação `RedisRefreshCoordinator` nova por trás do mesmo contrato: nada no
controller ou nos testes muda. Preferi não trazer o Redis agora porque ele é a evolução
pra multi-pod, não um pré-requisito pra corrigir o bug, e queria manter o projeto rodável
com `npm install && npm test`, sem infra.

Os outros passos que eu encadearia depois: cobrir a segunda causa, a do RSC, de fato no
front; mover a config de secret pra um gerenciador de segredo real, já que hoje é env com
default de dev; e, se o volume pedir, trocar o `storeLatencyMs` do mock por um cliente GoTrue
de verdade, mantendo os mesmos testes de concorrência como rede de segurança da migração.

---

## Bibliotecas usadas

Runtime:

- **`@nestjs/common`, `@nestjs/core`, `@nestjs/platform-express`** (v11): o framework;
  DI, módulos, guards e o servidor HTTP, com Express por baixo.
- **`jsonwebtoken`**: assinatura e verificação do access token (HS256), com
  `clockTolerance` e allowlist de algoritmo.
- **`@nestjs/swagger`**: gera o OpenAPI a partir dos decorators (`@ApiOperation`,
  `@ApiResponse`, DTOs com `@ApiProperty`).
- **`@scalar/nestjs-api-reference`**: a UI da doc interativa em `/reference`, consumindo
  o `/openapi.json`.
- **`reflect-metadata`**: metadados de decorator, exigido pelo Nest e pelo Swagger.
- **`rxjs`**: dependência transitiva do Nest, sem uso direto de Observable na regra.

Desenvolvimento e teste:

- **`jest` + `ts-jest`**: os 17 testes de unidade.
- **`supertest`**: os 3 testes e2e, batendo HTTP de verdade contra a app.
- **`@nestjs/testing`**: o `TestingModule` pra montar a DI nos testes.
- **`ts-node`**: roda o `scripts/repro.ts` direto, sem build.
- **`typescript`, `typescript-eslint`, `eslint`, `prettier`**: tipagem e o lint typed da
  config oficial do Nest.
- **`@nestjs/cli`**: build e scaffold.

Deliberadamente **não** usei `class-validator`/`class-transformer`: a validação de entrada
é manual e explícita no controller, pra manter a superfície pequena e o fluxo fácil de
auditar. Os DTOs existem pelo schema do OpenAPI, não pra validação por
decorator.
