import { ClientProxy, ClientsModule, Transport } from '@nestjs/microservices'
import type { INestMicroservice } from '@nestjs/common'
import { Test } from '@nestjs/testing'
import { lastValueFrom } from 'rxjs'
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test'
import { AppModule } from '../src/app.module.js'

const port = 3101
const token = 'USER_SERVICE_TEST'

describe('User service (e2e)', () => {
  let server: INestMicroservice
  let client: ClientProxy

  beforeAll(async () => {
    const serverModule = await Test.createTestingModule({ imports: [AppModule] }).compile()
    server = serverModule.createNestMicroservice({
      transport: Transport.TCP,
      options: { host: '127.0.0.1', port },
    })
    await server.listen()

    const clientModule = await Test.createTestingModule({
      imports: [
        ClientsModule.register([
          { name: token, transport: Transport.TCP, options: { host: '127.0.0.1', port } },
        ]),
      ],
    }).compile()
    client = clientModule.get<ClientProxy>(token)
    await client.connect()
  })

  it('answers users.findById over TCP', async () => {
    const pattern = 'users.findById'

    expect(await lastValueFrom(client.send(pattern, 1))).toEqual({ id: 1, name: 'Ada' })
    expect(await lastValueFrom(client.send(pattern, 2))).toBeNull()
  })

  afterAll(async () => {
    await client.close()
    await server.close()
  })
})
