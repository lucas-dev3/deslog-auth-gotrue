import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import * as jwt from 'jsonwebtoken';
import { JwtAuthGuard } from './jwt.guard';
import { JwtVerifier } from './jwt.verifier';
import { AuthEvent } from '../events/auth.events';

/**
 * Ciclo 6 — o guard que protege as rotas.
 *
 * Valida via JwtVerifier, anexa as claims na request quando ok, e — importante
 * para o diagnóstico — emite um evento `auth_rejected` com o motivo a cada 401.
 */
describe('JwtAuthGuard', () => {
  const SECRET = 'shared-signing-secret';

  const contextWith = (authorization?: string): ExecutionContext => {
    const req: {
      headers: Record<string, string>;
      user?: unknown;
      path: string;
    } = {
      headers: authorization ? { authorization } : {},
      path: '/protected',
    };
    return {
      switchToHttp: () => ({ getRequest: () => req }),
    } as unknown as ExecutionContext;
  };

  const build = () => {
    const events: AuthEvent[] = [];
    const verifier = new JwtVerifier({ secret: SECRET, clockToleranceSec: 30 });
    const guard = new JwtAuthGuard(verifier, (e) => events.push(e));
    return { guard, events };
  };

  it('libera a request e anexa as claims quando o token é válido', () => {
    const { guard } = build();
    const token = jwt.sign({ sub: 'user-1' }, SECRET, {
      algorithm: 'HS256',
      expiresIn: '5m',
    });
    const ctx = contextWith(`Bearer ${token}`);

    expect(guard.canActivate(ctx)).toBe(true);
    const req = ctx.switchToHttp().getRequest<{ user?: { sub: string } }>();
    expect(req.user?.sub).toBe('user-1');
  });

  it('bloqueia (401) e emite auth_rejected quando não há token', () => {
    const { guard, events } = build();
    const ctx = contextWith(undefined);

    expect(() => guard.canActivate(ctx)).toThrow(UnauthorizedException);
    expect(events).toEqual([
      { event: 'auth_rejected', reason: 'missing_token', path: '/protected' },
    ]);
  });

  it('bloqueia (401) e emite auth_rejected com reason "expired" para token expirado', () => {
    const { guard, events } = build();
    const token = jwt.sign({ sub: 'user-1' }, SECRET, {
      algorithm: 'HS256',
      expiresIn: -120,
    });
    const ctx = contextWith(`Bearer ${token}`);

    expect(() => guard.canActivate(ctx)).toThrow(UnauthorizedException);
    expect(events[0]).toMatchObject({
      event: 'auth_rejected',
      reason: 'expired',
    });
  });
});
