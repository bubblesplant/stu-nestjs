# NestJS 微服务：妙用清单与练习路线

先给结论：**「跨应用调用 service」只是微服务最表层的作用**，它是实现后面所有好处的手段。真正的价值在于下面这些能力，每一项都可以在你这个项目上亲手练一遍。

前置状态（2026-12-06 已确认）：`GET /users/1` 全链路已经跑通（HTTP 3000 → TCP 3001 → 返回 Ada），`nestjs-microservices-fix-steps.md` 的 10 步已完成。

## 总览

| 序号 | 练习                                 | 微服务在这里解决什么                                              | 需要              |
| ---- | ------------------------------------ | ----------------------------------------------------------------- | ----------------- |
| A1   | 横切能力复用（管道 / 守卫 / 拦截器） | 微服务和 HTTP 共用一套 AOP，校验、鉴权、日志不用每个 handler 手写 | 无                |
| A2   | 统一错误协议                         | 异常跨过进程边界后语义不丢                                        | 无                |
| A3   | 契约层                               | 模式名和类型只写一处，并在运行时校验                              | 无                |
| A4   | 超时 → 重试 → 熔断 → 降级            | 一个服务变慢或挂掉，不拖垮调用方                                  | `cockatiel`       |
| A5   | 流式响应                             | 大结果分批推送，调用方逐条拿到                                    | 无                |
| A6   | 混合应用                             | 一个服务同时对外提供 HTTP、对内提供消息                           | 无                |
| A7   | 优雅停机                             | 发版时不丢正在处理的消息                                          | 无                |
| B1   | 换传输层不改业务代码                 | 服务之间不再互相知道地址，由中间件负责发现和重连                  | NATS + Docker     |
| B2   | 多实例分发                           | 水平扩容、高可用                                                  | NATS + Docker     |
| B3   | 事件扇出                             | 发布方不认识消费者，加消费者不用改发布方                          | NATS + Docker     |
| B4   | 异步任务                             | 耗时任务不阻塞 HTTP，高峰期先排队后处理                           | NATS + Docker     |
| B5   | 消息确认、重试、死信                 | 处理失败的消息不丢，也不会无限重试                                | RabbitMQ + Docker |
| B6   | 调用链追踪 + 健康检查                | 一次请求跨了几个服务，日志能串起来                                | NATS + Docker     |
| C1   | 数据自治 + 聚合                      | 每个服务独占自己的库，数据模型解耦                                | 无                |
| C2   | 跨服务写 + 最终一致性                | 没有跨库事务时，用「事件 + 补偿」替代                             | NATS + Docker     |
| C3   | 故障隔离演练                         | 非核心服务挂掉，主链路不受影响                                    | NATS + Docker     |
| C4   | gRPC 契约                            | 跨进程也有严格的类型，还能跨语言                                  | `@grpc/grpc-js`   |

建议按顺序做。A 组只用现有的 TCP，今天就能开始；B 组需要先启动中间件；C 组是架构层面的东西，放最后。

---

## 阶段 A：只用 TCP，零额外依赖

### A1 横切能力复用

**作用**：`@MessagePattern` 标注的方法和 `@Get()` 标注的方法走同一套管道、守卫、拦截器、过滤器。你之前在 HTTP 上学的那套 AOP 在微服务里完全适用。

**练习**

1. 在 user-service 的 `AppModule` 里注册一个全局拦截器（`APP_INTERCEPTOR`），打印模式名和耗时。
2. 在拦截器里调用 `context.getType()`，确认微服务请求返回的是 `'rpc'` 而不是 `'http'`。
3. 加一个全局管道，用 `class-validator` 校验 `@Payload()` 的内容。

**验证**：请求 `/users/1`，user-service 的终端应打印出 `users.findById` 和耗时；发一个非法 payload，应被管道拦下。

**要理解**：校验放在服务端而不是只放在网关，因为「调用方不一定只有网关」。

### A2 统一错误协议

**作用**：异常抛出后要跨过进程边界，默认的序列化方式可能丢信息，需要你自己定一个协议。

**练习**

1. 在 user-service 的 `findById` 里对 `id < 0` 抛 `UnauthorizedException` 或 `RpcException('invalid id')`。
2. 在网关的 `catch` 里把 `error` 完整打印出来，看清它长什么样、带了哪些字段。
3. 在 user-service 写一个继承 `BaseRpcExceptionFilter` 的全局过滤器，统一回包形状，比如 `{ code, message }`。
4. 在网关写一个对应的映射函数，把 `code` 转成 HTTP 状态码。

**验证**：`GET /users/-1` 返回你约定的状态码和错误信息，并且网关终端的日志能对上。

