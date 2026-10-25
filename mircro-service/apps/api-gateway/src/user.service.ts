import { Injectable } from '@nestjs/common';
import { ClientProxyFactory, Transport } from '@nestjs/microservices';
import { firstValueFrom, timeout } from 'rxjs';
import { GatewayConfigService } from './gateway-config.service';
import { NacosDiscoveryService } from './nacos-discovery.service';

@Injectable()
export class UserService {
  constructor(
    private readonly discovery: NacosDiscoveryService,
    private readonly config: GatewayConfigService,
  ) {}

  async findOne(id: number) {
    const instance = await this.discovery.getHealthyInstance('user-service');

    const client = ClientProxyFactory.create({
      transport: Transport.TCP,
      options: {
        host: instance.ip,
        port: instance.port,
      },
    });

    try {
      await client.connect();

      return await firstValueFrom(
        client
          .send({ cmd: 'users.findOne' }, { id })
          .pipe(timeout(this.config.current.requestTimeoutMs)),
      );
    } finally {
      await client.close();
    }
  }
}
