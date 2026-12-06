# NestJS 微服务接入：剩余改动步骤

本文档只列出**从当前代码出发**还要改的内容，每个文件给出完整的目标代码，直接整文件替换即可。

## 目标

```text
GET http://127.0.0.1:3000/users/1
  → api-gateway    HTTP 127.0.0.1:3000
  → user-service   TCP  127.0.0.1:3001
  → 返回 {"id":1,"name":"Ada"}
```

| 请求                     | 结果                     |
| ------------------------ | ------------------------ |
| `/users/1`               | 200，返回 Ada            |
| `/users/2`               | 404（用户服务返回 null） |
| `/users/abc`             | 400（ParseIntPipe 拒绝） |
| 停掉 user-service 后请求 | 503                      |
| 用户服务 3 秒不响应      | 504                      |

## 当前状态

已经做对的：

- 两个应用的 `package.json` 的 `name` 已改成 `api-gateway` 和 `user-service`。
- `@nestjs/microservices` 已安装。
- 网关 `app.module.ts` 的 `ClientsModule.register` 已放进 `imports`，指向 `127.0.0.1:3001`。
- 网关 `app.module.ts` 已改为从 `./utils/env` 引入 `ENV_ARR`。

还要改的：

| 序号 | 文件                                               | 问题                                                                      |
| ---- | -------------------------------------------------- | ------------------------------------------------------------------------- |
| 1    | `apps/api-gateway/src/app.service.ts`              | 从 `shared` 引入 `USER_SERVICE`，但该包没有链接，构建报错；`catch` 是空的 |
| 2    | `apps/api-gateway/src/app.module.ts`               | 令牌写成了字面量 `'USER_SERVICE'`，要和 service 用同一个常量              |
| 3    | `apps/api-gateway/src/app.controller.ts`           | 没有 `GET /users/:id` 路由                                                |
| 4    | `apps/api-gateway/src/main.ts`、`src/utils/env.ts` | TCP 微服务和 HTTP 监听同一个端口 3000，启动时报 `EADDRINUSE`              |
| 5    | `apps/user-service/src/app.service.ts`             | 返回字符串，查不到时无法返回 `null`                                       |
| 6    | `apps/user-service/src/app.controller.ts`          | HTTP 装饰器和微服务装饰器混在一起                                         |
| 7    | `apps/user-service/src/main.ts`                    | 仍是 HTTP 服务，没有监听 TCP                                              |
| 8    | 4 个测试文件                                       | 还在测 `getHello()`                                                       |

---

## 第 1 步：网关 `apps/api-gateway/src/app.service.ts`

整文件替换：

```ts
import {
  GatewayTimeoutException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common'
import type { ClientProxy } from '@nestjs/microservices'
import { TimeoutError, firstValueFrom, timeout } from 'rxjs'

export const USER_SERVICE = 'USER_SERVICE'

export type User = { id: number; name: string }

@Injectable()
export class AppService {
  constructor(@Inject(USER_SERVICE) private readonly client: ClientProxy) {}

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
```

改了什么：

- 删掉 `import { USER_SERVICE } from 'shared'`，改成在文件里 `export const USER_SERVICE = 'USER_SERVICE'`。`USER_SERVICE` 只是注入令牌，是一个普通字符串，暂时不需要共享包。
- `ClientProxy` 改成 `import type`，它只用于类型标注。
- `send()` 用 `.pipe(timeout(3000))` 包住，再交给 `firstValueFrom`。`send()` 返回的是 Observable，不订阅不会发出请求。
- `catch` 里补上两种错误：超时抛 `GatewayTimeoutException`（HTTP 504），连接被拒绝抛 `ServiceUnavailableException`（HTTP 503）。其它错误原样抛出。
- 删掉 `getHello()`。

## 第 2 步：网关 `apps/api-gateway/src/app.module.ts`

整文件替换：

```ts
import { Module } from '@nestjs/common'
import { ClientsModule, Transport } from '@nestjs/microservices'
import { ConfigModule } from '@nestjs/config'
import { AppController } from './app.controller.js'
import { USER_SERVICE, AppService } from './app.service.js'
import { ENV_ARR } from './utils/env.js'

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ENV_ARR,
    }),
    ClientsModule.register([
      {
        name: USER_SERVICE,
        transport: Transport.TCP,
        options: { host: '127.0.0.1', port: 3001 },
      },
    ]),
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
```

改了什么：

- `name: 'USER_SERVICE'` 改成 `name: USER_SERVICE`，从 `./app.service.js` 引入，和 `@Inject(USER_SERVICE)` 用同一个常量。两个字符串只要有一个写错，启动时会报 `Nest can't resolve dependencies of the AppService`。
- `port: 3001` 要和第 7 步里 user-service 的监听端口一致。
- 引入路径统一写成 `./utils/env.js`（带 `.js`，和其它引入一致）。

## 第 3 步：网关 `apps/api-gateway/src/app.controller.ts`

整文件替换：

