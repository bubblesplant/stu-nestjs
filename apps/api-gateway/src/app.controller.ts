import { Controller, Get, NotFoundException, Param, ParseIntPipe } from '@nestjs/common'
import { ApiOperation, ApiTags } from '@nestjs/swagger'
import { AppService } from './app.service.js'

@ApiTags('用户')
@Controller('users')
export class AppController {
  constructor(private readonly appService: AppService) {}

  @ApiOperation({ summary: '按 ID 查询用户' })
  @Get(':id')
  async findById(@Param('id', ParseIntPipe) id: number) {
    const user = await this.appService.findById(id)

    if (user === null) {
      throw new NotFoundException('User not found')
    }

    return user
  }
}
