import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { AccessTokenService } from './jwt/access-token.service';
import { JwtAuthGuard } from './jwt/jwt.guard';
import { RefreshService } from './refresh/refresh.service';
import { RefreshTokenStore } from './refresh/refresh-token.store';
import { LoginDto } from './dto/login.dto';
import { RefreshDto } from './dto/refresh.dto';
import { TokenPairDto } from './dto/token-pair.dto';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly store: RefreshTokenStore,
    private readonly refreshService: RefreshService,
    private readonly accessTokens: AccessTokenService,
  ) {}

  /** Login mockado — cria uma nova família de sessão e devolve o par de tokens. */
  @Post('login')
  @ApiOperation({
    summary: 'Login (mock)',
    description:
      'Cria uma nova família de sessão no GoTrue mockado e devolve o par access + refresh.',
  })
  @ApiResponse({
    status: 201,
    description: 'Par de tokens emitido.',
    type: TokenPairDto,
  })
  login(@Body() body: LoginDto): TokenPairDto {
    const session = this.store.createSession(body?.userId ?? 'user-1');
    return {
      access_token: this.accessTokens.sign(session),
      refresh_token: session.refreshToken,
      user_id: session.userId,
    };
  }

  /** Refresh resistente a concorrência (o coração do desafio). */
  @Post('refresh')
  @ApiOperation({
    summary: 'Refresh resistente a concorrência',
    description:
      'Rotaciona o refresh token com single-flight + grace window: requisições concorrentes ' +
      'pelo mesmo token compartilham o resultado em vez de disparar a detecção de reuso.',
  })
  @ApiResponse({
    status: 201,
    description: 'Sessão renovada.',
    type: TokenPairDto,
  })
  @ApiResponse({ status: 400, description: 'refresh_token ausente.' })
  @ApiResponse({
    status: 401,
    description: 'refresh_failed (token inválido/revogado).',
  })
  async refresh(@Body() body: RefreshDto): Promise<TokenPairDto> {
    if (!body?.refresh_token) {
      throw new BadRequestException('refresh_token is required');
    }
    try {
      const session = await this.refreshService.refresh(body.refresh_token);
      return {
        access_token: this.accessTokens.sign(session),
        refresh_token: session.refreshToken,
        user_id: session.userId,
      };
    } catch {
      // O motivo real já foi registrado em log estruturado pelo RefreshService.
      throw new UnauthorizedException('refresh_failed');
    }
  }

  /** Rota protegida — só passa com access token válido (exercita o guard). */
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Get('me')
  @ApiOperation({
    summary: 'Rota protegida',
    description:
      'Devolve o claim do usuário; exercita o guard de JWT (assinatura, exp, alg).',
  })
  @ApiResponse({ status: 200, description: 'Usuário do access token válido.' })
  @ApiResponse({
    status: 401,
    description: 'Access token ausente, expirado ou inválido.',
  })
  me(@Req() req: { user?: unknown }): { user: unknown } {
    return { user: req.user };
  }
}
