import { RefreshTokenStore } from './refresh-token.store';
import { RefreshService } from './refresh.service';
import { AuthEvent } from '../events/auth.events';

/**
 * Ciclo 5 — a observabilidade precisa deixar a corrida VISÍVEL nos logs.
 *
 * Os eventos são o instrumento de diagnóstico: distinguem rotação normal,
 * carona no single-flight, reuso dentro da janela e rejeição — cada um com
 * família/usuário para correlação.
 */
describe('RefreshService — observabilidade', () => {
  const collect = () => {
    const events: AuthEvent[] = [];
    return { events, sink: (e: AuthEvent) => events.push(e) };
  };

  it('emite outcome "rotated" numa rotação normal', async () => {
    const { events, sink } = collect();
    const store = new RefreshTokenStore();
    const service = new RefreshService(store, { onEvent: sink });
    const initial = store.createSession('user-1');

    await service.refresh(initial.refreshToken);

    const refreshEvents = events.filter((e) => e.event === 'refresh');
    expect(refreshEvents).toHaveLength(1);
    expect(refreshEvents[0]).toMatchObject({
      outcome: 'rotated',
      userId: 'user-1',
      familyId: initial.familyId,
    });
  });

  it('em duas requisições concorrentes, uma rotaciona e a outra faz "single_flight_joined"', async () => {
    const { events, sink } = collect();
    const store = new RefreshTokenStore();
    const service = new RefreshService(store, { onEvent: sink });
    const initial = store.createSession('user-1');

    await Promise.all([
      service.refresh(initial.refreshToken),
      service.refresh(initial.refreshToken),
    ]);

    const outcomes = events
      .filter((e) => e.event === 'refresh')
      .map((e) => (e as { outcome: string }).outcome)
      .sort();
    expect(outcomes).toEqual(['rotated', 'single_flight_joined']);
  });

  it('emite outcome "rejected" com reason quando o reuso é detectado fora da janela', async () => {
    let clock = 1_000;
    const { events, sink } = collect();
    const store = new RefreshTokenStore();
    const service = new RefreshService(store, {
      onEvent: sink,
      graceWindowMs: 1_000,
      now: () => clock,
    });
    const initial = store.createSession('user-1');

    await service.refresh(initial.refreshToken);
    clock += 5_000;
    await service.refresh(initial.refreshToken).catch(() => undefined);

    const rejected = events.find(
      (e) => e.event === 'refresh' && e.outcome === 'rejected',
    );
    expect(rejected).toBeDefined();
    expect((rejected as { reason?: string }).reason).toBe('ReuseDetectedError');
  });
});
