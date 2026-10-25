import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';

@Controller()
export class UserController {
  @MessagePattern({ cmd: 'users.findOne' })
  findOne(@Payload() data: { id: number }) {
    return {
      id: data.id,
      name: 'Ada',
      servedBy: `user-service:${process.env.USER_SERVICE_PORT ?? 4001}`,
    };
  }
}
