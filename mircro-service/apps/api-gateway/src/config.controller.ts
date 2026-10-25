import { Controller, Get } from '@nestjs/common';
import { GatewayConfigService } from './gateway-config.service';

@Controller('config')
export class ConfigController {
  constructor(private readonly config: GatewayConfigService) {}

  @Get('demo')
  demo() {
    return this.config.current;
  }
}
