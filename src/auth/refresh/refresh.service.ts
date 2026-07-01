import { RefreshTokenStore } from './refresh-token.store';
import { AuthEventSink } from '../events/auth.events';

export interface Session {
  userId: string;
  sessionId: string;
  familyId: string;
  refreshToken: string;
}

export interface RefreshServiceOptions {
  /** Quanto tempo um token recém-rotacionado ainda é aceito (tolerância a requisições atrasadas). */
  graceWindowMs?: number;
  /** Relógio injetável — facilita testar a expiração da janela sem esperar tempo real. */
  now?: () => number;
  /** Destino dos eventos estruturados de refresh (observabilidade). */
  onEvent?: AuthEventSink;
}

interface GraceEntry {
  session: Session;
  expiresAt: number;
}

/**
 * RefreshService resistente a concorrência.
 *
 * Estratégia (explícita, conforme o enunciado): SINGLE-FLIGHT + GRACE WINDOW.
 *
 *  1) Single-flight — se várias requisições apresentam o MESMO refresh token e uma
 *     rotação já está em voo, todas "pegam carona" no mesmo resultado, em vez de
 *     baterem no GoTrue e disputarem a rotação. Mata o "thundering herd" de abas
 *     que voltam do foco ao mesmo tempo.
 *
 *  2) Grace window — quando a rotação termina, o token apresentado fica mapeado
 *     para a sessão resultante por uma janela curta. Uma aba atrasada que
 *     reapresenta o token JÁ rotacionado (fora do voo) recebe a MESMA sessão em
 *     vez de disparar a detecção de reuso (que derrubaria a família inteira).
 *
 * Segurança preservada: a janela é curta e escopada ao token específico. Passada a
 * janela, o token realmente morre e a detecção de reuso do GoTrue volta a valer —
 * um token roubado e reapresentado mais tarde continua sendo bloqueado.
 *
 * Limite conhecido: single-flight é in-process. Em cluster multi-instância, as
 * abas podem cair em pods diferentes — aí a mesma chave (token/família) deve ser
 * coordenada por um lock distribuído no Redis. Ver README.
 */
export class RefreshService {
  private readonly inFlight = new Map<string, Promise<Session>>();
  private readonly grace = new Map<string, GraceEntry>();
  private readonly graceWindowMs: number;
  private readonly now: () => number;
  private readonly emit: AuthEventSink;

  constructor(
    private readonly store: RefreshTokenStore,
    options: RefreshServiceOptions = {},
  ) {
    this.graceWindowMs = options.graceWindowMs ?? 10_000;
    this.now = options.now ?? Date.now;
    this.emit = options.onEvent ?? (() => undefined);
  }

  async refresh(presentedRefreshToken: string): Promise<Session> {
    const startedAt = this.now();

    // 2) Grace window — token recém-rotacionado reapresentado dentro da janela.
    const cached = this.grace.get(presentedRefreshToken);
    if (cached && cached.expiresAt > this.now()) {
      this.emit({
        event: 'refresh',
        outcome: 'reused_within_grace',
        userId: cached.session.userId,
        sessionId: cached.session.sessionId,
        familyId: cached.session.familyId,
        latencyMs: this.now() - startedAt,
      });
      return cached.session;
    }

    // 1) Single-flight — já existe rotação em voo para este token.
    const existing = this.inFlight.get(presentedRefreshToken);
    if (existing) {
      const session = await existing;
      this.emit({
        event: 'refresh',
        outcome: 'single_flight_joined',
        userId: session.userId,
        sessionId: session.sessionId,
        familyId: session.familyId,
        latencyMs: this.now() - startedAt,
      });
      return session;
    }

    const promise = this.rotateAndTrack(presentedRefreshToken, startedAt);
    this.inFlight.set(presentedRefreshToken, promise);
    return promise;
  }

  private async rotateAndTrack(
    presentedRefreshToken: string,
    startedAt: number,
  ): Promise<Session> {
    try {
      const rotated = await this.store.rotate(presentedRefreshToken);
      const session: Session = {
        userId: rotated.userId,
        sessionId: rotated.sessionId,
        familyId: rotated.familyId,
        refreshToken: rotated.token,
      };
      this.grace.set(presentedRefreshToken, {
        session,
        expiresAt: this.now() + this.graceWindowMs,
      });
      this.emit({
        event: 'refresh',
        outcome: 'rotated',
        userId: session.userId,
        sessionId: session.sessionId,
        familyId: session.familyId,
        latencyMs: this.now() - startedAt,
      });
      return session;
    } catch (err) {
      this.emit({
        event: 'refresh',
        outcome: 'rejected',
        reason: err instanceof Error ? err.name : 'unknown',
        latencyMs: this.now() - startedAt,
      });
      throw err;
    } finally {
      this.inFlight.delete(presentedRefreshToken);
    }
  }
}
