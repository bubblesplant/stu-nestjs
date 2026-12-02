# 用 pnpx 在 pnpm monorepo 搭建 NestJS 微服务

本教程用 `pnpx` 临时运行官方 Nest CLI，生成两个能独立构建和启动的应用。HTTP 网关通过 Nest 自带的 TCP 传输层查询用户服务。

```text
GET /users/1
  → api-gateway    HTTP 127.0.0.1:3000
  → user-service   TCP  127.0.0.1:4001
  → 返回 {"id":1,"name":"Ada"}
```

示例使用 Nest CLI `12.0.15`、NestJS `12.6.3`，在 Node.js `26.3.1` 和 pnpm `12.23.0` 下验证。首次执行时，`pnpx` 会按需把 CLI 拉到缓存。

## 1. 用 pnpx nest new 生成应用

打开 PowerShell，进入包含 `pnpm-workspace.yaml` 的 **工作区根目录**。如果检出的版本把工作区放在 `mircro-service/` 下，就进入该目录。确认 `pnpm-workspace.yaml` 的 `packages` 包含 `apps/*`，这样 pnpm 会自动识别新增应用。

下面两条命令分别生成 `user-service` 和 `api-gateway`。目标目录可以是空目录。若已有应用文件，先在空的演练工作区使用这两条命令，避免覆盖正在开发的代码。

```powershell
pnpx --package '@nestjs/cli@12.0.15' nest new user-service `
  --directory apps/user-service `
  --package-manager pnpm `
  --type esm `
  --skip-git --skip-install --skip-tests --no-observe --skip-skills

pnpx --package '@nestjs/cli@12.0.15' nest new api-gateway `
  --directory apps/api-gateway `
  --package-manager pnpm `
  --type esm `
  --skip-git --skip-install --skip-tests --no-observe --skip-skills
```

| 参数                              | 作用                                 |
| --------------------------------- | ------------------------------------ |
| `--package '@nestjs/cli@12.0.15'` | 从官方 CLI 包临时执行 `nest`         |
| `--directory`                     | 把应用生成到 workspace 的 `apps/` 下 |
| `--package-manager pnpm`          | 使用 pnpm                            |
| `--type esm`                      | 生成 ESM 应用                        |
| `--skip-install`                  | 留到工作区根目录统一安装             |
| `--skip-git`                      | 由现有 Git 仓库管理生成的应用        |
| `--skip-tests`                    | 省去测试模板，保留模块、控制器和服务 |
| `--no-observe --skip-skills`      | 跳过可观测性集成和代理技能安装       |

两个应用各自生成 `package.json`、`nest-cli.json`、`tsconfig.json`、`tsconfig.build.json`，以及 `src/` 中的 `main.ts`、`app.module.ts`、`app.controller.ts`、`app.service.ts`。模板已启用 Nest 装饰器和 ESM。源码的相对导入沿用模板中的 `.js` 扩展名，例如 `./app.service.js`。

## 2. 统一 NestJS 依赖版本

在工作区根目录的 `pnpm-workspace.yaml` 中，把下面七项合并到现有的 `catalog:`。

```yaml
"@nestjs/cli": "12.0.15"
"@nestjs/common": "12.6.3"
"@nestjs/core": "12.6.3"
"@nestjs/microservices": "12.6.3"
"@nestjs/platform-express": "12.6.3"
reflect-metadata: "0.2.2"
rxjs: "7.8.2"
```

把 `apps/user-service/package.json` 中的 `dependencies` 改成下面的内容。用户服务通过 TCP 接收请求。

```json
{
  "@nestjs/common": "catalog:",
  "@nestjs/core": "catalog:",
  "@nestjs/microservices": "catalog:",
  "reflect-metadata": "catalog:",
  "rxjs": "catalog:"
}
```

`apps/api-gateway/package.json` 的 `dependencies` 采用同样的列表，并加上 `"@nestjs/platform-express": "catalog:"`，用于启动 HTTP 服务。

把两份 `package.json` 的 `devDependencies` 中已有的 `@nestjs/cli`、`@types/node`、`typescript` 的版本值都改成 `"catalog:"`。可以从 `user-service` 的 `devDependencies` 中删掉 `@types/express`。启动和构建沿用模板生成的脚本。

在工作区根目录安装并核对版本。

```powershell
pnpm install
pnpm --filter user-service --filter api-gateway list @nestjs/core @nestjs/microservices
```

两个应用都应列出 `@nestjs/core@12.6.3` 和 `@nestjs/microservices@12.6.3`。

## 3. 把 user-service 改成 TCP 微服务

修改 `apps/user-service/src/` 下的三个文件。生成的 `app.module.ts` 已注册 `AppController` 和 `AppService`，直接沿用。

### main.ts

使用 `createMicroservice()` 启动 TCP 监听。

```ts
import { NestFactory } from "@nestjs/core";
import { Transport, type MicroserviceOptions } from "@nestjs/microservices";
import { AppModule } from "./app.module.js";

async function bootstrap() {
  const app = await NestFactory.createMicroservice<MicroserviceOptions>(AppModule, {
    transport: Transport.TCP,
    options: { host: "127.0.0.1", port: 4001 },
  });

  await app.listen();
}

await bootstrap();
```

### app.service.ts

先用一条内存数据实现查询。

```ts
import { Injectable } from "@nestjs/common";

@Injectable()
export class AppService {
  findById(id: number) {
    return id === 1 ? { id, name: "Ada" } : null;
  }
}
```

