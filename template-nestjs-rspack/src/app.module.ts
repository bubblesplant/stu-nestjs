import { Module } from '@nestjs/common'
import { ConfigModule } from '@nestjs/config'
import { AppController } from './app.controller.js'
import { AppService } from './app.service.js'
import { ENV_ARR } from './utils/env-arr.js'

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ENV_ARR,
    }),
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
