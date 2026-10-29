# NestJS 12 微服务与 Nacos 实战教程

> 适用项目：当前 `pnpm workspace + Vite+ + Vue` Monorepo  
> 学习目标：新增一个 API 网关和一个用户微服务，先跑通 NestJS TCP 调用，再用 Nacos 完成服务注册、服务发现和动态配置。  
> 教程版本：NestJS 12、Nacos Server 2.5.4、Node.js Nacos SDK 2.6.3。  
> 核对日期：2026-10-24。

## 本仓库已实现版本：快速启动

本仓库已经落地教程中的 `apps/api-gateway`、`apps/user-service`、`deploy/nacos` 和自动化测试脚本。先在仓库根目录通过 mise 固定 Node.js 26 与 pnpm 12，之后直接使用 pnpm 命令即可。

```bash
mise use node@26
mise use pnpm@12
mise install

pnpm install
pnpm build:services
pnpm nacos:up
pnpm prepare:nacos
```

分别用两个终端启动服务：

```bash
pnpm --filter user-service start:prod
pnpm --filter api-gateway start:prod
```

服务启动后，在第三个终端执行完整集成测试：

```bash
pnpm test:microservices
```

开发时也可以分别执行 `pnpm dev:user` 和 `pnpm dev:gateway`，使用 watch 模式。新终端需要激活 mise 的环境。Nacos 2.5.4 控制台为 <http://127.0.0.1:8848/nacos>。

## 0. 最终要完成什么

完成后，一次请求会经过下面这条链路：

```mermaid
flowchart LR
    A[浏览器或 curl] -->|HTTP GET /users/1| B[api-gateway :3000]
    B -->|按服务名查询健康实例| C[Nacos :8848]
    C -->|返回 user-service 的 IP 和端口| B
    B -->|NestJS TCP 消息| D[user-service :4001]
    D -->|返回用户数据| B
    B -->|HTTP JSON| A
    D -.启动时注册、关闭时注销.-> C
    B -.读取并监听配置.-> C
```

你会亲手验证四件事：

1. Monorepo 中新增两个可以独立启动的 NestJS 12 应用。
2. `api-gateway` 通过 `@MessagePattern()` 和 `ClientProxy` 调用 `user-service`。
3. `user-service` 启动后出现在 Nacos 控制台，网关不再写死它的地址。
4. 修改 Nacos 中的 JSON 配置后，不重启网关也能读取到新值。

建议按章节顺序操作，每章验证通过后再继续。

---

## 1. 先理解三个容易混淆的概念

### 1.1 Monorepo 不等于微服务

| 概念 | 关注什么 | 当前项目中的例子 |
|---|---|---|
| Monorepo | 代码如何组织 | `apps/*`、`packages/*` 放在同一个仓库 |
| 微服务 | 系统如何运行和部署 | 网关和用户服务是不同进程，可以独立启动 |
| Nacos | 服务地址和配置如何管理 | 保存服务实例、健康状态和配置 |

Monorepo 里也可以只有一个单体应用；微服务也可以分别放在多个仓库。二者没有绑定关系。

### 1.2 NestJS 微服务到底改变了什么

普通 NestJS 应用通常使用 HTTP：

```text
GET /users/1 -> @Get(':id')
```

本教程的内部用户服务使用 NestJS TCP transport：

```text
{ cmd: 'users.findOne' } + { id: 1 } -> @MessagePattern(...)
```

网关负责把外部 HTTP 请求转换成内部 TCP 消息。`send()` 用于请求—响应；`emit()` 用于事件通知。需要可靠异步事件、削峰或重试时，应再引入 RabbitMQ、Kafka 等消息系统，而不是让 Nacos 承担消息队列的职责。

### 1.3 Nacos 不是什么

Nacos 不会运行你的业务代码，也不会转发这次 TCP 业务请求。它主要负责：