### app.controller.ts

接收名为 `users.findById` 的 TCP 请求，将请求里的数字 ID 交给 `AppService`。

```ts
import { Controller } from "@nestjs/common";
import { MessagePattern, Payload } from "@nestjs/microservices";
import { AppService } from "./app.service.js";

@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @MessagePattern("users.findById")
  findById(@Payload() id: number) {
    return this.appService.findById(id);
  }
}
```

在**终端 1** 从工作区根目录启动用户服务。

```powershell
pnpm --filter user-service start:dev
```

看到 `Nest microservice successfully started` 后保持终端运行。可以用 `Test-NetConnection 127.0.0.1 -Port 4001` 确认 TCP 端口已监听。

## 4. 让 api-gateway 调用用户服务

修改 `apps/api-gateway/src/` 下的文件。

### main.ts

把生成的 `app.listen(...)` 改成下面一行，让网关监听本机的 HTTP `3000` 端口。

```ts
await app.listen(3000, "127.0.0.1");
```

### app.module.ts

注册客户端。TCP 的 `host` 和 `port` 要与用户服务的监听地址一致。

```ts
import { Module } from "@nestjs/common";
import { ClientsModule, Transport } from "@nestjs/microservices";
import { AppController } from "./app.controller.js";
import { AppService, USER_SERVICE } from "./app.service.js";

@Module({
  imports: [
    ClientsModule.register([
      {
        name: USER_SERVICE,
        transport: Transport.TCP,
        options: { host: "127.0.0.1", port: 4001 },
      },
    ]),
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
```

### app.service.ts

注入 TCP 客户端，发送查询并等待响应。

```ts
import {
  GatewayTimeoutException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";
import type { ClientProxy } from "@nestjs/microservices";
import { firstValueFrom, timeout, TimeoutError } from "rxjs";

export const USER_SERVICE = "USER_SERVICE";

type User = { id: number; name: string };

@Injectable()
export class AppService {
  constructor(@Inject(USER_SERVICE) private readonly client: ClientProxy) {}

  async findById(id: number) {
    try {
      return await firstValueFrom(
        this.client.send<User | null, number>("users.findById", id).pipe(timeout(3000)),
      );
    } catch (error) {
      if (error instanceof TimeoutError) {
        throw new GatewayTimeoutException("User service timed out");
      }

      if (error instanceof Error && "code" in error && error.code === "ECONNREFUSED") {
        throw new ServiceUnavailableException("User service is unavailable");
      }

      throw error;
    }
  }
}
```

`USER_SERVICE` 用来在网关内部注入客户端。跨进程发送的是 `users.findById`，这个消息名要与用户服务的 `@MessagePattern()` 一致。`firstValueFrom()` 订阅 `send()` 返回的 Observable 并等待第一条响应。

### app.controller.ts

提供 HTTP 接口 `GET /users/:id`。`ParseIntPipe` 将 URL 参数转换为数字，查不到用户时向 HTTP 客户端返回 `404`。

```ts
import { Controller, Get, NotFoundException, Param, ParseIntPipe } from "@nestjs/common";
import { AppService } from "./app.service.js";

@Controller("users")
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get(":id")
  async findById(@Param("id", ParseIntPipe) id: number) {
    const user = await this.appService.findById(id);

    if (user === null) {
      throw new NotFoundException("User not found");
    }

    return user;
  }
}
```

在**终端 2** 从工作区根目录启动网关。

```powershell
pnpm --filter api-gateway start:dev
```

## 5. 验证 HTTP 到 TCP 的调用

在**终端 3** 调用网关。

```powershell
Invoke-RestMethod 'http://127.0.0.1:3000/users/1' | ConvertTo-Json -Compress
```

预期输出为 `{"id":1,"name":"Ada"}`。网关先把 URL 中的 ID 转成数字，再向用户服务发送 TCP 请求，最后把响应转回 HTTP JSON。

可以用下面的命令检查错误状态码。

```powershell
curl.exe -i http://127.0.0.1:3000/users/2
curl.exe -i http://127.0.0.1:3000/users/abc
```

| 情况                              | 预期结果                   |
| --------------------------------- | -------------------------- |
| 查询 `/users/1`                   | `200`，返回 Ada            |
| 查询 `/users/2`                   | `404`，用户服务返回 `null` |
| 查询 `/users/abc`                 | `400`，网关拒绝非法 ID     |
| 停掉用户服务并再次查询 `/users/1` | TCP 连接被拒绝时返回 `503` |
| 用户服务在 3 秒内没有响应         | `504`                      |

## 6. 构建并验证产物

在两个开发终端分别按 `Ctrl+C`，释放端口。在工作区根目录构建两个应用。

```powershell
pnpm --filter user-service --filter api-gateway build
```

两个应用会各自生成 `dist/main.js`。在两个终端分别执行。

```powershell
# 终端 1
pnpm --filter user-service start:prod
```

```powershell
# 终端 2
pnpm --filter api-gateway start:prod
```

再次请求 `/users/1`。收到 Ada 就确认了两个应用能独立构建、从产物启动并通过 TCP 通信。

## 参考

- [Nest CLI 命令参考](https://docs.nestjs.com/cli/usages)
- [NestJS 微服务官方文档](https://docs.nestjs.com/microservices/basics)
- [NestJS Microservices 12.6.3 发布记录](https://www.npmjs.com/package/@nestjs/microservices/v/12.6.3)
