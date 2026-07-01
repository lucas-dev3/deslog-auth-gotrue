import { ApiProperty } from '@nestjs/swagger';

export class RefreshDto {
  @ApiProperty({
    description:
      'Refresh token de uso único emitido no login ou no refresh anterior.',
    example: 'a1b2c3d4-....',
  })
  refresh_token!: string;
}