**要理解**：跨进程之后没有「同一个异常类」这回事，只有「约定好的数据」。

### A3 契约层

**作用**：`client.send<User | null, number>('users.findById', id)` 里的泛型只是编译期的声明，跨过进程后运行时没有任何检查。模式名在两边各写一遍，拼错一个字母就变成 3 秒超时。

**练习**

1. 先做实验：让 user-service 返回 `{ id: 1 }`（故意漏掉 `name`）。跑 `typecheck`，两个应用都不会报错，但响应已经不对了。
2. 在网关里写一个薄薄的 `UserClient` 类，把 `send`、`timeout`、错误映射都收进去，`AppService` 只依赖它。模式名只出现在这一个文件里。
3. 把模式名常量和 `User` 类型抽到 `packages/shared`，两个应用都加 `"shared": "workspace:*"`。

**要踩的坑**（抽到 shared 时）：`packages/shared/package.json` 现在是默认模板，`main` 指向不存在的 `index.js`；需要补 `exports`，并在 `rspack.config.ts` 的 `nodeExternals` 里放行，否则打包时找不到这个包。

**要理解**：契约层（也叫防腐层）是隔离「我的代码」和「别人的服务」的地方，以后换传输层、加重试都只改这一处。

### A4 超时 → 重试 → 熔断 → 降级

**作用**：这是微服务里最重要的一组能力。你现在已经有了第一层（`timeout(3000)`）。

**准备**：在 user-service 用环境变量 `FAIL_MODE` 做故障注入，`slow` 表示睡 5 秒，`crash` 表示直接抛错，不加则正常。这样不用改代码就能切换故障。

**练习**

1. **重试**：用 RxJS 的 `retry` 对连接失败重试 2 次。测一下 `retry` 包在 `timeout` 外面和里面两种顺序的总耗时，想清楚为什么不同。
2. **幂等**：想一下「查用户」可以重试，「创建订单」为什么不能随便重试。
3. **熔断**：安装 `cockatiel`，用它的熔断策略包住 `UserClient.findById`。连续失败若干次后，在一段时间内直接快速失败，不再真的发请求。
4. **降级**：熔断或超时后，返回一份缓存里的数据或占位数据，而不是直接给用户 504。

**验证**：`FAIL_MODE=slow` 时第一个请求 504；连续几次之后，请求在几毫秒内返回降级结果；user-service 恢复后，熔断器自动半开、再闭合。

**要理解**：雪崩的成因是「下游慢 → 上游线程和连接被占满 → 上游也慢」，熔断是为了尽快释放资源。

### A5 流式响应

**作用**：handler 不必一次性返回，可以返回 Observable 逐条推送；调用方的 `send()` 拿到的也是流。

**练习**

1. user-service 新增 `users.list`，返回一个每 500 毫秒推一个用户的 Observable，共 3 条。
2. 网关先聚合（`toArray`）后一次返回，再改成 HTTP 的 SSE 逐条透传。

**验证**：网关日志里 3 条到达的时间点相隔约 500 毫秒。

**要理解**：这是 LLM 打字机效果、大数据量导出的基础形态，和你之前设计的业务导入导出直接相关。

### A6 混合应用

**作用**：一个服务既监听 HTTP 又监听消息。对内走消息，对外（或给运维探活）走 HTTP。

**练习**

1. user-service 的 `main.ts` 恢复 `NestFactory.create`（Fastify 适配器），然后用 `app.connectMicroservice()` 接上 TCP `3001`，`await app.startAllMicroservices()`。
2. HTTP 监听 `3002`（不是 3000 也不是 3001），加一个 `GET /healthz`。

**验证**：`/healthz` 返回 200，网关的 `/users/1` 照常返回 Ada。

**要理解**：这正好补上你之前踩的坑——当时 TCP 和 HTTP 抢同一个端口 3000，所以 `EADDRINUSE`。`connectMicroservice` 的正确用法是端口错开。

### A7 优雅停机

**作用**：发版或缩容时，先把手上正在处理的消息处理完，再退出，不丢请求。

**练习**

1. 让 user-service 的 handler 睡 3 秒后打印「处理完成」。
2. 在 `listen()` 之前加 `app.enableShutdownHooks()`，在 service 里实现 `OnModuleDestroy`，打印「关闭」。
3. 发一个请求，立刻按 `Ctrl+C`，对比加与不加的日志顺序。

**要理解**：K8s 滚动更新时就是靠这个机制保证旧 Pod 把请求处理完才退出。

---

## 阶段 B：引入消息中间件

### 准备环境

本机已装 Docker，但检查时 Docker Desktop 没有启动，需要先打开。没有安装 redis / nats。

