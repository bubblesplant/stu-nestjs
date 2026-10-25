import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { MicroserviceOptions, Transport } from '@nestjs/microservices';
import { AppModule } from './app.module';
import { NacosRegistryService } from './nacos-registry.service';

async function bootstrap() {
  const logger = new Logger('UserServiceBootstrap');
  const port = Number(process.env.USER_SERVICE_PORT ?? 4001);

  const app = await NestFactory.createMicroservice<MicroserviceOptions>(
    AppModule,
    {
      transport: Transport.TCP,
      options: {
        host: '127.0.0.1',
        port,
      },
    },
  );

  app.enableShutdownHooks();
  await app.listen();

  try {
    await app.get(NacosRegistryService).register();
    logger.log(`User service is listening on 127.0.0.1:${port}`);
  } catch (error) {
    await app.close();
    throw error;
  }
}

void bootstrap();
