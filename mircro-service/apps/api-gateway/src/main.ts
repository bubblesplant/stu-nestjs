import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.enableShutdownHooks();
  await app.listen(3000);

  Logger.log('API gateway is listening on http://127.0.0.1:3000', 'ApiGatewayBootstrap');
}

void bootstrap();
