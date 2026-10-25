import { Module } from '@nestjs/common';
import { NacosRegistryService } from './nacos-registry.service';
import { UserController } from './user.controller';

@Module({
  controllers: [UserController],
  providers: [NacosRegistryService],
})
export class AppModule {}
