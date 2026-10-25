import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { NacosNamingClient } from 'nacos';

type CloseableNamingClient = NacosNamingClient & {
  close(): Promise<void>;
};

@Injectable()
export class NacosRegistryService implements OnModuleDestroy {
  private readonly logger = new Logger(NacosRegistryService.name);
  private readonly serviceName = 'user-service';
  private readonly port = Number(process.env.USER_SERVICE_PORT ?? 4001);

  private readonly instance = {
    instanceId: `user-service-${this.port}`,
    ip: process.env.SERVICE_IP ?? '127.0.0.1',
    port: this.port,
    healthy: true,
    enabled: true,
    weight: 1,
    ephemeral: true,
    clusterName: 'DEFAULT',
  };

  private readonly client = new NacosNamingClient({
    logger: console,
    serverList: process.env.NACOS_SERVER_ADDR ?? '127.0.0.1:8848',
    namespace: process.env.NACOS_NAMESPACE ?? 'public',
    username: process.env.NACOS_USERNAME,
    password: process.env.NACOS_PASSWORD,
  }) as CloseableNamingClient;

  private registered = false;

  async register() {
    await this.client.ready();
    await this.client.registerInstance(this.serviceName, this.instance);
    this.registered = true;
    this.logger.log(
      `Registered ${this.serviceName} at ${this.instance.ip}:${this.instance.port}`,
    );
  }

  async onModuleDestroy() {
    try {
      if (this.registered) {
        await this.client.deregisterInstance(this.serviceName, this.instance);
        this.logger.log(`Deregistered ${this.serviceName}`);
      }
    } finally {
      await this.client.close();
    }
  }
}
