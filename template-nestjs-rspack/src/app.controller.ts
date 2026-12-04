import { Controller, Get } from '@nestjs/common'
import { ApiOperation, ApiTags } from '@nestjs/swagger'
import { AppService } from './app.service.js'

@ApiTags('服务状态')
@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @ApiOperation({ summary: '获取服务欢迎信息' })
  @Get()
  getHello(): string {
    return this.appService.getHello()
  }
}
