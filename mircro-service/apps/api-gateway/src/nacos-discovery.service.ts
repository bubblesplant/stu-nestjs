import {
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { NacosNamingClient } from 'nacos';

type CloseableNamingClient = NacosNamingClient & {
  close(): Promise<void>;
};

@Injectable()
export class NacosDiscoveryService implements OnModuleInit, OnModuleDestroy {
  private readonly client = new NacosNamingClient({
    logger: console,
    serverList: process.env.NACOS_SERVER_ADDR ?? '127.0.0.1:8848',
    namespace: process.env.NACOS_NAMESPACE ?? 'public',
    username: process.env.NACOS_USERNAME,
    password: process.env.NACOS_PASSWORD,
  }) as CloseableNamingClient;

  async onModuleInit() {
    await this.client.ready();
  }

  async getHealthyInstance(serviceName: string) {
    const instances = await this.client.selectInstances(serviceName);
    const instance = instances[Math.floor(Math.random() * instances.length)];

    if (!instance) {
      throw new ServiceUnavailableException(
        `No healthy instance for ${serviceName}`,
      );
    }

    return instance;
  }

  async onModuleDestroy() {
    await this.client.close();
  }
}
