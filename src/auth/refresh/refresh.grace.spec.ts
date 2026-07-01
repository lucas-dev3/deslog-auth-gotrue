import { RefreshTokenStore, ReuseDetectedError } from './refresh-token.store';
import { RefreshService } from './refresh.service';

/**
 * Ciclo 3 — janela de tolerância (grace window) e seu LIMITE de segurança.
 *
 * Cobre a aba atrasada: uma request que chega DEPOIS que a rotação terminou
 * (não estava mais "em voo", então single-flight não a pega). E prova que a
 * tolerância é curta e escopada — passada a janela, um token reapresentado
 * volta a disparar a detecção de reuso do GoTrue.
 */
describe('RefreshService — grace window e limite de segurança', () => {
  it('aba atrasada reapresenta o token rotacionado DENTRO da janela: recebe a mesma sessão', async () => {
    let clock = 1_000;
    const store = new RefreshTokenStore();
    const service = new RefreshService(store, {
      graceWindowMs: 5_000,
      now: () => clock,
    });
    const initial = store.createSession('user-1');

    const first = await service.refresh(initial.refreshToken);

    clock += 2_000; // ainda dentro da janela de 5s
    const late = await service.refresh(initial.refreshToken);

    expect(late.refreshToken).toBe(first.refreshToken);
    expect(store.isFamilyRevoked(initial.familyId)).toBe(false);
  });

  it('FORA da janela, reapresentar o token rotacionado dispara a detecção de reuso', async () => {
    let clock = 1_000;
    const store = new RefreshTokenStore();
    const service = new RefreshService(store, {
      graceWindowMs: 5_000,
      now: () => clock,
    });
    const initial = store.createSession('user-1');

    await service.refresh(initial.refreshToken);

    clock += 10_000; // janela expirou → segurança volta a valer

    await expect(service.refresh(initial.refreshToken)).rejects.toBeInstanceOf(
      ReuseDetectedError,
    );
    expect(store.isFamilyRevoked(initial.familyId)).toBe(true);
  });
});
