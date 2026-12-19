# dsh-jcodeindex

[English](README.md) · 简体中文

把 [JCodeIndex](https://github.com/Lincoln-cn/JCodeIndexer) 的本地 Java 代码索引能力带进 DeepSeek Harness（DSH）：一个 MCP 服务器（`jcodeindex`）、一份自动注册的使用技能，以及工作区、运行时与索引控制面板。

JCodeIndex 在本地解析 Java 源码并建立 SQLite 索引，可以回答「这个类/方法/字段在哪定义」「谁调用它」「这个 URL 由哪个方法处理」「这个 Bean 依赖谁」「哪些配置绑定到这个前缀」「这个类有哪些相关测试」这类问题。索引和查询都在本机完成，不调用大模型。**只有你在设置页明确点击「下载原生版」时，插件才会访问 GitHub Releases**；其他时候不联网。

## 它提供什么

- **MCP 服务器 `jcodeindex`**：通过 stdio 与 DSH 通信。随包附带 JCodeIndex 2.1.1（`vendor/java-code-indexer-2.1.1.jar`，25.4 MB），用 Java 21+ 启动；也可以使用官方 GraalVM 原生版（自带 `jindexer`，不需要 JDK）。
- **使用技能 `jcodeindex`**：插件激活时注册到全局 skills 层，教模型按场景挑选工具（符号、引用、调用图、实现/覆写、类型层次、API 路由、Bean 依赖、配置绑定、依赖声明、相关测试、复杂度与度量等）并处理多项目参数与常见错误。工具数随模式变化：单项目注册 29 个；多项目额外注册 `list_projects` 与 `search_all_projects`，共 31 个。
- **单项目 / 多项目**：单个 `projectRoot` 直连；`projects` 列表会生成一个只含 `projects:` 的 workspace 配置，由 JCodeIndex 的多项目模式加载。
- **工作区优先**：设置卡片列出 DSH 已添加的会话工作区，勾选即把它加入索引范围并在后台建立/更新索引，不用复制绝对路径；在目录右键菜单中也可以直接启用索引、移除或后台重新索引。JCodeIndex 贡献的右键菜单项带有 JCodeIndex 品牌图标，和 DSH 自带操作一眼区分。
- **运行时自动回退**：`runtimeMode` 默认 `auto`：先找可用的 Java 21+（含 `javaPath` / `JCODEINDEX_JAVA` / `JAVA_HOME` / `PATH`），找不到时尝试已安装的 GraalVM 原生版；也可以强制只用 `java` 或 `native`，并给原生版指定 `nativePath`。状态栏会显示当前生效的运行时和缺失原因。
- **可视化配置页**：在 DSH 插件页的 JCodeIndex 详情中内嵌「项目与索引设置」卡片，包含工作区勾选、运行时状态、工具加载方式与高级设置；保存时由宿主校验并热切换 MCP 服务，新增或切换的项目会自动在后台建索引，无需手动复制路径或再调一次 `reindex`，也无需重启插件。支持中英文。
- **独立「代码索引」面板**：DSH 左侧栏新增「代码索引」入口（默认固定，可用 DSH 自带功能取消固定）。面板实时展示各项目的索引状态、符号/文件数、索引占用、上次索引时间和后台任务日志；可直接添加或移除 DSH 工作区、开始/重建/重试索引及刷新状态。任务在离开面板后继续、同根复用且不伪造进度百分比；移除只取消跟踪，不删源码或 `.jindexer`。

## 环境要求

| 项 | 要求 |
| --- | --- |
| DSH | Desktop 0.3.0-rc.4 及以上（本插件在该版本实测；其他形态未验证） |
| Java | 使用内置 jar 时需要 Java 21+。本机若 `JAVA_HOME` 指向旧版本，可设置插件字段 `javaPath` 指向 JDK 21 的 `java.exe` |
| GraalVM 原生版（可选） | 官方原生构建不需要 JDK。支持 `win32-x64`、`linux-x64`、`darwin-arm64`；可在设置页由你确认后下载并校验 |
| OS | Windows 实测；Linux/macOS 的路径与原生运行时逻辑有单元测试，但未在真实 DSH Desktop 上验证 |

## 安装

### 插件市场

在 DSH 插件市场搜索 **JCodeIndex**（包名 `dsh-jcodeindex`）并点击安装（插件收录后可见，收录状态以市场为准）。

### 本地目录或源码

- DSH 插件管理 → 添加插件 → 选择本地目录（例如克隆后的 `D:\IdeaProjects\dsh-jcodeindex`，路径按实际克隆位置）。
- 源码地址：[Lincoln-cn/dsh-jcodeindex](https://github.com/Lincoln-cn/dsh-jcodeindex)。也可以用 DSH 支持的 GitHub 源码或 Release tarball 方式安装；本插件没有构建步骤，目录里只有运行所需的 JS、YAML、文档、内置 jar 与技能。

安装后插件默认启用；宿主会加载 `lib/index.js`，并按 `cordis.patch.yml` 插入 Host 插件行。无需手动修改 profile 的配置文件。

## 配置

在 DSH 插件管理 → **JCodeIndex** 的详情页中查看「项目与索引设置」卡片（字段变更保存后由宿主校验并热应用，无需重启插件）。卡片支持：

- **工作区勾选**（最省事）：卡片会列出 DSH 已注册的工作区及其目录。勾选某个工作区后插件会把它加入 `projects`、热切换 MCP 服务，并**自动在后台增量建立/更新该项目的索引**；在右键菜单选择启用索引走同一流程。启动或重载时本来就在配置里的项目不会全量重建，只有新出现或根目录变化的项目会开始后台索引；已有同根索引任务时会复用。取消勾选或移除项目只从插件配置移除，不删除源码或已有 `.jindexer`，之后重新加入会再次自动索引。此操作不会改动 DSH 自身的工作区列表。只有 DSH 没有该工作区时，才需要在「单个项目」里手填 `projectRoot`，或右键工作区目录选择「允许 JCodeIndex 索引」。
- **索引范围**：在「单个项目 / 多个项目」间切换；多项目时可逐项添加、编辑、删除项目名与根目录。非空 `projects` 优先于 `projectRoot`。
- **运行时**：显示 Java 21+ 与 GraalVM 原生版的探测状态；`runtimeMode` 可选自动（默认）、只用 Java、只用原生。可以填 `javaPath` / `nativePath`；没有 JDK 21 时，在卡片中点击「下载原生版」并确认（约 31 MB，带 SHA-256 校验，可取消），下载校验完成后自动切换到 `native`。可用「重新检查」刷新探测结果。
- **工具加载方式**：按需加载（推荐）或全部加载。
- **高级设置**（已填写高级项或运行时配置时会自动展开）：`runtimeMode`、`nativePath`、`javaPath`、`jarPath`、启动超时与工具调用超时（按秒填写，保存为毫秒）、额外环境变量（每行一条 `KEY=VALUE`，忽略空行与 `#` 开头的行）。
- **草稿与校验**：修改先暂存在草稿中，字段旁即时显示错误；点「保存并应用」才写入，「还原修改」丢弃未保存内容。若配置已在别处更新，会提示冲突并可「重新载入最新配置」，不会静默覆盖。清空项目根目录/取消全部工作区会回退到环境变量或回退配置文件。

> 首次配置的推荐流程：在插件详情打开「DSH 工作区目录」→ 勾选目标项目。插件会自动启动该项目的后台索引，大项目可稍等片刻并用 `index_status` 查看进度；不需要手动复制路径或单独调用 `reindex`。若显示「当前没有可用运行时」，点「重新检查」→ 已有 JDK 21 时确认或填写 `javaPath`；没有时点击「下载原生版」并确认。插件状态显示运行中、可用的 `mcp__jcodeindex__*` 工具出现后，即可在对话里使用 JCodeIndex。

卡片通过 DSH 官方 `configForms` 服务读写本插件的配置行，表单 schema 由插件导出、宿主校验；下方的字段表与 JSON 示例适用于手工配置。

| 字段 | 类型 | 默认 | 说明 |
| --- | --- | --- | --- |
| `projectRoot` | string | `""` | 单项目根目录（绝对路径或相对 DSH 进程工作目录）。索引在 `<projectRoot>/.jindexer/` 下 |
| `projects` | `[{name, root}]` | `[]` | 多项目列表。**非空时优先于 `projectRoot`，即使只有一项也运行在多项目模式**；`name` 唯一，`root` 为项目根目录。对每个项目，索引仍写入它自己的 `<root>/.jindexer/` |
| `runtimeMode` | `"auto" \| "java" \| "native"` | `"auto"` | `auto`：先用可用的 Java 21+，找不到时用已安装/指定的 GraalVM 原生版；`java`：只用 Java；`native`：只用原生版，不探测 Java |
| `nativePath` | string | `""` | GraalVM 原生版 `jindexer` 可执行文件路径；留空时使用插件托管的官方原生版（安装于 `%DSH_HOME%/jcodeindex/runtimes/v2.1.1/<platform>-<arch>/`） |
| `javaPath` | string | `""` | 指定 Java 可执行文件（需要 21+）。填写后作为 Java 路径的唯一候选：不合格（含主版本低于 21）立即报错、不回退，也不再尝试环境变量。留空时若设置了 `JCODEINDEX_JAVA`，则只使用它，它同样是严格候选；两者都未设置时才依次尝试 `JAVA_HOME/bin/java` 与 `PATH` 中的 `java`，其中 `JAVA_HOME` 低于 21 会被跳过并继续尝试 `PATH`。仅在选择 Java 运行时（`runtimeMode` 为 `java`，或 `auto` 选中 Java）时生效 |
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

多项目模式下，大多数工具接受 `project` 参数（不传时使用列表第一项的默认项目）；`health`、`list_projects`、`search_all_projects` 等不做项目路由。`list_projects`、`search_all_projects` 只在多项目模式下注册，可用于跨项目导航。卡片「工作区」勾选最终也会写入 `projects`（由宿主配置编辑器保存），因此同样遵循以上规则。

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

如四者都没有可用的项目根目录，插件保持启用但只注册技能并记录一条警告，MCP 服务器不会启动；勾选工作区、补上配置并保存后即会自动启动并开始后台索引，无需重启插件。

> DSH 的 profile 配置是官方支持的用户覆盖层：在 `cordis.patch.yml` 里按 `id: dsh-jcodeindex` 写入 `config:` 会整体替换插件默认配置（不深合并），因此需写全你要用的字段。普通用户建议直接用设置页；插件本身从不改写该文件。

## 使用

配置好后（或右键左侧工作区的目录行 →「使用 JCodeIndex 索引」/「重新索引」，它会自动热应用并开始后台索引）直接对助手说：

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
 │    ├─ ctx.mcpManager.register('jcodeindex', {transport:'stdio', command:<java|jindexer>, args:[...], ...})
 │    │      ├─ Java 版：java -jar <jar> --project-root <…>（stdio JSON-RPC，SQLite 索引）
 │    │      └─ 原生版：jindexer --project-root <…>
 │    ├─ ctx.inject(['skills'], scope => scope.skills.register({name:'jcodeindex', description, content}))
 │    ├─ ctx.inject(['webServer'], scope => scope.webServer.register('/api/jcodeindex/rpc' …))
 │    └─ ctx.on('loader/volatile-update', …) → 校验新设置并热切换 MCP 注册
 ├─ lib/runtime.js（运行时探测、托管原生版下载/校验/解压）
 ├─ client.js → DSH 插件详情配置卡片 + 工作区目录右键菜单
 └─ cordis.patch.yml → - insert: [{id: dsh-jcodeindex, name: dsh-jcodeindex}]
```

- **不 import 内置 MCP 包**：插件只调用运行期注入的 `mcpManager` 与 `skills` 服务，因此不依赖 `@deepseek-ai/dsh-mcp-client` 的模块解析；`@deepseek-ai/schemastery` 为可选 peer，用动态 import 尝试加载，加载不到时 `Config` 为 `undefined`（宿主跳过表单校验），插件本身照常运行。
- **内置 jar 定位**：`new URL('../vendor/java-code-indexer-2.1.1.jar', import.meta.url)`，不依赖进程 cwd。Java 运行时下优先使用 `jarPath`，否则用内置 jar；原生运行时不需要 jar。
- **多项目 workspace**：位于 `%DSH_HOME%/jcodeindex/workspaces/projects-<指纹>/`，仅包含插件生成的 `.jindexer/config.yaml`（`projects:` 列表，YAML 双引号转义）。指纹是规范化 `[[name, root], …]` 的 SHA-256 前 16 位；内容未变不重写。JCodeIndex 加载该文件后仍把各项目索引写入各自 `<root>/.jindexer/`。
- **工作区控制面**：Host 端注册 `workspaceRegistry`、`webServer` 等可选服务，通过 `ctx.webServer` 在同源路由 `/api/jcodeindex/rpc` 提供状态、配置、工作区勾选/取消、运行时探测、原生下载、后台索引任务等 JSON 操作（复用 DSH 自身的监听端口，**不新开端口**；页面使用 `fetch('/api/jcodeindex/rpc', {credentials:'same-origin'})`）。`workspaceRegistry` 只读取 DSH 已登记的工作区；勾选写入本插件的 `projects`，不会改动 DSH 自己的工作区数据库。在工作区目录的右键菜单可「启用索引 / 移除 / 重新索引」。控制面会记住已经建立索引的根目录，在项目配置保存/热切换后只给新出现或根变化的项目提交后台增量索引任务（`--index`），启动/重载时不重复全量重建；取消勾选只移除插件的索引配置，不删除项目源码或已有 `.jindexer`。
- **运行时探测**：`runtimeMode=auto` 时先解析 Java 路径（`javaPath` 优先；留空的 `JCODEINDEX_JAVA` 次之；都为空才探测 `JAVA_HOME/bin/java` 与 `PATH`；探测 Java 版本要求 21+），失败或不可用时再解析原生运行时（`nativePath` 优先，其次为插件托管的已校验 `jindexer`）。`runtimeMode=java` / `native` 只尝试对应运行时；如果没有可用项，插件保持启用并给出原因，不会无声崩溃。Java 版启动参数是 `-jar <jar> --project-root <...>`；原生版是 `<jindexer> --project-root <...>`。
- **设置与热切换**：配置字段是 Cordis volatile，设置卡片通过 DSH 官方 `configForms` 读写并带 revision 冲突保护；Host 监听 `loader/volatile-update` 后重新解析运行时/项目，只有启动相关配置变化时才注销并重新注册 MCP 服务器（先停旧服务，再按需启动新服务），保存无需重启插件。

## 随包二进制与完整性

默认 Java 运行时使用随包的 `vendor/java-code-indexer-2.1.1.jar`：它是上游 [JCodeIndexer](https://github.com/Lincoln-cn/JCodeIndexer) v2.1.1 源码执行 `mvn -B -DskipTests package` 的构建产物（shaded fat jar，25,400,717 字节），原样分发。**只有你在设置卡片中点击「下载原生版」后**，插件才从官方最新固定的 v2.1.1 Release 下载如下 GraalVM 原生构建（不带 JDK，解压后放于 `%DSH_HOME%/jcodeindex/runtimes/v2.1.1/<platform>-<arch>/`）：

| 目标平台 | 官方 Release 资产 | 大小（字节） | SHA-256 |
| --- | --- | --- | --- |
| `win32-x64` | `java-code-indexer-2.1.1-windows-amd64.zip` | 31,769,375 | `68ca1c636d891af8450369876cc65e15f64fb41e02210f962c463b06ac08885d` |
| `linux-x64` | `java-code-indexer-2.1.1-linux-amd64.tar.gz` | 32,020,931 | `5090dc02836e904be872c27d5e1ab406d430c1ec3802753a47b7713408f81c51` |
| `darwin-arm64` | `java-code-indexer-2.1.1-darwin-arm64.tar.gz` | 31,699,906 | `ba2b59b8501dfd2c8606ac8ee9946007e4521c335c31646790a0945a05288cfd` |

下载到临时文件时同时核对字节数与 SHA-256，只有完全匹配才解压其中的 `jindexer.exe` / `jindexer`；已安装原生日志会写入该目录的 `runtime.json`。你也可以不用插件下载，改用 `runtimeMode: "native"` + `nativePath` 指向自己信任的官方原生可执行文件；此时请自行确认版本。GitHub Releases 地址前缀为 `https://github.com/Lincoln-cn/JCodeIndexer/releases/download/v2.1.1/`。

SHA-256：

```
1D3DC13E35B302198F6A1B21C037D10AAFAE5613BC9BDC3A4DE437E9F47A5BF1
```

需要自行复现时：使用 JDK 21 构建 JCodeIndex v2.1.1，得到 `target/java-code-indexer-2.1.1.jar`，其哈希应与上面一致（不同 JDK/时间戳的构建产物哈希可能不同，这不影响功能）。支持上游项目请前往该仓库；本插件问题在本插件仓库反馈。

## 数据与隐私

- MCP 服务器由插件作为子进程启动，仅通过 stdio 与 DSH 交换 JSON-RPC；插件与 MCP 服务器都不单独监听端口，也不需要联网账号。设置卡片使用 DSH 既有 Web 服务的同源路由 `/api/jcodeindex/rpc`；该路由的访问受 DSH 自身的登录/来源边界保护，不是公开监听端口。
- 只有「下载原生版」会联网：从固定的 JCodeIndexer GitHub Release 地址下载原生包到临时文件，校验大小与 SHA-256 后解压安装；失败或取消不会覆盖现有运行时。
- Java 子进程继承 DSH 去敏后的环境变量，再合并 `env` 字段；配置的 `env` 不写入磁盘。
- 索引数据库与 JCodeIndex 的监听器缓存位于项目根的 `.jindexer/`；多项目 workspace 只在 `%DSH_HOME%/jcodeindex/workspaces/` 写一个配置 YAML；托管原生版位于 `%DSH_HOME%/jcodeindex/runtimes/v2.1.1/<platform>-<arch>/`。禁用/卸载插件不会自动删除索引、配置 YAML 或已下载的原生版。
- 不要把密钥放进 `env`；需要凭据时请用 DSH 的凭据机制。

## 排错

| 现象 | 处理 |
| --- | --- |
| 没有 `mcp__jcodeindex__*` 工具 | 确认插件已启用；打开插件详情的「项目与索引设置」卡片：是否已勾选工作区、是否显示可用运行时。若显示「未找到可用运行时」按下方 Java/原生版提示处理；保存后会自动热应用 |
| 报 Java 版本不足 / 未找到 Java 21+ | 安装 JDK 21+，把 `javaPath` 指向其可执行文件（或仅设 `JAVA_HOME` 并确认 DSH 能读到）；也可以改 `runtimeMode: "native"`（需已有 `nativePath` 或托管原生版），或把运行时设为自动后使用原生版。没有 JDK 时在卡片点「下载原生版」 |
| 原生版下载失败或校验失败 | 检查网络能否访问 `github.com/Lincoln-cn/JCodeIndexer/releases`；失败/取消不会改动已有 Java 配置或旧原生版。可重试下载，或自己从同一 Release 下载并核对上表 SHA-256 后，用 `nativePath` 指定可执行文件 |
| 原生运行时提示平台不支持 | 官方仅提供 `win32-x64`、`linux-x64`、`darwin-arm64`，其他平台请使用 Java 21+ 运行时 |
| `找不到内置的 JCodeIndex jar` | 重装插件；或把 `jarPath` 指向一份 JCodeIndex 2.1.1 的 `java-code-indexer-2.1.1.jar` |
| 首次搜索没有结果 | 新增/勾选工作区后后台索引已自动启动；大项目首次可能尚未完成，查 `index_status` 并稍等再重试。若提示自动索引启动失败（如运行时当时不可用），修正运行时后手动 `reindex`；首次建议 `toolCallTimeoutMs` 设为 600000 以上 |
| 工具调用超时 | 调大 `toolCallTimeoutMs`；`reindex` 是同步的，大项目会较慢；也可减少 `INDEXER_THREADS` 之外的并发查询 |
| 修改代码后结果陈旧 | 默认文件监听器会增量更新；也可手动 `reindex` 或重启插件 |
| 查询异常或 `reindex` 报 `SQLITE_CORRUPT_VTAB` / `database disk image is malformed` | 旧索引缓存损坏（索引可以重建，源码不会受影响）：先禁用插件，把 `<项目根>/.jindexer/index.db`、`index.db-shm`、`index.db-wal` 移到备份目录，再启用插件并调用 `reindex` |
| 改了设置没生效 | 在设置卡片中保存后会自动热应用；工作区勾选与右键操作即时提交。若手改了旧版回退 JSON，请改为在设置页填写并保存，或重启插件/DSH 让回退值重新读取 |
| 卡片提示「本地控制接口不可用」 | Host 端 `/api/jcodeindex/rpc` 未注册成功或界面未重载：先刷新 DSH 页面；若仍失败，确认 DSH 版本、插件 Host 侧是否加载，并查看 DSH 日志后重新启用插件 |

## 开发与校验

```powershell
# 单元测试（配置/插件/客户端 + 运行时下载与本地控制面，共 75 项；不启动真实 JVM 或真实下载）
npm test
# 端到端冒烟：真实 Java 21 + jar + 在本仓库上完成一次索引与查询
npm run smoke
# 打包前自检 + 生成 tarball
npm pack
```

- `lib/index.js` 是 Host 端运行期源文件（含工作区/运行时/配置控制中心），`lib/runtime.js` 负责运行时探测与原生包下载/校验；都无构建步骤、无运行时 npm 依赖（`@deepseek-ai/schemastery` 为可选 peer，由 DSH 宿主提供）。项目配置热应用后，控制中心会比较启动时记录的根目录集合：已有的不重建，新出现或根变化的提交后台 `--index` 任务，运行中同根任务去重。
- `client.js` 是浏览器端配置卡片，同样无构建步骤：以 classic `window.__ModuleLoader__.load` 模块注册（`id` 等于包名），只 `require('react')`，通过 `plugins.bundle.config` 插槽挂到 bundle 详情页，并通过 `ctx.configForms` 订阅/提交带 revision 的 `mutate(ops, expectedRevision)` 操作；还通过 `contextMenus.register` 给工作区目录行添加「允许 JCodeIndex 索引 / 移除索引 / 重新索引」菜单，并通过同源 `fetch('/api/jcodeindex/rpc')` 访问 Host 端控制接口。样式只使用 DSH 主题 token。
- 本地用普通 `node` 运行测试时，若没有全局的 `@deepseek-ai/schemastery`，可在本目录建 `node_modules/@deepseek-ai/schemastery` 指向已安装 DSH profile 里的同名包（仅用于校验表单 schema，不必提交）。

## 许可

插件代码以 [MIT License](LICENSE) 发布。随包的 JCodeIndex MCP 服务器 jar 来自 [Lincoln-cn/JCodeIndexer](https://github.com/Lincoln-cn/JCodeIndexer)（MIT），版权归其作者所有。GitHub Release 上的 GraalVM 原生构建不随 npm/插件包分发；下载后仍受上游 MIT 许可及其中所含第三方许可约束。