- **注册中心**：记录 `user-service` 当前有哪些 `IP + port` 实例，以及实例是否健康。
- **配置中心**：按 `Namespace + Group + Data ID` 保存和推送配置。
- **客户端发现**：网关向 Nacos 查询地址并选择实例，然后自己发起 TCP 连接。

所以 Nacos 不是 API 网关、数据库或消息队列。

---

## 2. 环境准备与版本选择

### 2.1 环境要求

- Docker Desktop，并确保 Docker 已启动。
- Node.js 26：与当前仓库的 `mise.toml` 保持一致，也满足 NestJS 12 CLI 的版本要求。
- pnpm。
- 两个或三个终端窗口，分别运行网关和用户服务。

在仓库根目录检查：

```bash
node -v
pnpm -v
docker version
docker compose version
```

### 2.2 为什么不直接使用最新 Nacos 3.x

截至本文核对日期：

- Nacos Server 已有 3.x 稳定版本。
- npm 上 `nacos` Node.js SDK 的 `latest` 仍是 `2.6.3`，没有已发布的 3.x 稳定包。
- SDK 2.6.3 使用 HTTP，与 Nacos Server 1.x/2.x 配套。

因此本文固定使用：

```text
NestJS 12 + Nacos Server 2.5.4 + nacos npm 包 2.6.3
```

不要随意把 Server 改成 3.x，否则旧 SDK 的 HTTP 接口无法直接沿用。未来 SDK 3.x 正式发布后，再按官方兼容表一起升级。

---

## 3. 在现有 Monorepo 中创建两个 NestJS 应用

当前 `apps` 下已有 `docs` 和 `playground`，不要删除它们。新增目录如下：

```text
apps/
├── api-gateway/       # 对外 HTTP :3000
├── user-service/      # 内部 TCP :4001
├── docs/              # 原有应用
└── playground/        # 原有应用
```

在仓库根目录执行：

```bash
pnpm dlx @nestjs/cli@12 new apps/api-gateway --package-manager pnpm --skip-git --skip-install
pnpm dlx @nestjs/cli@12 new apps/user-service --package-manager pnpm --skip-git --skip-install
pnpm install
```

安装微服务依赖：

```bash
pnpm --filter api-gateway add @nestjs/microservices@12
pnpm --filter user-service add @nestjs/microservices@12
```

这里使用两个独立的 Nest 应用，而不是再创建一个 Nest CLI monorepo，是因为你的仓库已经由 `pnpm-workspace.yaml` 管理 `apps/*`。每个应用拥有自己的 `package.json`、`nest-cli.json` 和启动进程即可。

---

## 4. 第一步：先不接 Nacos，跑通 TCP 微服务

先使用固定地址 `127.0.0.1:4001` 验证服务通信。这样能明确：NestJS 微服务本身可以独立工作，Nacos 是后续加入的基础设施。

### 4.1 编写用户微服务

创建 `apps/user-service/src/user.controller.ts`：

```ts
import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';

@Controller()
export class UserController {
  @MessagePattern({ cmd: 'users.findOne' })
  findOne(@Payload() data: { id: number }) {
    return {
      id: data.id,
      name: 'Ada',
      servedBy: `user-service:${process.env.USER_SERVICE_PORT ?? 4001}`,
    };
  }
}
```

将 `apps/user-service/src/app.module.ts` 改为：

```ts
import { Module } from '@nestjs/common';
import { UserController } from './user.controller';

@Module({
  controllers: [UserController],
})
export class AppModule {}
```

将 `apps/user-service/src/main.ts` 改为：

```ts
import { NestFactory } from '@nestjs/core';
import { MicroserviceOptions, Transport } from '@nestjs/microservices';
import { AppModule } from './app.module';

async function bootstrap() {
  const port = Number(process.env.USER_SERVICE_PORT ?? 4001);

  const app = await NestFactory.createMicroservice<MicroserviceOptions>(
    AppModule,
    {
      transport: Transport.TCP,
      options: {
        host: '127.0.0.1',
        port,
      },
    },
  );

  app.enableShutdownHooks();
  await app.listen();
}

void bootstrap();
```

