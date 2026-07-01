import { RefreshTokenStore } from './refresh-token.store';
import { RefreshService } from './refresh.service';

/**
 * Ciclo 2 — a CAUSA-RAIZ, reproduzida.
 *
 * Cenário real: o mesmo login aberto em duas abas/dispositivos. O access token
 * expira; ao voltar o foco, AMBAS disparam refresh com o MESMO refresh token
 * quase ao mesmo tempo.
 *
 * Comportamento correto esperado: as duas requisições concorrentes devem
 * terminar com uma sessão válida. NENHUMA pode invalidar a da outra, e a
 * família de sessão NÃO pode ser revogada.
 *
 * Contra o refresh ingênuo (rotação de uso único sem proteção), este teste
 * FALHA — e é essa falha que confirma, com dado, a hipótese do enunciado.
 */
describe('RefreshService — refresh concorrente (a causa-raiz do deslogamento)', () => {
  let store: RefreshTokenStore;
  let service: RefreshService;

  beforeEach(() => {
    store = new RefreshTokenStore();
    service = new RefreshService(store);
  });

  it('duas requisições concorrentes com o mesmo token: ambas sobrevivem', async () => {
    const initial = store.createSession('user-1');

    const [a, b] = await Promise.all([
      service.refresh(initial.refreshToken),
      service.refresh(initial.refreshToken),
    ]);

    expect(a.userId).toBe('user-1');
    expect(b.userId).toBe('user-1');
    expect(a.refreshToken).toBeDefined();
    expect(b.refreshToken).toBeDefined();
  });

  it('refresh concorrente NÃO revoga a família de sessão', async () => {
    const initial = store.createSession('user-1');

    await Promise.allSettled([
      service.refresh(initial.refreshToken),
      service.refresh(initial.refreshToken),
    ]);

    expect(store.isFamilyRevoked(initial.familyId)).toBe(false);
  });
});
