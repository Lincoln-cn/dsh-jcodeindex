# dsh-jcodeindex

[English](README.md) · 简体中文

把 [JCodeIndex](https://github.com/Lincoln-cn/JCodeIndexer) 的本地 Java 代码索引能力带进 DeepSeek Harness（DSH）：一个 MCP 服务器（`jcodeindex`）加一份自动注册的使用技能。

JCodeIndex 在本地解析 Java 源码并建立 SQLite 索引，可以回答「这个类/方法/字段在哪定义」「谁调用它」「这个 URL 由哪个方法处理」「这个 Bean 依赖谁」「哪些配置绑定到这个前缀」「这个类有哪些相关测试」这类问题。插件本身**不联网**，也不调用大模型；索引和查询都在本机完成。

## 它提供什么

- **MCP 服务器 `jcodeindex`**：随包附带构建好的 JCodeIndex 2.1.1 MCP 服务器（`vendor/java-code-indexer-2.1.1.jar`，25.4 MB），通过 stdio 与 DSH 通信，无需另行安装 JCodeIndex。
- **使用技能 `jcodeindex`**：插件激活时注册到全局 skills 层，教模型按场景挑选工具（符号、引用、调用图、实现/覆写、类型层次、API 路由、Bean 依赖、配置绑定、依赖声明、相关测试、复杂度与度量等）并处理多项目参数与常见错误。工具数随模式变化：单项目注册 29 个；多项目额外注册 `list_projects` 与 `search_all_projects`，共 31 个。
- **单项目 / 多项目**：单个 `projectRoot` 直连；`projects` 列表会生成一个只含 `projects:` 的 workspace 配置，由 JCodeIndex 的多项目模式加载。
- **可用性检查**：启动前探测 Java 主版本（要求 21+）与 jar 是否存在；配置缺失时给出明确提示，不会让插件无声崩溃。
- **可视化配置页**：在 DSH 插件页的 JCodeIndex 详情中内嵌「项目与索引设置」卡片，用表单完成常用配置；保存时由宿主校验并热切换 MCP 服务，无需重启插件，支持中英文。

## 环境要求

| 项 | 要求 |
| --- | --- |
| DSH | Desktop 0.3.0-rc.4 及以上（本插件在该版本实测；其他形态未验证） |
| Java | 运行 MCP 服务器需要 Java 21+。本机若 `JAVA_HOME` 指向旧版本，可设置插件字段 `javaPath` 指向 JDK 21 的 `java.exe` |
| OS | Windows 实测；代码使用 `path` / `child_process.spawn`，未在 Linux/macOS 上验证 |

## 安装

### 插件市场

在 DSH 插件市场搜索 **JCodeIndex**（包名 `dsh-jcodeindex`）并点击安装（插件收录后可见，收录状态以市场为准）。

### 本地目录或源码

- DSH 插件管理 → 添加插件 → 选择本地目录（例如克隆后的 `D:\IdeaProjects\dsh-jcodeindex`，路径按实际克隆位置）。
- 源码地址：[Lincoln-cn/dsh-jcodeindex](https://github.com/Lincoln-cn/dsh-jcodeindex)。也可以用 DSH 支持的 GitHub 源码或 Release tarball 方式安装；本插件没有构建步骤，目录里只有运行所需的 JS、YAML、文档、内置 jar 与技能。

安装后插件默认启用；宿主会加载 `lib/index.js`，并按 `cordis.patch.yml` 插入 Host 插件行。无需手动修改 profile 的配置文件。

## 配置

在 DSH 设置 → 插件 → **JCodeIndex** 的详情页中查看「项目与索引设置」卡片（字段变更保存后由宿主校验并热应用，无需重启插件）。卡片支持：

- **索引范围**：在「单个项目 / 多个项目」间切换；多项目时可逐项添加、编辑、删除项目名与根目录。
- **工具加载方式**：按需加载（推荐）或全部加载。
- **高级设置**（已填写高级项时会自动展开）：Java 21+ 可执行文件、自定义 JAR 路径、启动超时与工具调用超时（按秒填写，保存为毫秒）、额外环境变量（每行一条 `KEY=VALUE`，忽略空行与 `#` 开头的行）。
- **草稿与校验**：修改先暂存在草稿中，字段旁即时显示错误；点「保存并应用」才写入，「还原修改」丢弃未保存内容。若配置已在别处更新，会提示冲突并可「重新载入最新配置」，不会静默覆盖。清空项目根目录会回退到环境变量或回退配置文件。

卡片通过 DSH 官方 `configForms` 服务读写本插件的配置行，表单 schema 由插件导出、宿主校验；下方的字段表与 JSON 示例适用于手工配置。

| 字段 | 类型 | 默认 | 说明 |
| --- | --- | --- | --- |
| `projectRoot` | string | `""` | 单项目根目录（绝对路径或相对 DSH 进程工作目录）。索引在 `<projectRoot>/.jindexer/` 下 |
| `projects` | `[{name, root}]` | `[]` | 多项目列表。**非空时优先于 `projectRoot`，即使只有一项也运行在多项目模式**；`name` 唯一，`root` 为项目根目录。对每个项目，索引仍写入它自己的 `<root>/.jindexer/` |
| `javaPath` | string | `""` | 指定 Java 可执行文件（需要 21+）。填写后作为唯一候选：不合格（含主版本低于 21）立即报错、不回退，也不再尝试环境变量。留空时若设置了 `JCODEINDEX_JAVA`，则只使用它，它同样是严格候选（不合格立即报错）；两者都未设置时才依次尝试 `JAVA_HOME/bin/java` 与 `PATH` 中的 `java`，其中 `JAVA_HOME` 低于 21 会被跳过并继续尝试 `PATH` |
| `jarPath` | string | `""` | 覆盖内置的 JCodeIndex MCP 服务器 jar。留空使用随包附带的 2.1.1 版本 |
| `toolLoading` | `"on-demand" \| "eager"` | `"on-demand"` | `on-demand`：工具需先经 `mcp__jcodeindex__load_tools` 加载（按需注入，节省上下文）；`eager`：所有 MCP 工具一开始就可见 |
| `startupTimeoutMs` | number | `60000` | MCP 服务器启动超时（1000–300000） |
| `toolCallTimeoutMs` | number | `600000` | 单次工具调用超时（1000–3600000）。首次索引大项目耗时较长，默认给了 10 分钟 |
| `env` | `Record<string,string>` | `{}` | 传给 Java 子进程的附加环境变量（在 DSH 清理过的宿主环境之上合并），例如 `{"INDEXER_THREADS":"6","INDEXER_LOG_LEVEL":"DEBUG"}` |

### 单项目示例

```json
{
  "projectRoot": "D:/IdeaProjects/JCodeIndex"
}
```

### 多项目示例

```json
{
  "projects": [
    { "name": "gateway", "root": "D:/work/gateway" },
    { "name": "order-service", "root": "D:/work/order-service" }
  ],
  "toolLoading": "eager",
  "toolCallTimeoutMs": 900000
}
```

多项目模式下，大多数工具接受 `project` 参数（不传时使用列表第一项的默认项目）；`health`、`list_projects`、`search_all_projects` 等不做项目路由。`list_projects`、`search_all_projects` 只在多项目模式下注册，可用于跨项目导航。

### 优先级与回退配置文件

项目来源的解析顺序：

1. 插件配置的 `projects`（非空）→ 多项目模式；
2. 插件配置的 `projectRoot` → 单项目模式；
3. 环境变量 `JCODEINDEX_PROJECT_ROOT` → 单项目模式；
4. 回退文件 `%DSH_HOME%/jcodeindex/config.json`（`DSH_HOME` 默认为 `%USERPROFILE%\.dsh`）→ 支持 `projectRoot` 或 `projects`，经与插件配置相同的校验。

示例：`C:\Users\<你>\.dsh\jcodeindex\config.json`

```json
{
  "projectRoot": "D:/IdeaProjects/JCodeIndex"
}
```

如四者都没有可用的项目根目录，插件保持启用但只注册技能并记录一条警告，MCP 服务器不会启动；补上配置并保存后即会自动启动，无需重启插件。

> DSH 的 profile 配置是官方支持的用户覆盖层：在 `cordis.patch.yml` 里按 `id: dsh-jcodeindex` 写入 `config:` 会整体替换插件默认配置（不深合并），因此需写全你要用的字段。普通用户建议直接用设置页；插件本身从不改写该文件。

## 使用

配置好后直接对助手说：

- 「用 JCodeIndex 看下 `OrderService` 的调用链，谁调了它、它又调了谁？」
- 「这个 Spring 项目里 `/api/orders/{id}` 路由对应哪个方法？」
- 「`PaymentProperties` 绑定到哪些配置项？」
- 「`OrderController` 有哪些相关测试？改之前先看看影响面。」

模型会按内置技能：先 `index_status` / `health`，必要时 `reindex`，再用 `search_symbols` / `find_symbol` / `find_references` / `get_call_graph` 等定位，最后用 `read` 读源码确认。

- `toolLoading: "on-demand"` 时，模型第一步会调用 `mcp__jcodeindex__load_tools`，参数是**原始工具名**数组（不带 `mcp__jcodeindex__` 前缀），加载后的工具在下一轮可用。
- `toolLoading: "eager"` 时，工具直接以 `mcp__jcodeindex__<原始名>` 出现。

技能内容在 [`skills/jcodeindex/SKILL.md`](skills/jcodeindex/SKILL.md)，包含全部 31 个工具（单项目 29 个 + 多项目专属 2 个）的分组速查与排错建议。

## 架构与实现

```
DSH Host
 ├─ lib/index.js（Host 插件：name=dsh-jcodeindex，inject=['mcpManager']）
 │    ├─ ctx.mcpManager.register('jcodeindex', {transport:'stdio', command:<java>, args:[...], ...})
 │    │      └─ JCodeIndex McpServer --project-root <…>（stdio JSON-RPC，SQLite 索引）
 │    └─ ctx.inject(['skills'], scope => scope.skills.register({name:'jcodeindex', description, content}))
 └─ cordis.patch.yml → - insert: [{id: dsh-jcodeindex, name: dsh-jcodeindex}]
```

- **不 import 内置 MCP 包**：插件只调用运行期注入的 `mcpManager` 与 `skills` 服务，因此不依赖 `@deepseek-ai/dsh-mcp-client` 的模块解析；`@deepseek-ai/schemastery` 为可选 peer，用动态 import 尝试加载，加载不到时 `Config` 为 `undefined`（宿主跳过表单校验），插件本身照常运行。
- **内置 jar 定位**：`new URL('../vendor/java-code-indexer-2.1.1.jar', import.meta.url)`，不依赖进程 cwd。
- **多项目 workspace**：位于 `%DSH_HOME%/jcodeindex/workspaces/projects-<指纹>/`，仅包含插件生成的 `.jindexer/config.yaml`（`projects:` 列表，YAML 双引号转义）。指纹是规范化 `[[name, root], …]` 的 SHA-256 前 16 位；内容未变不重写。JCodeIndex 加载该文件后仍把各项目索引写入各自 `<root>/.jindexer/`。
- **路径探测**：`javaPath` 优先；它与（在其留空时的）`JCODEINDEX_JAVA` 都是严格的首选候选，不合格立即报错、不回退。只有两者都未设置时才依次探测 `JAVA_HOME/bin/java` 与 `PATH` 中的 `java`，`JAVA_HOME` 版本低于 21 则跳过并继续尝试 `PATH`。没有任何候选满足 21+ 时，注册失败并列出每个尝试候选及原因。

## 随包二进制与完整性

插件不下载任何东西。`vendor/java-code-indexer-2.1.1.jar` 是上游 [JCodeIndexer](https://github.com/Lincoln-cn/JCodeIndexer) v2.1.1 源码执行 `mvn -B -DskipTests package` 的构建产物（shaded fat jar，25,400,717 字节），原样分发。

SHA-256：

```
1D3DC13E35B302198F6A1B21C037D10AAFAE5613BC9BDC3A4DE437E9F47A5BF1
```

需要自行复现时：使用 JDK 21 构建 JCodeIndex v2.1.1，得到 `target/java-code-indexer-2.1.1.jar`，其哈希应与上面一致（不同 JDK/时间戳的构建产物哈希可能不同，这不影响功能）。支持上游项目请前往该仓库；本插件问题在本插件仓库反馈。

## 数据与隐私

- MCP 服务器由插件作为子进程启动，仅通过 stdio 与 DSH 交换 JSON-RPC；插件与 MCP 服务器都不监听端口，也不需要联网账号。
- Java 子进程继承 DSH 去敏后的环境变量，再合并 `env` 字段；配置的 `env` 不写入磁盘。
- 索引数据库与 JCodeIndex 的监听器缓存位于项目根的 `.jindexer/`；多项目 workspace 只在 `%DSH_HOME%/jcodeindex/workspaces/` 写一个配置 YAML。删除插件不会自动删除这些用户数据。
- 不要把密钥放进 `env`；需要凭据时请用 DSH 的凭据机制。

## 排错

| 现象 | 处理 |
| --- | --- |
| 没有 `mcp__jcodeindex__*` 工具 | 确认插件已启用；查看插件日志：是否提示未配置项目根目录，或 Java/jar 校验失败；在设置页修改并保存（会自动热应用） |
| 报 Java 版本不足 | 安装 JDK 21+，把 `javaPath` 指向其可执行文件；仅改 `JAVA_HOME` 也可，但请确认 DSH 能读到 |
| `找不到内置的 JCodeIndex jar` | 重装插件；或把 `jarPath` 指向一份 JCodeIndex 2.1.1 的 `java-code-indexer-2.1.1.jar` |
| 首次搜索没有结果 | 大项目索引尚未完成：查 `index_status`，稍后重试或手动 `reindex`；首次建议 `toolCallTimeoutMs` 设为 600000 以上 |
| 工具调用超时 | 调大 `toolCallTimeoutMs`；`reindex` 是同步的，大项目会较慢；也可减少 `INDEXER_THREADS` 之外的并发查询 |
| 修改代码后结果陈旧 | 默认文件监听器会增量更新；也可手动 `reindex` 或重启插件 |
| 查询异常或 `reindex` 报 `SQLITE_CORRUPT_VTAB` / `database disk image is malformed` | 旧索引缓存损坏（索引可以重建，源码不会受影响）：先禁用插件，把 `<项目根>/.jindexer/index.db`、`index.db-shm`、`index.db-wal` 移到备份目录，再启用插件并调用 `reindex` |
| 改了设置没生效 | 在设置卡片中保存后会自动热应用；若手改了旧版回退 JSON，请改为在设置页填写并保存，或重启插件/DSH 让回退值重新读取 |

## 开发与校验

```powershell
# 单元测试（内置 mock ctx，不启动真实 JVM；需要能解析 @deepseek-ai/schemastery 时见下）
npm test
# 端到端冒烟：真实 Java 21 + jar + 在本仓库上完成一次索引与查询
npm run smoke
# 打包前自检 + 生成 tarball
npm pack
```

- `lib/index.js` 是 Host 端运行期源文件，无构建步骤、无运行时 npm 依赖（`@deepseek-ai/schemastery` 为可选 peer，由 DSH 宿主提供）。
- `client.js` 是浏览器端配置卡片，同样无构建步骤：以 classic `window.__ModuleLoader__.load` 模块注册（`id` 等于包名），只 `require('react')`，通过 `plugins.bundle.config` 插槽挂到 bundle 详情页，并通过 `ctx.configForms` 订阅/提交带 revision 的 `mutate(ops, expectedRevision)` 操作。样式只使用 DSH 主题 token。
- 本地用普通 `node` 运行测试时，若没有全局的 `@deepseek-ai/schemastery`，可在本目录建 `node_modules/@deepseek-ai/schemastery` 指向已安装 DSH profile 里的同名包（仅用于校验表单 schema，不必提交）。

## 许可

插件代码以 [MIT License](LICENSE) 发布。随包的 JCodeIndex MCP 服务器 jar 来自 [Lincoln-cn/JCodeIndexer](https://github.com/Lincoln-cn/JCodeIndexer)（MIT），版权归其作者所有。
