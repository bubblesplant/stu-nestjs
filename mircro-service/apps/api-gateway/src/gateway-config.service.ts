import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { NacosConfigClient } from 'nacos';

interface GatewayConfig {
  message: string;
  requestTimeoutMs: number;
}

type CloseableConfigClient = NacosConfigClient & {
  close(): void;
};

@Injectable()
export class GatewayConfigService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(GatewayConfigService.name);
  private readonly dataId = 'api-gateway.json';
  private readonly group = 'DEFAULT_GROUP';

  private config: GatewayConfig = {
    message: 'local default',
    requestTimeoutMs: 3000,
  };

  private readonly client = new NacosConfigClient({
    serverAddr: process.env.NACOS_SERVER_ADDR ?? '127.0.0.1:8848',
    namespace: process.env.NACOS_NAMESPACE ?? 'public',
    username: process.env.NACOS_USERNAME,
    password: process.env.NACOS_PASSWORD,
  }) as CloseableConfigClient;

  async onModuleInit() {
    await this.client.ready();

    const content = await this.client.getConfig(this.dataId, this.group);
    if (content) {
      this.apply(content);
    }

    this.client.subscribe(
      { dataId: this.dataId, group: this.group },
      (updatedContent: string) => {
        this.apply(updatedContent);
      },
    );
  }

  get current(): Readonly<GatewayConfig> {
    return this.config;
  }

  private apply(content: string) {
    try {
      const value = JSON.parse(content) as Partial<GatewayConfig>;

      this.config = {
        message:
          typeof value.message === 'string'
            ? value.message
            : this.config.message,
        requestTimeoutMs:
          typeof value.requestTimeoutMs === 'number' &&
          value.requestTimeoutMs > 0
            ? value.requestTimeoutMs
            : this.config.requestTimeoutMs,
      };

      this.logger.log(`Configuration updated: ${JSON.stringify(this.config)}`);
    } catch {
      this.logger.error('Invalid JSON received from Nacos');
    }
  }

  onModuleDestroy() {
    this.client.close();
  }
}