注意：这里没有 `app.listen(4001)` 的 HTTP 含义。端口位于 `Transport.TCP` 的 `options` 中，启动的是 NestJS TCP 微服务。

### 4.2 编写固定地址的 API 网关

将 `apps/api-gateway/src/app.module.ts` 改为：

```ts
import { Module } from '@nestjs/common';
import { ClientsModule, Transport } from '@nestjs/microservices';
import { UsersController } from './users.controller';

@Module({
  imports: [
    ClientsModule.register([
      {
        name: 'USER_SERVICE',
        transport: Transport.TCP,
        options: {
          host: '127.0.0.1',
          port: 4001,
        },
      },
    ]),
  ],
  controllers: [UsersController],
})
export class AppModule {}
```

创建 `apps/api-gateway/src/users.controller.ts`：

```ts
import { Controller, Get, Inject, Param, ParseIntPipe } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';

@Controller('users')
export class UsersController {
  constructor(
    @Inject('USER_SERVICE') private readonly client: ClientProxy,
  ) {}

  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.client.send({ cmd: 'users.findOne' }, { id });
  }
}
```

将 `apps/api-gateway/src/main.ts` 改为：

```ts
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.enableShutdownHooks();
  await app.listen(3000);
}

void bootstrap();
```

### 4.3 验证固定地址调用

终端一：

```bash
pnpm --filter user-service start:dev
```

终端二：

```bash
pnpm --filter api-gateway start:dev
```

终端三或浏览器访问：

```bash
curl.exe http://127.0.0.1:3000/users/1
```

预期结果：

```json
{"id":1,"name":"Ada","servedBy":"user-service:4001"}
```

如果失败，先检查消息两侧的 `{ cmd: 'users.findOne' }` 是否完全一致、用户服务是否已启动，以及 `4001` 是否被占用。

此时网关仍然写死了 `127.0.0.1:4001`。下一章开始解决这个问题。

---

## 5. 第二步：使用 Docker Compose 启动 Nacos

### 5.1 创建 Compose 文件

在仓库根目录创建 `deploy/nacos/docker-compose.yml`：

```yaml
services:
  nacos:
    image: nacos/nacos-server:v2.5.4
    container_name: nestjs-nacos
    restart: unless-stopped
    environment:
      MODE: standalone
      PREFER_HOST_MODE: hostname
      NACOS_AUTH_ENABLE: "false"
      NACOS_AUTH_TOKEN: VGhpc0lzTXlDdXN0b21TZWNyZXRLZXkwMTIzNDU2Nzg=
      NACOS_AUTH_IDENTITY_KEY: local-nacos-key
      NACOS_AUTH_IDENTITY_VALUE: local-nacos-value
    ports:
      - "8848:8848"
      - "9848:9848"
    volumes:
      - nacos-data:/home/nacos/data
      - ./logs:/home/nacos/logs

volumes:
  nacos-data:
```

说明：

- `standalone`：单机学习模式，不是生产高可用部署。
- `8848`：Nacos 2.x 客户端和控制台端口。
- `9848`：Nacos 2.x 的 gRPC 端口；本教程 Node SDK 2.6.3 走 HTTP，但保留映射方便其他客户端使用。
- `nacos-data`：命名数据卷，用来保留数据。
- 示例关闭了鉴权，仅适合本机学习；密钥是官方文档示例值，不能用于生产。

### 5.2 启动并检查

在仓库根目录执行：

```bash
docker compose -f deploy/nacos/docker-compose.yml up -d
docker compose -f deploy/nacos/docker-compose.yml ps
docker compose -f deploy/nacos/docker-compose.yml logs -f nacos
```

看到类似 `Nacos started successfully` 后，按 `Ctrl+C` 退出日志查看即可，**这不会停止后台容器**。

控制台地址：

