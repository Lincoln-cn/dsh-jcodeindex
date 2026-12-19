# dsh-jcodeindex

[English](README.md) · 简体中文

把 [JCodeIndex](https://github.com/Lincoln-cn/JCodeIndexer) 的本地 Java 代码索引能力带进 DeepSeek Harness（DSH）：一个 MCP 服务器（`jcodeindex`）、一份自动注册的使用技能，以及设置卡片与独立的「代码索引」控制面板。

索引与查询都在本机完成，不调用大模型，也不需要账号。**正常使用不联网**。

## 0.5.2 提供什么

- **JCodeIndex 2.2.0 核心（随包）**：`vendor/java-code-indexer-2.2.0.jar`，Java 21+ 直接运行。2.2.0 的 MCP 服务器同时托管**唯一**的索引调度器；不再由一个 MCP 进程外面再并行启动第二个索引进程。
- **内置使用技能可正常加载**：运行时注册 `jcodeindex` 时同时提供 DSH 要求的正文与来源字段（`source: "runtime"`），修复新版本 DSH 加载技能时报 `source must be a string` 的问题。真实项目中的引用/死代码等结果边界与省上下文用法已补进随包技能。
- **独立的左侧栏「代码索引」面板**：默认固定在 DSH 导航栏，可用 DSH 自带功能取消固定。整页展示运行时、真实新鲜度、索引体积与任务阶段；可在面板中刷新、添加/移除 DSH 工作区、开始/重建/重试索引、查看本次日志与耗时。页面由自己的滚动区承载，工作区较多或展开日志后仍可滚轮滚动查看全部项目与页脚。
- **真实新鲜度，不把旧索引报成“已就绪”**：核心以 `ready`（源码未变且可用的新索引）/ `stale`（索引过期）/ `empty` / `unknown` 等状态报告。面板只有对**新鲜可用**的索引计入「已就绪」和总符号/文件数；过期、不可用与未知分别显示，不混入就绪统计。
- **真实进度**：不伪造百分比。后台索引显示核心给出的真实阶段（排队/扫描/解析/写入等）、已处理数与总数（核心提供时）、已用时、消息与输出日志。离开面板后任务继续；同项目已有任务会复用，不会重复启动。
- **一个核心调度**：插件通过带 Bearer 鉴权的本机回环控制面提交/读取任务；MCP `reindex` 与控制面板共享同一任务表。启动时不为已有非空索引重复全量重建；仅为空的旧库通过核心做首次建索引。旧版无控制面的核心才降级到显式 CLI 重新索引，且认证/应用错误不会触发双进程回退。
- **清晰的降级**：核心不可达、版本不兼容或控制文件尚未出现时，面板显示服务不可用，不把磁盘上的旧库伪装成新鲜；所有计数独立核算。
- **保留 0.4 的完整能力**：工作区右键菜单（JCodeIndex 品牌图标）启用/重建/移除、内嵌设置卡片、DSH 工作区勾选、多项目、自动索引新加入的工作区、中英文界面。移除索引只取消跟踪，不删除源码或 `.jindexer`。

## 环境要求

| 项 | 要求 |
| --- | --- |
| DSH | Desktop 0.3.0-rc.4 及以上（本插件在该版本实测） |
| Java | 内置 2.2.0 jar 需要 Java 21+。`JAVA_HOME` 指向旧版本时，可在设置卡片填写 `javaPath` |
| GraalVM 原生版（可选） | 需要 **2.2.0+** 的原生 `jindexer`，可在高级设置 `nativePath` 手工指定。**本插件发布时上游尚未发布 2.2.0 官方原生包**，因此设置里的在线下载按钮呈禁用说明，插件不会下载或冒充 2.1.1 为 2.2.0；已有 Java 21+ 即完整可用 |
| OS | Windows 实测；其他平台的单元测试覆盖路径/运行时逻辑，但未在真实 DSH Desktop 验证 |

## 安装与更新

- **插件市场**：搜索 **JCodeIndex**（`dsh-jcodeindex`）；收录/升级状态以市场为准。
- **本地目录/源码**：[Lincoln-cn/dsh-jcodeindex](https://github.com/Lincoln-cn/dsh-jcodeindex)。在 DSH 插件管理添加本地目录或安装 GitHub Release 的 tarball。

安装后启用插件。更新/重载 Host 后，如页面仍是旧界面，按一次 DSH 右上角刷新按钮（或 `Ctrl+R`）让浏览器端重新加载插件模块；正在运行的对话不受影响。

## 配置

DSH → 插件 → **JCodeIndex**。「项目与索引设置」卡片支持：

- **索引范围 / 工作区**：卡片列出 DSH 已注册的工作区，勾选后写入本插件的 `projects` 并热应用。新出现或根变化的项目会自动提交后台索引（现在由核心调度）；启动/重载时已有的非空索引不会仅因重载被全量重建。取消勾选/移除只取消跟踪。
- **运行时**：`runtimeMode = auto | java | native`；显示 Java 21+ 探测结果及原生版状态。`nativePath` 仅接受可正常执行且版本 ≥ 2.2.0 的原生程序。
- **工具加载方式**：按需加载（推荐）或全部加载。当前版本下单项目有 31 个工具，多项目有 33 个。
- **高级设置**：`javaPath`、`nativePath`、`jarPath`、启动/调用超时、`env` 等。
- **草稿与校验**：修改暂存草稿，逐项校验，保存才写入；revision 冲突时提示重载，不静默覆盖。

| 字段 | 类型 | 默认 | 说明 |
| --- | --- | --- | --- |
| `projectRoot` | string | `""` | 单项目根目录；索引在其 `.jindexer/` 下 |
| `projects` | `[{name,root}]` | `[]` | 多项目；非空优先于 `projectRoot`；每个项目仍使用自己的 `<root>/.jindexer/` 存索引 |
| `runtimeMode` | `"auto" \| "java" \| "native"` | `"auto"` | 自动先试 Java 21+，否则兼容的原生版；`java`/`native` 只试对应项 |
| `javaPath` | string | `""` | 首选 Java 可执行文件；填写后是严格候选，不合格不回退；留空才依次看 `JCODEINDEX_JAVA`、`JAVA_HOME`、`PATH` |
| `nativePath` | string | `""` | 已有的 JCodeIndex 2.2.0+ GraalVM 原生可执行文件；旧版无控制面会被拒绝 |
| `jarPath` | string | `""` | 覆盖内置核心 jar；留空使用随包 2.2.0。自定义核心必须兼容 2.2.0 控制面 |
| `toolLoading` | `"on-demand" \| "eager"` | `"on-demand"` | 按需经 `mcp__jcodeindex__load_tools` 加载，或启动即全部可见 |
| `startupTimeoutMs` | number | `60000` | MCP 启动超时（1000–300000） |
| `toolCallTimeoutMs` | number | `600000` | 单次 MCP 工具调用超时（1000–3600000） |
| `env` | `Record<string,string>` | `{}` | 给核心进程的额外环境变量，不写入插件文件 |

项目解析顺序：`projects` → `projectRoot` → 环境变量 `JCODEINDEX_PROJECT_ROOT` → 回退文件 `%DSH_HOME%/jcodeindex/config.json`。均无可用配置时插件注册技能但不启动 MCP；可在面板或设置中添加工作区。

## 使用

对助手说「用 JCodeIndex 查 `OrderService` 的调用链」「哪些配置键绑定到 `PaymentProperties`」「改这个 Bean 前哪些调用方受影响」即可。工具前缀为 `mcp__jcodeindex__`；按需模式下先调用 `mcp__jcodeindex__load_tools({tools:[原始名...]})`。完整速查见 [SKILL.md](skills/jcodeindex/SKILL.md)。

### 2.2.0 的调用约定

- `reindex` 是**异步**的：返回 `status:"accepted"` 与 `job.job_id`；随后用 `index_status({job_id})` 轮询，看嵌套 `job.status` 从 `queued → running → succeeded | failed`。不要仅凭顶层 accepted 判断完成，也无需重复调用 `reindex`（同项目已有任务会复用）。
- 查询前看 `index_status.state/detection/indexing`。普通查询结果若带 `index_notice`（过期、旧格式或后台索引中），要先提示结果可能不完整，不能把空结果当“没有引用/没有调用”。
- `legacy` 旧格式索引第一次需要完整重建；`stale` 表示源码较上次索引有变化，可重建更新。
- 新增 `find_conditional_beans`（按 `config_overrides` 评估 `@ConditionalOnProperty`；未给属性一律 `unknown`，Bean/missing/class/profile 条件不猜测）与 `trace_config_key`（从配置定义追到 `@ConfigurationProperties`、字段级 `@Value` 和环境字面量读取）。
- `find_config_bindings` 现在覆盖 `@ConfigurationProperties`、字段级 `@Value`、`Environment` 字面量读取；`get_call_graph` 返回 `match_mode` 与 `coverage.complete=false`，名称级近似会明确提示；`search_code` 支持 `regex`、`include`/`exclude`、`offset`/`limit`、生产/测试分组，并标注是本地扫描结果，不代表运行期行为。

## 真实项目里的使用建议

- **先确认索引新鲜，再下结论**：先看 `index_status` 的 `state`、`detection`、`indexing` 及源码版本信息。结构索引是定位线索，不等于运行期事实：最终要读相关源码，并用文本检索交叉核对；空引用、空调用不证明不存在。
- **`detect_dead_code` 只当候选生成器**：它可能列出非 Java/生成文件、备份副本，以及被 Spring 生命周期、定时/事件/路由入口、Jackson/序列化、`@ConfigurationProperties` setter、反射或 Lombok/record 生成代码使用的成员。零引用不能作为删除依据；需限定真实源码目录并逐个人工核查。该工具和复杂度等重型审计只在专门任务按需加载。
- **`find_conditional_beans` 需要明确假设**：不提供 `config_overrides` 时绝大多数结果只是 `unknown` 且返回很大；只在有具体假设时加载并传入 overrides，最终以真实配置与装配源码核对。
- **`get_call_graph` 注意覆盖范围**：先看 `match_mode` 和 `coverage.complete`；名称级近似、多态、反射与回调都可能漏，不把近似结果称为完整调用链。
- **让检索更安静**：`search_code` 先用返回路径判断是否混入文档/脚本/旧备份，再用 `include`/`exclude` 限定真实源码；Java/Spring 定位通常先 `index_status → find_symbol/get_file_info → find_references → search_code`，按任务每次只加载 4–8 个工具、用小 `limit` 和分页。
- **缩小索引范围**：若仓库含旧文档/重复源码副本，可在项目根自己的 `.jindexer/config.yaml` 用 `include_patterns`/`exclude_patterns` 排除（例如确认不需要的 `**/innerdoc/**`、`**/docs/**`）。这是 JCodeIndex 核心的本地配置，插件不会自动生成或修改；先从面板重建，再比较文件数与引用质量。完整操作指南见随包 [SKILL.md](skills/jcodeindex/SKILL.md)。

## 「代码索引」面板

- 顶栏：刷新状态、添加工作区、打开设置。索引进行中每 1.5 秒自动刷新真实阶段、计数与用时；启动时控制面尚未就绪或请求失败每 2 秒自动重试，旧核心回退每 2.5 秒刷新任务状态；空闲时只在你点击刷新或执行操作后更新。
- 概览：跟踪项目数、已就绪数、索引中、过期、不可用/未知、已就绪符号总数、文件总数与磁盘占用（`index.db` + WAL/SHM）。只有新鲜就绪项目的统计计入总数。
- 项目卡片：名称、根目录、状态、符号/文件/引用/代码块数、索引体积、上次索引；显示核心给出的新鲜度原因、阶段和真实计数。过期/不可用/未知有单独提示，不伪装为绿色就绪。
- 操作：开始/重建索引（异步提交）、重试、移除（二次确认，仅取消跟踪）；核心控制面不可用或无兼容原生时禁用并解释原因。若核心不可达但计划仍可用，界面显示降级说明并允许旧版 CLI 显式索引。
- 添加工作区对话框只列出尚未跟踪的 DSH 工作区；添加后自动提交索引并显示结果。

## 架构与隐私

```
DSH Host
 ├─ lib/index.js       Host：MCP/skills、同源 /api/jcodeindex/rpc、配置热应用
 ├─ lib/core-client.js 读取 <dataDir>/control.json，经回环 HTTP+Bearer 访问核心
 ├─ lib/runtime.js     Java 21+ 探测；2.2.0+ 原生兼容检查（官方资产未发布时禁用下载）
 ├─ client.js          设置卡片 + 左侧「代码索引」整页面板 + 右键菜单
 └─ vendor/java-code-indexer-2.2.0.jar
        └─ MCP stdio + 127.0.0.1 随机端口控制面 + 单一索引任务表
```

- 内置核心是 2.2.0 本地构建的 shaded jar，字节数 **25,472,147**，SHA-256：`7E1296E9233077CDA6E27497A1C68C1818DEFCDD5A8A767CAC53B038349815D9`。它根据本地 JCodeIndex 2.2.0 插件集成约定提供 MCP 与控制面；本插件不声称该 jar 与尚未发布的官方二进制字节相同。
- 核心启动时在其顶层数据目录写 `control.json`（回环端口、随机令牌、pid、版本）。插件每次请求都重读，不缓存凭据，不在错误/日志中输出令牌；只接受 `127.0.0.1` 与协议版本 1。旧 2.1.1 核心没有该文件，因此不会新建并行索引进程，只告警并显示不可用/受限的旧版回退。
- 多项目控制文件位于生成的 workspace 目录下的 `.jindexer/`；各项目自己的数据库仍在 `<root>/.jindexer/`。插件读取 SQLite 只用只读连接，不修改数据库。
- DSH 页面经同源 `/api/jcodeindex/rpc` 访问 Host，Host 经本机回环访问核心。需要联网的只有你显式触发的原生包下载；**2.2.0 官方原生资产尚未发布，当前不会下载**。
- 禁用/卸载插件不会自动删除源码索引、workspace 配置或下载的原生版。不要把密钥写进 `env`。

## 排错

| 现象 | 处理 |
| --- | --- |
| 面板显示「服务不可用」/红色 | 查看提示：核心可能在启动中，稍后点刷新；长期不可用检查 DSH 日志、MCP 是否注册、`javaPath`/`jarPath`。认证失败不会自动回退到 CLI；需刷新页面或重启插件 |
| 卡片是旧样式、没有「代码索引」 | 按 DSH 顶栏刷新按钮重载客户端；Host 更新后浏览器不会凭空更新已加载的 JS |
| 面板显示「已过期 stale」 | 点卡片的「重建索引」；它是异步任务，观察真实阶段与日志，结束后自动刷新统计 |
| 面板显示「不可用/未知」 | 核心新鲜度无法确认，不要当作已就绪；查运行中任务/控制面状态，必要时重建 |
| 原生下载按钮禁用 | 2.2.0 官方 GraalVM 构建未发布。使用 Java 21+，或自行准备可见的 2.2.0+ `jindexer` 填 `nativePath`；2.1.1 原生程序不兼容 |
| 报 Java 版本不足 | 安装 JDK 21+，把 `javaPath` 指向它或修正 `JAVA_HOME` |
| 工具没有出现 | 确认已跟踪工作区且运行时可用；保存或勾选后会自动热应用 MCP |
| `reindex` 返回 accepted 但尚未完成 | 正常：用 `index_status` 的 `job.status` 或面板查看进度；无需重复 reindex |
| 查询结果带 `index_notice` 或为空 | 先确认 `index_status` 新鲜度；旧索引重建后再查。空结果不能证明没有引用 |
| `SQLITE_CORRUPT_VTAB` / 数据库损坏 | 停止/禁用插件后，把该项目 `.jindexer` 下数据库与 WAL/SHM 移到备份目录，再启用并重建 |
| 设置保存后无变化 | 确认保存成功且页面已刷新；账号/权限错误查看核心日志。插件不会手改 profile 文件 |

## 开发与校验

```powershell
npm test          # 纯 Node 单元测试：配置、运行时、回环客户端、Host 控制面、面板逻辑
npm run smoke     # 真实 Java 21 + 随包 jar：索引样例、异步 reindex 轮询与 MCP 查询
npm pack          # prepack 自检 + 生成 tarball
```

`client.js` 是 classic `window.__ModuleLoader__` 模块，只 `require('react')`、只使用 DSH token 变量，无浏览器构建步骤。设置卡片通过 DSH `configForms` 带 revision 提交；独立面板通过 `sidebar.panellist` 与 `main` keyed 插槽注册；右键菜单带 `contextMenu.icon` 品牌图标。

## 许可

插件代码 [MIT](LICENSE)。随包 JCodeIndex jar 来自 [Lincoln-cn/JCodeIndexer](https://github.com/Lincoln-cn/JCodeIndexer)（MIT）。上游与本插件问题请分别在对应仓库反馈。
