import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { AUTH_EVENT_SINK } from '../auth.config';
import type { AuthEventSink } from '../events/auth.events';
import { InvalidTokenError, JwtVerifier } from './jwt.verifier';

/**
 * Guard de autenticação.
 *
 * - Extrai o Bearer token, valida via JwtVerifier (assinatura + exp + clock skew
 *   + algoritmo travado) e anexa as claims em `req.user`.
 * - A cada 401, emite `auth_rejected` com o MOTIVO estruturado. Esse motivo é o
 *   que permite, em produção, separar "expirado" de "assinatura inválida" — e
 *   portanto distinguir clock skew / drift de segredo da corrida de refresh.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly verifier: JwtVerifier,
    @Optional()
    @Inject(AUTH_EVENT_SINK)
    private readonly emit: AuthEventSink = () => undefined,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<{
      headers: Record<string, string | undefined>;
      user?: unknown;
      path?: string;
    }>();

    const token = this.extractBearer(req.headers.authorization);
    if (!token) {
      this.reject('missing_token', req.path);
    }

    try {
      req.user = this.verifier.verify(token);
      return true;
    } catch (err) {
      const reason = err instanceof InvalidTokenError ? err.reason : 'unknown';
      this.reject(reason, req.path);
    }
  }

  private extractBearer(authorization?: string): string | undefined {
    if (!authorization) return undefined;
    const [scheme, value] = authorization.split(' ');
    return scheme?.toLowerCase() === 'bearer' && value ? value : undefined;
  }

  private reject(reason: string, path?: string): never {
    this.emit({ event: 'auth_rejected', reason, path });
    throw new UnauthorizedException(reason);
  }
}
