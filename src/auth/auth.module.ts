import { Module } from '@nestjs/common';
import { AccessTokenService } from './jwt/access-token.service';
import { AUTH_CONFIG, AUTH_EVENT_SINK } from './auth.config';
import { AuthController } from './auth.controller';
import { AuthEventSink, consoleSink } from './events/auth.events';
import { JwtAuthGuard } from './jwt/jwt.guard';
import { JwtVerifier } from './jwt/jwt.verifier';
import { RefreshService } from './refresh/refresh.service';
import { RefreshTokenStore } from './refresh/refresh-token.store';

/**
 * Fiação da autenticação. Os serviços recebem opções por fábrica (segredo, janela,
 * sink de eventos), o que mantém as classes puras e fáceis de testar isoladamente.
 */
@Module({
  controllers: [AuthController],
  providers: [
    { provide: AUTH_EVENT_SINK, useValue: consoleSink },
    {
      provide: RefreshTokenStore,
      useFactory: () => new RefreshTokenStore(AUTH_CONFIG.storeLatencyMs),
    },
    {
      provide: RefreshService,
      useFactory: (store: RefreshTokenStore, sink: AuthEventSink) =>
        new RefreshService(store, {
          graceWindowMs: AUTH_CONFIG.graceWindowMs,
          onEvent: sink,
        }),
      inject: [RefreshTokenStore, AUTH_EVENT_SINK],
    },
    {
      provide: JwtVerifier,
      useFactory: () =>
        new JwtVerifier({
          secret: AUTH_CONFIG.secret,
          clockToleranceSec: AUTH_CONFIG.clockToleranceSec,
        }),
    },
    {
      provide: AccessTokenService,
      useFactory: () =>
        new AccessTokenService(
          AUTH_CONFIG.secret,
          AUTH_CONFIG.accessTokenTtlSec,
        ),
    },
    JwtAuthGuard,
  ],
})
export class AuthModule {}