| 传输层   | 需要安装的依赖（加进 catalog）       | 启动命令                                                                          |
| -------- | ------------------------------------ | --------------------------------------------------------------------------------- |
| NATS     | `@nats-io/transport-node`            | `docker run -d --name nats -p 4222:4222 nats:2`                                   |
| RabbitMQ | `amqp-connection-manager`、`amqplib` | `docker run -d --name rabbitmq -p 5672:5672 -p 15672:15672 rabbitmq:4-management` |
| Redis    | `ioredis`                            | 可选，本路线不强制使用                                                            |

### B1 换传输层，不改业务代码

**作用**：有了中间件之后，服务之间不再互相知道对方的地址和端口。服务发现、断线重连、消息暂存都由中间件负责。

**练习**

1. 把 user-service 的 `main.ts` 和网关的 `ClientsModule` 从 `Transport.TCP` 换成 `Transport.NATS`，地址 `nats://127.0.0.1:4222`。
2. `app.controller.ts`、`app.service.ts` 一行都不改。

**验证**：`/users/1` 照常返回 Ada。然后依次做三个实验并记录现象：停掉 user-service 再启动；停掉 NATS 再启动（两边都不重启）；改 user-service 的端口配置（会发现端口已经没有意义）。

**要理解**：这就是 A3 契约层带来的好处，传输层变成了一个配置项。

### B2 多实例分发

**作用**：同一个服务起多个实例，请求自动分给其中一个。这是水平扩容和高可用的基础。

**练习**

1. 先 `build` 一次 user-service，然后在三个终端各执行一次 `node apps/user-service/dist/main.cjs`，用环境变量 `INSTANCE=a/b/c` 区分，启动时打印实例名。
2. 连续请求 10 次，统计每个实例处理了几次。
3. 先预测再观察。如果每个实例都处理了全部 10 次（重复处理），在网关 `ClientsModule` 的 `options` 里加 `queue: 'users'`（队列组）再测一次。

**要理解**：广播和分发是两种不同的语义，同一个中间件两种都支持，取决于你怎么订阅。事件需要广播，命令需要分发。

### B3 事件扇出

**作用**：`send()` 是「我问你答」，`emit()` 是「我告诉你一声，不等回答」。事件的发布方不认识任何消费者。

**练习**

1. 网关加 `POST /users`，调用 `client.emit('user.created', { id, name })`，立刻返回 202。注意安装的 `@nestjs/microservices@12.6.3` 里 `emit()` 返回一个 Observable，发出成功时 complete，仍然要订阅才会真的发送。
2. user-service 用 `@EventPattern('user.created')` 把用户存下来。
3. 复制 user-service 建一个 `notification-service`，也用 `@EventPattern('user.created')`，只打印「发送欢迎邮件」。
4. 再加一个 `stats-service`，订阅同一个事件做计数。观察网关需要改几行代码（零行）。

**要理解**：新增一个下游功能不用动发布方，这是事件驱动最大的好处。代价是「事情到底做没做成，发布方不知道」，这就引出 B5。

### B4 异步任务

**作用**：耗时任务先登记、立刻返回，后台慢慢处理；高峰期任务先排队，不会把 HTTP 连接占满。

**练习**

1. 把 `notification-service` 改造成 `import-service`：`@EventPattern('import.started')` 接到任务后睡 10 秒模拟解析，把状态记在内存里。
2. 再加一个 `@MessagePattern('import.status')` 查询任务状态。
3. 网关加两个接口：`POST /imports` 发出事件并返回 `202 { taskId }`（用 `@HttpCode(202)`，否则 Nest 对 POST 默认 201）；`GET /imports/:taskId` 转发到 `import.status`。

**验证**：`POST /imports` 几毫秒内返回；马上查状态是 `pending`；10 秒后再查是 `done`。

**要理解**：这就是你之前设计的「按业务类型限制导入文件大小」那套业务导入接口的异步形态——上传到 MinIO 后，把文件 key 放进事件，由 worker 处理。

### B5 消息确认、重试、死信

**作用**：消费者收到消息后宕机，或者处理时抛错，这条消息怎么办。NATS 的基础模式不保证送达，这类需求要换成带确认和持久化队列的中间件。

**练习**

1. 换成 RabbitMQ（`Transport.RMQ`，`amqp://127.0.0.1:5672`，队列名 `imports`）。
2. **暂存实验**：先停掉 import-service，网关连续发 10 个任务；再启动 worker，观察它是否把 10 个任务都补着处理完。
3. **失败实验**：让 handler 抛错，观察 Nest 默认行为——通常会 nack 并重回队列，于是同一条失败消息被无限重试。
4. 阅读官方文档 RabbitMQ 页的 Message acknowledgement 一节，改成：失败时手动确认并把消息记录下来（或投入死信队列），而不是无限重回。

