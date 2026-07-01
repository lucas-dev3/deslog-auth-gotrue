/**
 * Reprodução da causa-raiz — roda com `npm run repro`.
 *
 * Cenário A: refresh SEM proteção (bate direto no GoTrue mockado). Duas requisições
 *            concorrentes com o mesmo token → uma toma reuse e a FAMÍLIA é revogada
 *            (deslog de tudo). É o bug de produção reproduzido.
 *
 * Cenário B: o MESMO ataque contra o RefreshService (single-flight + grace).
 *            As duas sobrevivem e a família continua viva.
 */
import {
  RefreshTokenStore,
  ReuseDetectedError,
} from '../src/auth/refresh/refresh-token.store';
import { RefreshService } from '../src/auth/refresh/refresh.service';
import { AuthEvent } from '../src/auth/events/auth.events';

async function cenarioSemProtecao() {
  console.log('\n=== Cenário A — SEM proteção (bug de produção) ===');
  const store = new RefreshTokenStore();
  const { refreshToken, familyId } = store.createSession('user-1');

  const results = await Promise.allSettled([
    store.rotate(refreshToken),
    store.rotate(refreshToken),
  ]);

  results.forEach((r, i) => {
    if (r.status === 'fulfilled') {
      console.log(`  req#${i + 1}: OK  → novo token ...${r.value.token.slice(-8)}`);
    } else {
      const reason = r.reason instanceof ReuseDetectedError ? 'REUSE DETECTED' : r.reason.name;
      console.log(`  req#${i + 1}: FALHOU → ${reason}`);
    }
  });
  console.log(`  família revogada? ${store.isFamilyRevoked(familyId)}  <-- deslog de TODAS as abas`);
}

async function cenarioComProtecao() {
  console.log('\n=== Cenário B — COM single-flight + grace ===');
  const store = new RefreshTokenStore();
  const events: AuthEvent[] = [];
  const service = new RefreshService(store, { onEvent: (e) => events.push(e) });
  const { refreshToken, familyId } = store.createSession('user-1');

  const results = await Promise.allSettled([
    service.refresh(refreshToken),
    service.refresh(refreshToken),
  ]);

  results.forEach((r, i) => {
    if (r.status === 'fulfilled') {
      console.log(`  req#${i + 1}: OK  → sessão viva (token ...${r.value.refreshToken.slice(-8)})`);
    } else {
      console.log(`  req#${i + 1}: FALHOU → ${r.reason.name}`);
    }
  });
  console.log(`  família revogada? ${store.isFamilyRevoked(familyId)}  <-- sessão preservada`);
  console.log('  eventos estruturados emitidos:');
  events
    .filter((e) => e.event === 'refresh')
    .forEach((e) => console.log(`    ${JSON.stringify(e)}`));
}

async function main() {
  await cenarioSemProtecao();
  await cenarioComProtecao();
  console.log('');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
