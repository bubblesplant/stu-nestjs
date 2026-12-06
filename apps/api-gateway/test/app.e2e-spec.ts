import type { NestFastifyApplication } from '@nestjs/platform-fastify'
import { Test } from '@nestjs/testing'
import request from 'supertest'
import { Observable, of, throwError } from 'rxjs'
import { afterEach, beforeEach, describe, it } from 'vite-plus/test'
import { AppModule } from '../src/app.module.js'
import { USER_SERVICE } from '../src/app.service.js'
import { createFastifyAdapter } from '../src/common/adapters/fastify.adapter.js'

describe('AppController (e2e)', () => {
  let app: NestFastifyApplication
  const client = {
    send: (): Observable<unknown> => of({ id: 1, name: 'Ada' }),
  }

  beforeEach(async () => {
    client.send = () => of({ id: 1, name: 'Ada' })

    const moduleFixture = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(USER_SERVICE)
      .useValue(client)
      .compile()

    app = moduleFixture.createNestApplication<NestFastifyApplication>(createFastifyAdapter())
    await app.init()
    await app.getHttpAdapter().getInstance().ready()
  })

  it('/users/1 (GET) returns the user', () => {
    return request(app.getHttpServer()).get('/users/1').expect(200).expect({ id: 1, name: 'Ada' })
  })

  it('/users/2 (GET) returns 404 when the user service returns null', () => {
    client.send = () => of(null)

    return request(app.getHttpServer()).get('/users/2').expect(404)
  })

  it('/users/abc (GET) returns 400', () => {
    return request(app.getHttpServer()).get('/users/abc').expect(400)
  })

  it('/users/1 (GET) returns 503 when the user service is down', () => {
    const refused = Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' })
    client.send = () => throwError(() => refused)

    return request(app.getHttpServer()).get('/users/1').expect(503)
  })

  afterEach(async () => {
    await app.close()
  })
})
