import { GatewayTimeoutException, ServiceUnavailableException } from '@nestjs/common'
import { Test } from '@nestjs/testing'
import { Observable, of, throwError, timer } from 'rxjs'
import { describe, expect, it } from 'vite-plus/test'
import { USER_SERVICE, AppService } from './app.service.js'

const createService = async (send: () => Observable<unknown>) => {
  const moduleRef = await Test.createTestingModule({
    providers: [AppService, { provide: USER_SERVICE, useValue: { send } }],
  }).compile()

  return moduleRef.get(AppService)
}

describe('AppService', () => {
  it('returns the user sent by the user service', async () => {
    const service = await createService(() => of({ id: 1, name: 'Ada' }))

    expect(await service.findById(1)).toEqual({ id: 1, name: 'Ada' })
  })

  it('maps a timeout to 504', async () => {
    const service = await createService(() => timer(10_000))

    await expect(service.findById(1)).rejects.toBeInstanceOf(GatewayTimeoutException)
  })

  it('maps a refused connection to 503', async () => {
    const refused = Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' })
    const service = await createService(() => throwError(() => refused))

    await expect(service.findById(1)).rejects.toBeInstanceOf(ServiceUnavailableException)
  })
})
