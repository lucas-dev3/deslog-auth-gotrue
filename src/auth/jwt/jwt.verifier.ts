import * as jwt from 'jsonwebtoken';

export interface JwtVerifierOptions {
  secret: string;
  /** Tolerância a diferença de relógio entre servidores (clock skew), em segundos. */
  clockToleranceSec?: number;
  /** Algoritmos aceitos. Travado em HS256 por padrão — jamais aceitar `none`. */
  algorithms?: jwt.Algorithm[];
}

export interface JwtClaims {
  sub: string;
  exp?: number;
  iat?: number;
  [key: string]: unknown;
}

export class InvalidTokenError extends Error {
  constructor(public readonly reason: string) {
    super(`invalid token: ${reason}`);
    this.name = 'InvalidTokenError';
  }
}

/**
 * Validação de JWT segura:
 *  - verifica a ASSINATURA com o segredo compartilhado;
 *  - valida `exp` com TOLERÂNCIA a clock skew (clockTolerance) — o mesmo motivo
 *    pelo qual um token válido pode parecer expirado em uma réplica com relógio
 *    adiantado, causando 401 "aleatório";
 *  - trava o ALGORITMO (allowlist) — rejeita `alg:none` e troca de algoritmo,
 *    que é vetor clássico de bypass de assinatura.
 *
 * Cada rejeição carrega um `reason` estruturado, que alimenta a observabilidade
 * dos 401 (Entregável 3) — é o campo que separa "expirado" de "assinatura inválida"
 * na hora de diagnosticar em produção.
 */
export class JwtVerifier {
  private readonly secret: string;
  private readonly clockToleranceSec: number;
  private readonly algorithms: jwt.Algorithm[];

  constructor(options: JwtVerifierOptions) {
    this.secret = options.secret;
    this.clockToleranceSec = options.clockToleranceSec ?? 30;
    this.algorithms = options.algorithms ?? ['HS256'];
  }

  verify(token: string): JwtClaims {
    try {
      const decoded = jwt.verify(token, this.secret, {
        algorithms: this.algorithms,
        clockTolerance: this.clockToleranceSec,
      });
      return decoded as JwtClaims;
    } catch (err) {
      throw new InvalidTokenError(this.classify(err));
    }
  }

  /** Traduz o erro do jsonwebtoken num motivo estável para logs/observabilidade. */
  private classify(err: unknown): string {
    if (err instanceof jwt.TokenExpiredError) return 'expired';
    if (err instanceof jwt.JsonWebTokenError) {
      if (/algorithm/i.test(err.message)) return 'algorithm_not_allowed';
      if (/signature/i.test(err.message)) return 'invalid_signature';
      return 'malformed';
    }
    return 'unknown';
  }
}
