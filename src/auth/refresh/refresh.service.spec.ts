import { RefreshTokenStore } from './refresh-token.store';
import { RefreshService } from './refresh.service';

/**
 * Ciclo 1 — comportamento base do GoTrue (rotação de refresh token de uso único).
 *
 * Aqui NÃO estamos testando concorrência ainda. Só fixamos o contrato "normal":
 * um refresh troca o refresh token antigo por um novo e devolve uma sessão válida.
 * Esse é o terreno onde o bug de corrida vai aparecer no Ciclo 2.
 */
describe('RefreshService — comportamento base (rotação de uso único)', () => {
  let store: RefreshTokenStore;
  let service: RefreshService;

  beforeEach(() => {
    store = new RefreshTokenStore();
    service = new RefreshService(store);
  });

  it('rotaciona o refresh token e devolve uma sessão nova', async () => {
    const initial = store.createSession('user-1');

    const session = await service.refresh(initial.refreshToken);

    expect(session.userId).toBe('user-1');
    expect(session.refreshToken).toBeDefined();
    expect(session.refreshToken).not.toBe(initial.refreshToken);
  });

  it('mantém a mesma família de sessão ao rotacionar', async () => {
    const initial = store.createSession('user-1');

    const session = await service.refresh(initial.refreshToken);

    expect(session.familyId).toBe(initial.familyId);
  });
});
