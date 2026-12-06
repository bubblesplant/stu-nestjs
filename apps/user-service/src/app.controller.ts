import { Controller } from '@nestjs/common'
import { MessagePattern, Payload } from '@nestjs/microservices'
import { ApiTags } from '@nestjs/swagger'
import { AppService } from './app.service.js'

@ApiTags('服务状态')
@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @MessagePattern('users.findById') // ← 原来是 @Get()
  findById(@Payload() id: number) {
    return this.appService.findById(id)
  }
}
