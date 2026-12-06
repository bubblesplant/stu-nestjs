import {
  GatewayTimeoutException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common'
import { ClientProxy } from '@nestjs/microservices'
import { firstValueFrom, timeout, TimeoutError } from 'rxjs'

export const USER_SERVICE = 'USER_SERVICE'
export type User = { id: number; name: string }

@Injectable()
export class AppService {
  constructor(@Inject(USER_SERVICE) private readonly client: ClientProxy) {}
  getHello(): string {
    return 'Hello World!'
  }

  async findById(id: number): Promise<User | null> {
    try {
      return await firstValueFrom(
        this.client.send<User | null, number>('users.findById', id).pipe(timeout(3000)),
      )
    } catch (error) {
      if (error instanceof TimeoutError) {
        throw new GatewayTimeoutException('User service timed out')
      }

      const isRefused = error instanceof Error && 'code' in error && error.code === 'ECONNREFUSED'
      if (isRefused) {
        throw new ServiceUnavailableException('User service is unavailable')
      }

      throw error
    }
  }
}
