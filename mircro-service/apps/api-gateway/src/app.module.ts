import { Module } from '@nestjs/common';
import { ConfigController } from './config.controller';
import { GatewayConfigService } from './gateway-config.service';
import { NacosDiscoveryService } from './nacos-discovery.service';
import { UserService } from './user.service';
import { UsersController } from './users.controller';

@Module({
  controllers: [UsersController, ConfigController],
  providers: [NacosDiscoveryService, UserService, GatewayConfigService],
})
export class AppModule {}
