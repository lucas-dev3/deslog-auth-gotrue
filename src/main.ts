import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { apiReference } from '@scalar/nestjs-api-reference';
import type { Request, Response } from 'express';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const port = process.env.PORT ?? 3000;

  // OpenAPI: documento gerado a partir dos decorators (@nestjs/swagger).
  const config = new DocumentBuilder()
    .setTitle('SAAD — Auth Refresh')
    .setDescription(
      'API do desafio: refresh de token resistente a concorrência (single-flight + grace window). ' +
        'GoTrue mockado fielmente para reproduzir o bug e provar a correção.',
    )
    .setVersion('1.0.0')
    .addTag('auth')
    .addBearerAuth()
    .build();
  const document = SwaggerModule.createDocument(app, config);

  // Serve o spec cru para o Scalar consumir.
  app
    .getHttpAdapter()
    .get('/openapi.json', (_req: Request, res: Response) => res.json(document));

  // API reference (Scalar) — UI interativa em /reference.
  app.use(
    '/reference',
    apiReference({
      url: '/openapi.json',
      theme: 'purple',
    }),
  );

  await app.listen(port);

  console.log(`saad-auth-refresh ouvindo em http://localhost:${port}`);
  console.log(`API reference (Scalar) em http://localhost:${port}/reference`);
}

void bootstrap();