```text
http://127.0.0.1:8848/nacos
```

本教程显式关闭鉴权，通常不会要求登录。如果你使用了开启鉴权的已有环境，请使用该环境的账号；旧的本地默认环境常见账号为 `nacos/nacos`，生产环境必须修改。

以后停止 Nacos：

```bash
docker compose -f deploy/nacos/docker-compose.yml down
```

不要随手执行 `down -v`：`-v` 会删除数据卷，配置和注册数据可能一起丢失。

---

## 6. 第三步：把 user-service 注册到 Nacos

### 6.1 安装 Node.js SDK

```bash
pnpm --filter user-service add nacos@2.6.3
pnpm --filter api-gateway add nacos@2.6.3
```

SDK 2.6.3 会为临时实例维护心跳，不需要你另外手写定时心跳接口。

### 6.2 编写注册服务

创建 `apps/user-service/src/nacos-registry.service.ts`：

```ts
import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { NacosNamingClient } from 'nacos';

type CloseableNamingClient = NacosNamingClient & {
  close(): Promise<void>;
};

@Injectable()
export class NacosRegistryService implements OnModuleDestroy {
  private readonly logger = new Logger(NacosRegistryService.name);
  private readonly serviceName = 'user-service';
  private readonly port = Number(process.env.USER_SERVICE_PORT ?? 4001);

  private readonly instance = {
    instanceId: `user-service-${this.port}`,
    ip: process.env.SERVICE_IP ?? '127.0.0.1',
    port: this.port,
    healthy: true,
    enabled: true,
    weight: 1,
    ephemeral: true,
    clusterName: 'DEFAULT',
  };

  private readonly client = new NacosNamingClient({
    logger: console,
    serverList: process.env.NACOS_SERVER_ADDR ?? '127.0.0.1:8848',
    namespace: process.env.NACOS_NAMESPACE ?? 'public',
    username: process.env.NACOS_USERNAME,
    password: process.env.NACOS_PASSWORD,
  }) as CloseableNamingClient;

  private registered = false;

  async register() {
    await this.client.ready();
    await this.client.registerInstance(this.serviceName, this.instance);
    this.registered = true;
    this.logger.log(
      `Registered ${this.serviceName} at ${this.instance.ip}:${this.instance.port}`,
    );
  }

  async onModuleDestroy() {
    try {
      if (this.registered) {
        await this.client.deregisterInstance(this.serviceName, this.instance);
      }
    } finally {
      await this.client.close();
    }
  }
}
```

关键点：

- `serviceName` 是网关以后查询的逻辑名称，不要求等于目录名，但建议保持一致。
- `ip + port` 必须是调用方真正能访问的地址。本机学习可用 `127.0.0.1`；跨容器或跨机器时不能把它当成通用地址。
- `ephemeral: true` 表示临时实例，客户端失联后，Nacos 会根据健康检查机制将其标记不健康或移除。
- 这里显式补齐实例字段，是为了兼容 SDK 2.6.3 较严格的 TypeScript 声明；运行时通常最关键的是 `ip` 和 `port`。
- `close()` 在 SDK 运行时存在，但旧类型声明不完整，所以只在这一处补充类型，不要把类型断言扩散到业务代码。

### 6.3 在 TCP 端口启动后注册

将 `NacosRegistryService` 加入 `apps/user-service/src/app.module.ts`：

```ts
import { Module } from '@nestjs/common';
import { NacosRegistryService } from './nacos-registry.service';
import { UserController } from './user.controller';

@Module({
  controllers: [UserController],
  providers: [NacosRegistryService],
})
export class AppModule {}
```

将 `apps/user-service/src/main.ts` 改为：