```ts
import { Controller, Get, NotFoundException, Param, ParseIntPipe } from '@nestjs/common'
import { ApiOperation, ApiTags } from '@nestjs/swagger'
import { AppService } from './app.service.js'

@ApiTags('用户')
@Controller('users')
export class AppController {
  constructor(private readonly appService: AppService) {}

  @ApiOperation({ summary: '按 ID 查询用户' })
  @Get(':id')
  async findById(@Param('id', ParseIntPipe) id: number) {
    const user = await this.appService.findById(id)

    if (user === null) {
      throw new NotFoundException('User not found')
    }

    return user
  }
}
```

改了什么：

- `@Controller()` 改成 `@Controller('users')`，路由变成 `GET /users/:id`。
- `ParseIntPipe` 把 URL 里的字符串转成数字，传入 `abc` 时直接返回 400。
- 用户服务返回 `null` 时抛 `NotFoundException`，变成 404。微服务返回的 `null` 不会自动变成 404，要在网关里手动判断。
- 删掉 `getHello()`。

## 第 4 步：网关 `apps/api-gateway/src/utils/env.ts`

整文件替换：

```ts
const NODE_ENV = process.env.NODE_ENV ?? 'development'

export const ENV_ARR = [`.env.${NODE_ENV}.local`, `.env.local`, `.env.${NODE_ENV}`, `.env`]
```

改了什么：

- 删掉 `export const port` 和 `export const host`。这两个常量在模块加载时读取 `process.env`，是否读得到 `.env` 取决于引入顺序：`main.ts` 先引入 `app.module`（它会触发 `ConfigModule.forRoot()` 加载 `.env`）再引入 `env.ts` 时能读到，顺序反过来就读不到。改成在第 5 步里从 `ConfigService` 读。

## 第 5 步：网关 `apps/api-gateway/src/main.ts`

整文件替换：

```ts
import { ConfigService } from '@nestjs/config'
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

  const configService = app.get(ConfigService)
  const port = Number.parseInt(configService.get<string>('PORT') ?? '3000', 10)
  const host = configService.get<string>('HOST') ?? '0.0.0.0'

  await app.listen(port, host)
  logNetworkUrls(port)

  if (import.meta.webpackHot) {
    import.meta.webpackHot.accept()
    import.meta.webpackHot.dispose(() => app.close())
  }
}
void bootstrap()
```

改了什么：

- 删掉 `app.connectMicroservice(...)` 和 `await app.startAllMicroservices()`，以及 `MicroserviceOptions, Transport` 的引入。原因有两点：
  - 这两行让网关在 3000 端口开了一个 TCP 服务，接着 `app.listen(3000)` 再监听 HTTP 3000，启动时报 `EADDRINUSE`。
  - 网关在这次调用里是客户端，用 `ClientsModule` 去连 user-service。`connectMicroservice` 用于让应用自己作为微服务被调用，网关不需要。
- 删掉 `import { port, host } from './utils/env'`，改成 `app.get(ConfigService)` 后读取 `PORT` 和 `HOST`。`ConfigService` 在 `app` 创建后读取，此时 `.env` 已加载。环境变量的值都是字符串，所以用 `Number.parseInt` 转成数字。

## 第 6 步：用户服务 `apps/user-service/src/app.service.ts`

整文件替换：

```ts
import { Injectable } from '@nestjs/common'

export type User = { id: number; name: string }

@Injectable()
export class AppService {
  findById(id: number): User | null {
    return id === 1 ? { id, name: 'Ada' } : null
  }
}
```

改了什么：

- `findById` 返回 `{ id, name }` 对象，查不到返回 `null`。原来返回字符串，网关无法区分「查到了」和「查不到」。
- 删掉 `getHello()`。

## 第 7 步：用户服务 `apps/user-service/src/app.controller.ts`

整文件替换：

```ts
import { Controller } from '@nestjs/common'
import { MessagePattern, Payload } from '@nestjs/microservices'
import { AppService } from './app.service.js'

@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @MessagePattern('users.findById')
  findById(@Payload() id: number) {
    return this.appService.findById(id)
  }
}
```

改了什么：

- 删掉 `@Get()`、`getHello()`、`@ApiTags`、`@ApiOperation` 和 `@nestjs/swagger` 的引入。用户服务改成微服务后没有 HTTP 层，`@Get` 注册的路由不会被匹配。
- `@MessagePattern('users.findById')` 里的字符串要和网关 `client.send('users.findById', id)` 完全一致。
- `@Payload()` 拿到的就是网关 `send()` 的第二个参数。

## 第 8 步：用户服务 `apps/user-service/src/main.ts`

整文件替换：

```ts
import { NestFactory } from '@nestjs/core'
import { Transport, type MicroserviceOptions } from '@nestjs/microservices'
import { AppModule } from './app.module'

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
```

改了什么：

- `NestFactory.create` 改成 `NestFactory.createMicroservice`，监听 TCP。`app.listen()` 不传参数，地址在创建时给出。
- 端口来自 `apps/user-service/.env` 里的 `PORT=3001`。这里在 `bootstrap()` 里读 `process.env.PORT`，此时 `app.module` 已引入，`ConfigModule.forRoot()` 已把 `.env` 加载进 `process.env`。
- 删掉 `createFastifyAdapter`、`DocumentBuilder`、`SwaggerModule`、`logNetworkUrls` 的引入。微服务没有 HTTP 适配器。
- 保留 `import.meta.webpackHot` 那段，`rspack build --watch` 靠它重启。
- `host` 默认 `127.0.0.1`，和网关 `ClientsModule` 里的地址一致。

