import { NestFactory } from '@nestjs/core'
import type { NestFastifyApplication } from '@nestjs/platform-fastify'
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger'
import { AppModule } from './app.module'
import { createFastifyAdapter } from './common/adapters/fastify.adapter'
import { SWAGGER_SESSION_AUTH } from './common/constants/swagger.constants'
import { logNetworkUrls } from './utils/server-address'

async function bootstrap() {
  const app = await NestFactory.create<NestFastifyApplication>(AppModule, createFastifyAdapter())

  const config = new DocumentBuilder()
    .setTitle('接口文档')
    .setDescription('NestJS Rspack 模板 HTTP 接口文档')
    .setVersion('1.0')
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'Opaque Session Token',
      },
      SWAGGER_SESSION_AUTH,
    )
    .build()

  // 生成 OpenAPI 文档，并将 UI 挂载到 /api-docs（JSON 在 /api-docs-json）。
  const document = SwaggerModule.createDocument(app, config)
  SwaggerModule.setup('api-docs', app, document)

  const port = Number.parseInt(process.env.PORT || '3000', 10)
  const host = process.env.HOST || '0.0.0.0'
  await app.listen(port, host)
  logNetworkUrls(port)

  if (import.meta.webpackHot) {
    import.meta.webpackHot.accept()
    import.meta.webpackHot.dispose(() => app.close())
  }
}
void bootstrap()