```ts
import { NestFactory } from '@nestjs/core';
import { MicroserviceOptions, Transport } from '@nestjs/microservices';
import { AppModule } from './app.module';
import { NacosRegistryService } from './nacos-registry.service';

async function bootstrap() {
  const port = Number(process.env.USER_SERVICE_PORT ?? 4001);

  const app = await NestFactory.createMicroservice<MicroserviceOptions>(
    AppModule,
    {
      transport: Transport.TCP,
      options: {
        host: '127.0.0.1',
        port,
      },
    },
  );

  app.enableShutdownHooks();
  await app.listen();

  await app.get(NacosRegistryService).register();
}

void bootstrap();
```

这里故意在 `await app.listen()` 后注册：**先让服务具备接收连接的能力，再告诉其他服务“可以调用我”**。

### 6.4 验证注册

重启用户服务：

```bash
pnpm --filter user-service start:dev
```

打开 Nacos 控制台，进入：

```text
服务管理 -> 服务列表 -> public 命名空间
```

应该能看到 `user-service`，详情中有一个 `127.0.0.1:4001` 的健康实例。

正常按 `Ctrl+C` 停止用户服务时，会执行关闭钩子并注销实例。如果直接强制结束进程，实例可能不会立即消失，需要等待健康检查超时。

---

## 7. 第四步：网关通过 Nacos 发现并调用服务

### 7.1 创建服务发现组件

创建 `apps/api-gateway/src/nacos-discovery.service.ts`：

```ts
import {
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { NacosNamingClient } from 'nacos';

type CloseableNamingClient = NacosNamingClient & {
  close(): Promise<void>;
};

@Injectable()
export class NacosDiscoveryService implements OnModuleInit, OnModuleDestroy {
  private readonly client = new NacosNamingClient({
    logger: console,
    serverList: process.env.NACOS_SERVER_ADDR ?? '127.0.0.1:8848',
    namespace: process.env.NACOS_NAMESPACE ?? 'public',
    username: process.env.NACOS_USERNAME,
    password: process.env.NACOS_PASSWORD,
  }) as CloseableNamingClient;

  async onModuleInit() {
    await this.client.ready();
  }

  async getHealthyInstance(serviceName: string) {
    const instances = await this.client.selectInstances(serviceName);
    const instance = instances[Math.floor(Math.random() * instances.length)];

    if (!instance) {
      throw new ServiceUnavailableException(
        `No healthy instance for ${serviceName}`,
      );
    }

    return instance;
  }

  async onModuleDestroy() {
    await this.client.close();
  }
}
```

`selectInstances()` 默认返回健康、启用且权重大于 0 的实例。这里使用随机选择来演示客户端负载均衡；生产环境可以换成轮询、权重策略，并维护实例缓存。

### 7.2 根据发现的地址创建 TCP 客户端

创建 `apps/api-gateway/src/user.service.ts`：

```ts
import { Injectable } from '@nestjs/common';
import { ClientProxyFactory, Transport } from '@nestjs/microservices';
import { firstValueFrom, timeout } from 'rxjs';
import { NacosDiscoveryService } from './nacos-discovery.service';

@Injectable()
export class UserService {
  constructor(private readonly discovery: NacosDiscoveryService) {}

  async findOne(id: number) {
    const instance = await this.discovery.getHealthyInstance('user-service');

    const client = ClientProxyFactory.create({
      transport: Transport.TCP,
      options: {
        host: instance.ip,
        port: instance.port,
      },
    });

    try {
      await client.connect();

      return await firstValueFrom(
        client.send({ cmd: 'users.findOne' }, { id }).pipe(timeout(3000)),
      );
    } finally {
      await client.close();
    }
  }
}
```

这段代码最能说明 Nacos 的实际作用：

1. 根据 `user-service` 查询健康实例。
2. 取出实例的 `ip` 和 `port`。
3. 网关自己建立 NestJS TCP 连接。
4. 发送消息并等待结果。

为了便于理解，示例每次请求创建并关闭客户端，不是高性能写法。后续应缓存 `host:port -> ClientProxy`，实例变化时清理旧连接。

### 7.3 替换固定地址的 ClientsModule