用户服务的 `app.module.ts` 不用改。

## 第 9 步：更新测试

### `apps/api-gateway/src/app.controller.spec.ts`

```ts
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
```

说明：用 `{ provide: USER_SERVICE, useValue: { send } }` 提供一个假的客户端，不连接真实的 user-service。`timer(10_000)` 模拟 10 秒后才响应，超过 3 秒超时。超时用例需要等 3 秒才结束。

### `apps/api-gateway/test/app.e2e-spec.ts`

```ts
import type { NestFastifyApplication } from '@nestjs/platform-fastify'
import { Test } from '@nestjs/testing'
import request from 'supertest'
import { Observable, of } from 'rxjs'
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
```

说明：`.overrideProvider(USER_SERVICE)` 把 `ClientsModule` 注册的客户端换成假对象。`AppService` 持有 `client` 的引用，修改 `client.send` 即可切换每个用例的返回值。

### `apps/user-service/src/app.controller.spec.ts`

```ts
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
```

### `apps/user-service/test/app.e2e-spec.ts`

```ts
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
```

说明：测试里用 3101 端口，避免和正在运行的 user-service（3001）冲突。这个用例会真的通过 TCP 发消息。

## 第 10 步：验证

在**工作区根目录** `D:/web/stu/stu-nestjs` 操作。

1. 类型检查，两个应用都不应输出错误：

   ```bash
   pnpm --filter user-service --filter api-gateway typecheck
   ```

2. 终端 1 启动用户服务，保持运行：

   ```bash
   pnpm --filter user-service dev
   ```

   等待出现 `Nest microservice listening on tcp://127.0.0.1:3001`。

3. 终端 2 启动网关，保持运行：

   ```bash
   pnpm --filter api-gateway dev
   ```

   等待出现 `Local: http://localhost:3000/`。

4. 终端 3 逐条验证：

   ```bash
   curl -i http://127.0.0.1:3000/users/1
   curl -i http://127.0.0.1:3000/users/2
   curl -i http://127.0.0.1:3000/users/abc
   ```

   | 请求         | 期望                           |
   | ------------ | ------------------------------ |
   | `/users/1`   | `200`，`{"id":1,"name":"Ada"}` |
   | `/users/2`   | `404`                          |
   | `/users/abc` | `400`                          |

5. 在终端 1 按 `Ctrl+C` 停掉用户服务，再请求一次：

   ```bash
   curl -i http://127.0.0.1:3000/users/1
   ```

   期望 `503`，并且立刻返回。

6. 跑测试：

   ```bash
   pnpm --filter user-service --filter api-gateway test
   pnpm --filter user-service --filter api-gateway test:e2e
   ```

## 常见报错对照

| 现象                                                | 原因                                                                                   |
| --------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `Can't resolve 'shared'`                            | `app.service.ts` 还在从 `shared` 引入 `USER_SERVICE`，按第 1 步改                      |
| `Can't resolve './utils/env-arr.js'`                | `app.module.ts` 的引入路径没改成 `./utils/env.js`                                      |
| `Nest can't resolve dependencies of the AppService` | `ClientsModule.register` 没放进 `imports`，或 `name` 与 `@Inject()` 的令牌不是同一个值 |
| `EADDRINUSE :::3000`                                | `main.ts` 里还留着 `connectMicroservice`，按第 5 步删掉                                |
| 请求卡 3 秒后返回 504                               | 两边的 `users.findById` 字符串不一致，或 user-service 没启动                           |
| 请求返回 503                                        | user-service 没启动，或端口不是 3001                                                   |
| 请求返回 200 但内容为空                             | `app.service.ts` 的 `catch` 还是空的                                                   |
| 修改 `.env` 里的 `PORT` 不生效                      | 端口仍然在模块顶层读取，按第 4、5 步改                                                 |

## 可选：清理

以下不影响运行。

- `packages/shared` 目前没有任何应用使用。可以删除这个目录，或者以后需要共享常量时再配置：两个应用加 `"shared": "workspace:*"`，`packages/shared/package.json` 加 `exports`，`rspack.config.ts` 的 `nodeExternals` 加 `allowlist: [/^shared$/]`。
- `apps/user-service` 里不再使用的文件可以删除：`src/common/` 目录、`src/utils/server-address.ts`。对应的依赖 `@fastify/static`、`@nestjs/platform-fastify`、`@nestjs/swagger` 可以从 `package.json` 移除，移除后在根目录执行 `pnpm install`。
- `apps/api-gateway` 和 `apps/user-service` 各自带有 `pnpm-lock.yaml` 和 `pnpm-workspace.yaml`，是复制模板带过来的，monorepo 以根目录的为准。
- `.specs/nestjs-microservices.md` 在 git 里显示为已删除（未暂存），确认是否为误删。
