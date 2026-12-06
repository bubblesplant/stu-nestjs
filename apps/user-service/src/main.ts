import { NestFactory } from '@nestjs/core'
import { AppModule } from './app.module'
import { MicroserviceOptions, Transport } from '@nestjs/microservices'

async function bootstrap() {
  const port = Number.parseInt(process.env.PORT ?? '3001', 10)
  const host = process.env.HOST ?? '127.0.0.1'

  const app = await NestFactory.createMicroservice<MicroserviceOptions>(AppModule, {
    transport: Transport.TCP,
    options: { host, port },
  })

  await app.listen()

  console.log(`Nest microservice listening on tcp://${host}:${port}`)

  if (import.meta.webpackHot) {
    import.meta.webpackHot.accept()
    import.meta.webpackHot.dispose(() => app.close())
  }
}
void bootstrap()