将 `apps/api-gateway/src/users.controller.ts` 改为：

```ts
import { Controller, Get, Param, ParseIntPipe } from '@nestjs/common';
import { UserService } from './user.service';

@Controller('users')
export class UsersController {
  constructor(private readonly userService: UserService) {}

  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.userService.findOne(id);
  }
}
```

将 `apps/api-gateway/src/app.module.ts` 改为：

```ts
import { Module } from '@nestjs/common';
import { NacosDiscoveryService } from './nacos-discovery.service';
import { UserService } from './user.service';
import { UsersController } from './users.controller';

@Module({
  controllers: [UsersController],
  providers: [NacosDiscoveryService, UserService],
})
export class AppModule {}
```

此前的 `ClientsModule.register()` 固定地址配置可以全部移除。

### 7.4 验证发现和故障表现

确保 Nacos、用户服务、网关都在运行，再次请求：

```bash
curl.exe http://127.0.0.1:3000/users/1
```

结果应与之前相同，但网关已经不再保存用户服务的固定地址。

然后做两个实验：

- 停止 `user-service`，等实例变为不健康或消失，再请求，应得到“没有健康实例”的 503 错误。
- 重新启动 `user-service`，实例恢复后，请求也恢复。

---

## 8. 可选实验：启动第二个用户服务实例

保持第一个 `4001` 实例运行，在另一个终端启动 `4002`：

Git Bash：

```bash
USER_SERVICE_PORT=4002 pnpm --filter user-service start:dev
```

PowerShell：

```powershell
$env:USER_SERVICE_PORT=4002
pnpm --filter user-service start:dev
Remove-Item Env:USER_SERVICE_PORT
```

Nacos 控制台中应该出现两个实例。连续请求网关多次：

```bash
curl.exe http://127.0.0.1:3000/users/1
curl.exe http://127.0.0.1:3000/users/1
curl.exe http://127.0.0.1:3000/users/1
```

观察响应中的 `servedBy`，应逐渐看到 `user-service:4001` 和 `user-service:4002`。这就是“服务扩容后，调用方不需要修改固定 IP”的直观意义。

---

## 9. 第五步：使用 Nacos 配置中心

### 9.1 在控制台创建配置

进入：

```text
配置管理 -> 配置列表 -> public -> 新建配置
```

填写：

| 字段 | 值 |
|---|---|
| Data ID | `api-gateway.json` |
| Group | `DEFAULT_GROUP` |
| 配置格式 | `JSON` |

内容：

```json
{
  "message": "hello from nacos",
  "requestTimeoutMs": 3000
}
```

三者要区分：

- **Namespace**：隔离开发、测试、生产环境；客户端通常填写命名空间 ID，不只是显示名称。
- **Group**：对配置或服务做逻辑分组，默认是 `DEFAULT_GROUP`。
- **Data ID**：一份配置的唯一标识，常与一个应用对应。

### 9.2 读取并监听配置

创建 `apps/api-gateway/src/gateway-config.service.ts`：

