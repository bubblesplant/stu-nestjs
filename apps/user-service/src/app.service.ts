import { Injectable } from '@nestjs/common'
export type User = { id: number; name: string }
@Injectable()
export class AppService {
  findById(id: number): User | null {
    return id === 1 ? { id, name: 'Ada' } : null
  }
}