**要理解**：「至少投递一次」意味着消息可能重复到达，所以消费者要做幂等（用 taskId 去重）。

### B6 调用链追踪 + 健康检查

**作用**：一次请求跨了三四个服务，出了问题要能在日志里把它串起来。

**练习**

1. 网关为每个 HTTP 请求生成 `traceId`，写进自己的日志。
2. 用 `NatsRecordBuilder` 把 `traceId` 放进消息头，再用 `mergeMap` 把构造好的 record 发出去；下游用 `@Ctx()` 拿到 `NatsContext` 读出来，写进日志。
3. 进阶：12.6.3 里 `ClientProxy.setOnDispatchHook` 和 `Server.setOnProcessingStartHook` 可以全局挂这个逻辑，不用每次调用都写。类型定义在 `node_modules/@nestjs/microservices/client/client-proxy.d.ts` 和 `server/server.d.ts`，读注释自己接。
4. 安装 `@nestjs/terminus`，给网关加 `/health`，用它的微服务健康检查确认 user-service 可达。

---

## 阶段 C：架构层面

### C1 数据自治 + 聚合

**作用**：微服务的分界线不是「进程」，是「数据」。每个服务独占自己的库，别的服务只能通过消息来问。

**练习**

1. user-service 的数据从硬编码改成存进自己的库。用 Node 内置的 `node:sqlite` 零依赖，先用一个 Map 模拟也可以。
2. 复制出一个 `order-service`，有自己的库，只存 `{ id, userId }`。
3. 网关加 `GET /orders/:id`，需要同时返回订单和用户名。先在网关里用 `forkJoin` 并行查两个服务再拼起来。
4. 再做一版由 order-service 自己通过消息去问 user-service，比较两种做法。
5. 让 user-service 挂掉，`forkJoin` 整体失败；改成对用户查询 `catchError(() => of(null))`，订单仍然能返回，只是用户名为空。

**要理解**：两份库之间没有外键、没有 join，也不该有。这就是解耦的代价和好处。

### C2 跨服务写 + 最终一致性

**作用**：跨库就没有事务了。下单要扣库存，订单库和库存库各改各的，怎么保证一致？答案是「事件 + 补偿」。

**练习**

1. order-service 发 `order.created`；新建 `inventory-service` 消费它并扣库存。
2. 库存足够：发 `order.confirmed`，order-service 把订单置为已确认。
3. 库存不足：发 `order.rejected`，order-service 把订单置为已取消（补偿）。
4. 在 inventory-service 处理到一半时杀掉它，观察订单停在中间状态，思考谁来重试、谁来对账。

**要理解**：这是微服务最贵的部分。这也是「该不该拆」最该认真权衡的地方。

### C3 故障隔离演练

**作用**：B3 里发欢迎邮件是异步的，notification-service 挂了，`POST /users` 照样 201。对比一下：把它改成同步 `send()`，服务挂掉时 `POST /users` 就会 504。

**练习**：同一个业务，分别用同步和事件两种方式实现一遍，停掉下游服务，对比结果和响应时间。

**要理解**：哪些步骤必须同步（扣款），哪些可以事后补（发通知），决定了耦合度和可用的故障隔离程度。

### C4 gRPC 契约

**作用**：TCP 传输层用的是 NestJS 自己的协议，只适合 Nest 调 Nest。gRPC 用 protobuf 定义服务，跨进程也有严格类型，还能跨语言。

**练习**

1. 安装 `@grpc/grpc-js`，写一个 `user.proto`，定义 `UserService` 和 `User` 消息。
2. user-service 换成 `Transport.GRPC`，网关换到对应的 client。注意运行时 proto 文件的路径是相对 `dist` 解析的，需要让构建把它复制过去。
3. 观察网关拿到的是类型化的 client，方法名和参数类型都来自 proto。

**要理解**：这是 A3 契约层的终极形态——契约由一份语言无关的文件定义，两端自动对齐。

---

## 回头看

做完之后，用这几个问题检验自己是否真的理解了：

- `send` 和 `emit` 的区别，各自适合什么场景？
- 为什么跨进程之后必须有超时？没有超时会发生什么？
- 重试为什么只对幂等操作安全？
- 「数据自治」比「拆成多个进程」多了什么约束？
- 消息「至少送达一次」对消费者提出了什么要求？

如果这几题都能用自己的话回答，微服务的核心概念就掌握了。剩下的 Kafka、服务网格、分布式追踪系统，都是这些基础概念的规模化版本。