```ts
import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { NacosConfigClient } from 'nacos';

interface GatewayConfig {
  message: string;
  requestTimeoutMs: number;
}

type CloseableConfigClient = NacosConfigClient & {
  close(): void;
};

@Injectable()
export class GatewayConfigService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(GatewayConfigService.name);
  private readonly dataId = 'api-gateway.json';
  private readonly group = 'DEFAULT_GROUP';

  private config: GatewayConfig = {
    message: 'local default',
    requestTimeoutMs: 3000,
  };

  private readonly client = new NacosConfigClient({
    serverAddr: process.env.NACOS_SERVER_ADDR ?? '127.0.0.1:8848',
    namespace: process.env.NACOS_NAMESPACE ?? 'public',
    username: process.env.NACOS_USERNAME,
    password: process.env.NACOS_PASSWORD,
  }) as CloseableConfigClient;

  async onModuleInit() {
    await this.client.ready();

    const content = await this.client.getConfig(this.dataId, this.group);
    if (content) {
      this.apply(content);
    }

    this.client.subscribe(
      { dataId: this.dataId, group: this.group },
      (updatedContent: string) => {
        this.apply(updatedContent);
      },
    );
  }

  get current(): Readonly<GatewayConfig> {
    return this.config;
  }

  private apply(content: string) {
    try {
      const value = JSON.parse(content) as Partial<GatewayConfig>;

      this.config = {
        message:
          typeof value.message === 'string'
            ? value.message
            : this.config.message,
        requestTimeoutMs:
          typeof value.requestTimeoutMs === 'number' &&
          value.requestTimeoutMs > 0
            ? value.requestTimeoutMs
            : this.config.requestTimeoutMs,
      };

      this.logger.log(`Configuration updated: ${JSON.stringify(this.config)}`);
    } catch {
      this.logger.error('Invalid JSON received from Nacos');
    }
  }

  onModuleDestroy() {
    this.client.close();
  }
}
```

这里有两个动作：

- 启动时用 `getConfig()` 读取一次，防止错过订阅前的当前配置。
- 启动后用 `subscribe()` 监听变化，把新值保存到内存。

**配置推送不等于所有东西自动生效。** 只有业务代码每次读取 `current`，或者显式重建相关对象时，新值才会被使用。

### 9.3 暴露一个配置检查接口

创建 `apps/api-gateway/src/config.controller.ts`：

```ts
import { Controller, Get } from '@nestjs/common';
import { GatewayConfigService } from './gateway-config.service';

@Controller('config')
export class ConfigController {
  constructor(private readonly config: GatewayConfigService) {}

  @Get('demo')
  demo() {
    return this.config.current;
  }
}
```

把 `GatewayConfigService` 和 `ConfigController` 加入 `apps/api-gateway/src/app.module.ts`：

```ts
import { Module } from '@nestjs/common';
import { ConfigController } from './config.controller';
import { GatewayConfigService } from './gateway-config.service';
import { NacosDiscoveryService } from './nacos-discovery.service';
import { UserService } from './user.service';
import { UsersController } from './users.controller';

@Module({
  controllers: [UsersController, ConfigController],
  providers: [NacosDiscoveryService, UserService, GatewayConfigService],
})
export class AppModule {}
```

再把 `UserService` 的超时改为动态读取。只需要调整构造函数和 `timeout` 两处，完整文件如下：

```ts
import { Injectable } from '@nestjs/common';
import { ClientProxyFactory, Transport } from '@nestjs/microservices';
import { firstValueFrom, timeout } from 'rxjs';
import { GatewayConfigService } from './gateway-config.service';
import { NacosDiscoveryService } from './nacos-discovery.service';

@Injectable()
export class UserService {
  constructor(
    private readonly discovery: NacosDiscoveryService,
    private readonly config: GatewayConfigService,
  ) {}

  async findOne(id: number) {
    const instance = await this.discovery.getHealthyInstance('user-service');

    const client = ClientProxyFactory.create({
      transport: Transport.TCP,
      options: {
        host: instance.ip,
        port: instance.port,
      },
    });

    try {
      await client.connect();

      return await firstValueFrom(
        client
          .send({ cmd: 'users.findOne' }, { id })
          .pipe(timeout(this.config.current.requestTimeoutMs)),
      );
    } finally {
      await client.close();
    }
  }
}
```

### 9.4 验证动态配置

重启网关后访问：

```bash
curl.exe http://127.0.0.1:3000/config/demo
```

然后在 Nacos 控制台把配置改为：

```json
{
  "message": "changed without restart",
  "requestTimeoutMs": 5000
}
```

发布配置，不重启网关，再次访问 `/config/demo`。预期看到新值。`/users/:id` 调用也会在下次请求时使用新的超时时间。

---

## 10. 排查问题时按这条链路定位

