import { ApiPropertyOptional } from '@nestjs/swagger';

export class LoginDto {
  @ApiPropertyOptional({
    description: 'Identificador do usuário (mock). Se omitido, usa "user-1".',
    example: 'user-1',
    default: 'user-1',
  })
  userId?: string;
}
