import { randomUUID } from 'crypto';

/**
 * Mock do GoTrue/Supabase — store de refresh tokens com rotação de USO ÚNICO.
 *
 * Reproduz fielmente o comportamento que causa o deslogamento em produção:
 *  - cada refresh token só pode ser usado UMA vez;
 *  - ao rotacionar, o token apresentado é revogado e um novo é emitido na mesma família;
 *  - se um token JÁ REVOGADO é reapresentado, o GoTrue interpreta como possível
 *    roubo de token ("reuse detection") e revoga a FAMÍLIA inteira — derrubando
 *    todas as sessões daquele login de uma vez.
 *
 * É exatamente essa reação agressiva que transforma "uma request atrasada" em
 * "usuário deslogado de tudo".
 */

export interface StoredRefreshToken {
  token: string;
  userId: string;
  sessionId: string;
  familyId: string;
  revoked: boolean;
  replacedBy?: string;
  createdAt: number;
}

export interface NewSessionRecord {
  refreshToken: string;
  userId: string;
  sessionId: string;
  familyId: string;
}

export class ReuseDetectedError extends Error {
  constructor(public readonly familyId: string) {
    super(`refresh token reuse detected for family ${familyId}`);
    this.name = 'ReuseDetectedError';
  }
}

export class RevokedFamilyError extends Error {
  constructor(public readonly familyId: string) {
    super(`refresh token family ${familyId} was revoked`);
    this.name = 'RevokedFamilyError';
  }
}

export class UnknownTokenError extends Error {
  constructor() {
    super('unknown refresh token');
    this.name = 'UnknownTokenError';
  }
}

export class RefreshTokenStore {
  private readonly tokens = new Map<string, StoredRefreshToken>();
  private readonly revokedFamilies = new Set<string>();

  /**
   * Latência simulada do round-trip com o GoTrue/DB. É DENTRO dessa janela — entre
   * "ler o token como válido" e "marcá-lo como revogado" — que a corrida acontece.
   */
  constructor(private readonly latencyMs = 5) {}

  /** Simula o login: cria uma nova família de sessão e o primeiro refresh token. */
  createSession(userId: string): NewSessionRecord {
    const familyId = randomUUID();
    const sessionId = randomUUID();
    const token = this.mint(userId, sessionId, familyId);
    return { refreshToken: token, userId, sessionId, familyId };
  }

  /**
   * Rotação de uso único. Retorna o novo token da família.
   * Lança se o token for desconhecido, já revogado (reuse) ou a família estiver revogada.
   *
   * O `await` no meio é o que torna a corrida fiel: duas requisições podem ler o
   * token como válido ANTES de qualquer uma revogá-lo.
   */
  async rotate(presentedToken: string): Promise<StoredRefreshToken> {
    const record = this.tokens.get(presentedToken);
    if (!record) {
      throw new UnknownTokenError();
    }
    if (this.revokedFamilies.has(record.familyId)) {
      throw new RevokedFamilyError(record.familyId);
    }

    await this.simulateLatency();

    if (this.revokedFamilies.has(record.familyId)) {
      throw new RevokedFamilyError(record.familyId);
    }
    if (record.revoked) {
      // Reuse de token rotacionado → GoTrue revoga a família inteira.
      this.revokedFamilies.add(record.familyId);
      throw new ReuseDetectedError(record.familyId);
    }

    record.revoked = true;
    const next = this.mint(record.userId, record.sessionId, record.familyId);
    record.replacedBy = next;
    return this.tokens.get(next)!;
  }

  private simulateLatency(): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, this.latencyMs));
  }

  isFamilyRevoked(familyId: string): boolean {
    return this.revokedFamilies.has(familyId);
  }

  private mint(userId: string, sessionId: string, familyId: string): string {
    const token = randomUUID();
    this.tokens.set(token, {
      token,
      userId,
      sessionId,
      familyId,
      revoked: false,
      createdAt: Date.now(),
    });
    return token;
  }
}
