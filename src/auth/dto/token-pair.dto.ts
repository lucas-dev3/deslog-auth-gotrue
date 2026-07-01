import { ApiProperty } from '@nestjs/swagger';

export class TokenPairDto {
  @ApiProperty({
    description: 'Access token JWT (HS256) para as rotas protegidas.',
    example: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9....',
  })
  access_token!: string;

  @ApiProperty({
    description: 'Refresh token de uso único (rotacionado a cada refresh).',
    example: 'a1b2c3d4-....',
  })
  refresh_token!: string;

  @ApiProperty({
    description: 'Identificador do usuário dono da sessão.',
    example: 'user-1',
  })
  user_id!: string;
}
