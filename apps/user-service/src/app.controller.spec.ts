import { Test } from '@nestjs/testing'
import { beforeEach, describe, expect, it } from 'vite-plus/test'
import { AppController } from './app.controller.js'
import { AppService } from './app.service.js'

describe('AppController', () => {
  let appController: AppController

  beforeEach(async () => {
    const app = await Test.createTestingModule({
      controllers: [AppController],
      providers: [AppService],
    }).compile()

    appController = app.get<AppController>(AppController)
  })

  describe('findById', () => {
    it('returns Ada for id 1', () => {
      expect(appController.findById(1)).toEqual({ id: 1, name: 'Ada' })
    })

    it('returns null for an unknown id', () => {
      expect(appController.findById(2)).toBeNull()
    })
  })
})