| 现象 | 优先检查 |
|---|---|
| 控制台打不开 | 容器是否运行；`8848` 是否被占用；查看 Nacos 容器日志 |
| Nacos 中没有用户服务 | 是否在 `listen()` 后执行 `register()`；命名空间是否一致；SDK 与 Server 大版本是否兼容 |
| 有实例但网关报无健康实例 | 实例是否健康、启用、权重大于 0；网关与服务是否使用同一 Group 和 Namespace |
| 网关报 `ECONNREFUSED` | 注册的 IP/端口能否从网关环境访问；TCP 服务是否已监听；防火墙和端口映射是否正确 |
| 容器或远程环境始终连接失败 | 是否错误注册了 `127.0.0.1`；应改为调用方可达的宿主机 IP、容器 IP 或服务域名 |
| HTTP 请求没有匹配结果 | 两侧 `{ cmd: 'users.findOne' }` 是否一致；网关是否调用了错误的实例 |
| 停止服务后实例短暂存在 | 正常注销需要时间；强制 kill 后要等健康检查超时 |
| 修改配置不生效 | Data ID、Group、Namespace 是否一致；是否同时做了首次读取和订阅；业务是否真正读取了最新值 |
| Nacos 3.x 接入失败 | 本文 SDK 2.6.3 走 HTTP，不能直接按本文方式连接 Nacos 3.x |

常用的日志命令：

```bash
docker compose -f deploy/nacos/docker-compose.yml logs --tail=200 nacos
docker compose -f deploy/nacos/docker-compose.yml ps
```

---

## 11. 学习版与生产版的差距

本教程用于理解原理，不要原样当作生产方案。生产环境至少需要继续处理：

1. **Nacos 高可用**：使用集群和外部 MySQL，不使用单机 Derby 作为生产保障。
2. **认证与网络**：开启鉴权、替换默认密钥和账号、最小化权限，不把 Nacos 暴露到公网。
3. **连接复用**：缓存 `ClientProxy`，不要像教学示例一样每次请求新建连接。
4. **服务治理**：增加超时、有限重试、熔断、限流；重试非幂等操作时必须谨慎。
5. **共享契约**：可在 `packages/contracts` 维护消息 pattern、DTO 和类型，但不要共享数据库实体或内部实现。
6. **数据边界**：每个业务服务拥有自己的数据模型和数据权限，避免所有服务随意修改同一张表。
7. **优雅上下线**：停止接流量、注销实例、处理完进行中的请求，再关闭进程。
8. **观测性**：补充日志关联 ID、指标和链路追踪，否则服务增多后很难定位问题。
9. **部署独立性**：为每个服务建立独立构建、配置和发布流程，Monorepo 不应变成必须整体发布的理由。

---

## 12. 建议的下一步练习

按下面顺序练习，收益最大：

1. 把网关的随机选择改成轮询，并缓存 `ClientProxy`。
2. 新增 `order-service`，让订单服务调用用户服务，观察一条调用链。
3. 把消息 pattern 和 DTO 抽到 `packages/contracts`，让网关和用户服务共享类型。
4. 将开发、测试配置放入不同 Namespace，验证环境隔离。
5. 再引入 RabbitMQ，比较 `send()` 请求—响应与 `emit()`/消息队列事件通信的差异。

不要一开始同时学习服务网格、Kubernetes、Kafka 和复杂领域拆分。先用两个服务把“进程、通信、注册、发现、配置”这条主线跑通。

---

## 参考资料

- NestJS Microservices：<https://docs.nestjs.com/microservices/basics>
- Nacos Node.js SDK：<https://github.com/nacos-group/nacos-sdk-nodejs>
- Nacos 2.5 Docker 快速开始：<https://nacos.io/en/docs/v2.5/quickstart/quick-start-docker.html>
- Nacos Server 下载与镜像版本：<https://nacos.io/download/nacos-server/>
- Nacos 2.5 鉴权说明：<https://nacos.io/en/docs/v2.5/guide/user/auth.html>
