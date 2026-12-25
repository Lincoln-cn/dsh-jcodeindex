# dsh-jcodeindex

[![GitHub Release](https://img.shields.io/github/v/release/Lincoln-cn/dsh-jcodeindex)](https://github.com/Lincoln-cn/dsh-jcodeindex/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

[English](README.md) · **简体中文**

**把 Java/Spring 代码理解带进 DeepSeek Harness（DSH）。** 直接问符号、调用方、路由、Bean、配置或测试；`dsh-jcodeindex` 从本地代码索引中为助手提供证据，并提供一个可视化的「代码索引」面板来管理它。

![DSH 中的代码索引面板](docs/screenshots/overview.png)

*真实 DSH 窗口截图：后台重建进行中。文档中的会话与工作区标识已做马赛克脱敏。*

## 能做什么

- **结构化导航代码**：查找定义与引用，追踪调用方和被调用方，查看实现、重写、API 路由、Bean 依赖、条件装配与相关测试。
- **默认轻量、按需深入**：随包核心默认以 `core` 工具档位 eager 加载 **6 个任务型 facade** —— `jcode_impact`、`jcode_routes`、`jcode_beans`、`jcode_config`、`jcode_audit`、`jcode_index` —— 返回紧凑的 brief 信封：`answer`、带位置的 `evidence[]`、`next.cursor`、索引时间戳与 `report` 计数。核心 3.4.1 默认每页 5 条 / 12 KB，`summary_only:true` 先取 `counts` 与 `verify[]`；负面结论前检查 `index.fresh` / `negative_claim_safe`。需要完整字段级工具时把 `toolProfile` 切到 `full`（32/34 个底层工具）。
- **理解 Spring 配置**：从 YAML、properties 或环境文件追踪配置键的绑定和读取点；也可以审计整棵配置树，找出未绑定或从未被读取的配置。
- **带证据的审计**：死代码结果只是**候选**，不是结论。可以让助手筛选未使用的公有 API、只被测试调用的入口、可疑的读写不对称，以及框架/反射用到的成员，并给出代码位置和置信线索。
- **看得见的索引状态**：独立的「代码索引」侧栏面板按项目展示新鲜度、占用、符号/文件数、真实索引阶段、实时日志和 WAL 存储明细。后台重建可以离开页面继续运行。
- **面向真实项目**：每个项目保留自己的索引，支持单项目与多项目路由，可查询 Maven、Gradle 和 Ant/Ivy 依赖。随包核心为 **JCodeIndex 3.4.2**，当前插件版本为 **1.6.0**。
- **默认本地运行**：解析、索引与查询都在本机完成，不调用大模型、不需要账号；只有你主动查询的结果会交给助手。

## 环境要求

| 项 | 要求 |
| --- | --- |
| **DSH** | Desktop `0.3.0-rc.4` 及以上 |
| **Java** | Java 21+（供随包 JCodeIndex 3.4.2 核心使用）。默认 JDK 较旧时，在插件设置中填写 `javaPath`。 |
| **系统** | Windows 已验证；其他 DSH 桌面端尚未端到端验证。 |

原生 GraalVM 可执行文件是可选方案，可在高级设置中通过 `nativePath` 指定；Java 21+ 开箱即用，推荐默认使用。设置卡片或「代码索引」页的运行时选择器提供 **下载原生版**，接入并校验了三个官方 3.2.0 归档（大小与 SHA-256 已核对）：Windows x64、Linux x64 与 macOS Apple Silicon，安装到 `DSH_HOME/jcodeindex/runtimes/v3.2.0/<platform>-<arch>/`。原生下载保持固定在 3.2.0，而随包核心是 3.4.1；也可从 [官方 v3.2.0 Release](https://github.com/Lincoln-cn/JCodeIndexer/releases/tag/v3.2.0) 获取。

## 安装

1. 在 DSH 插件市场搜索 **JCodeIndex** 安装（以市场上架状态为准），也可以把本仓库作为本地插件安装，或使用 [GitHub Releases](https://github.com/Lincoln-cn/dsh-jcodeindex/releases) 中的发布包。
2. 更新后若浏览器仍显示旧界面，按一次 DSH 右上角的刷新按钮即可；正在运行的会话会保留。

## 快速开始

1. 打开 DSH 左侧栏的 **代码索引**。
2. 点 **添加工作区** 选择 DSH 工作区，或直接右键工作区，选择 **使用 JCodeIndex 索引**。
3. 等项目显示 **已就绪**。重建在后台运行时，可以继续使用 DSH。
4. 用自然语言向助手提问，例如：

> 追踪 `OrderService.createOrder` 的调用方，并指出改变方法签名会影响哪些地方。

> 找出订单模块的 HTTP 路由，并沿着 Controller → Service → Repository 梳理主链路。

> 审计未使用的公有方法和「读取侧活跃、写入侧失联」的半接线组件。区分生产与测试引用，核查框架/反射用法，每条结论给出 file:line 证据。

> 哪些配置键写了但从未绑定，或者已经绑定却从未被读取？

![工作区右键菜单](docs/screenshots/workspace-menu.png)

*右键工作区即可交给 JCodeIndex 建立索引。此图背景中的对话内容已做重度模糊脱敏。*

随包 `jcodeindex` 技能是一份不到 4000 字符的简短指南，只讲如何选 6 个 facade；完整的底层工具手册与审计方法论见 [`docs/SKILL-REFERENCE.md`](docs/SKILL-REFERENCE.md)。

### 工具档位：core（默认）与 full

| `toolProfile` | 未填 `toolLoading` 时的加载方式 | 暴露的工具 |
| --- | --- | --- |
| `core`（默认） | `eager`：直接可调，无需 `load_tools` | 6 个 facade：`jcode_impact`（references / implementations / overrides / tests）、`jcode_routes`、`jcode_beans`（dependencies / dependents / conditional / by_annotation）、`jcode_config`（trace / bindings / audit）、`jcode_audit`（dead_code / half_wired / all）、`jcode_index`（status / reindex） |
| `full` | `on-demand`：用 `mcp__jcodeindex__load_tools` 预加载，或显式设 `toolLoading: "eager"` | 全部底层工具：单项目 32 个，多项目路由 34 个 |

core 档 facade 返回 brief 信封：`answer`（可读结论）、`evidence[]`（最多 5 条 `file:line` 证据）、`verify[]`（最多 2 条 `git grep`/`read` 复核命令）、`next.cursor`（还有下一页时）、`index`（state / commit / head / refreshing / fresh / negative_claim_safe）、`truncated` 与 `report`（完整计数与分页）。`summary_only:true` 返回 `counts` + `verify` + `answer`，不含 evidence、列表或 report；`jcode_index` 透传。翻页时把 `next.cursor` 原样传回同一 facade 且查询参数保持不变，不要解析、构造或跨工具复用游标。加 `verbose: true`（或 `detail: "full"`）可同时拿到底层完整平铺结果。DSH 会把 facade 结果显示成卡片，展示 answer、证据、`verify` 命令、索引新鲜度与负面结论告警、截断提示与下一页游标提示。非法参数返回 JSON-RPC 顶层 `error`，可读的 `error.message` 会指出出错的参数。

### 自动刷新、主动提示与一键审计（1.0.0）

核心 3.1.0 默认开启 `auto_refresh`：过期或空白索引会在后台刷新，响应携带 `index.refreshing` 与可选的 `index_notice`，表示“结果可能基于旧索引”而非失败。对 Java/Spring 工作区，插件默认后台预热索引（`autoIndex`）、仅在 core 档注入短路由规则（`promptGuidance`），并可对命中的原生 `grep`/`read` 结果追加一行 `[JCodeIndex]` 提示（`proactiveHints`，基础间隔 `hintCooldownTurns` 默认 3，不改写原结果）。1.6.0 起提示只在受跟踪项目的高置信结构信号上出现，规则见下文。

**代码索引**面板还提供一键审计：死代码审计（dead-code）、半接线组件（half-wired）、配置审计（config）或全部（all）。它在后台运行内置 CLI，展示实时进度，并在 `.jindexer/reports`（可用 `reportsDir` 修改，报告目录会写入项目的 `.gitignore`）下列出可打开的 MD/JSON 报告。报告中的发现只是待核实线索，不是自动结论。

### 刷新策略归核心（1.4.0）

核心 3.4.0 起，过期项目的自愈只调用核心控制面 `POST /v1/refresh`（可带 `{project}`），由核心按 `auto_refresh` 决定增量/全量、single-flight、冷却或需人工处理；插件不再自行安排 60s/2 次重试节奏、不强制全量 `/v1/reindex`，也不再传 `--no-auto-index-on-start`。显式「重建索引」仍请求强制全量重建。

随包核心 3.4.1 修复了 #11（并发 SQLite 事务/忙锁、后台任务忙锁重试与相位提示）与 #12（写入或活动任务期间不再误报 `fresh`，`state`/`indexing`/`refreshing` 与 `job.status` 保持一致）；插件侧无需改动代码，仍以 `job.status` 终态判断完成，`stale` 且 `refreshing:true` 属正常刷新窗口，不应据此判失败或触发重建。

### 本地采用度量与对比实验（1.1.0）

设置卡片新增 **本地采用度量** 面板与 **导出 JSON**（`metricsEnabled`，默认开，可关闭）。计数只存本机 `DSH_HOME/jcodeindex/metrics.json`（有界、离线：最多 200 个会话，待匹配窗口有上限）。按会话统计 JCodeIndex 工具调用与名称（core facade 与 full 工具都计入）、eager/on-demand 模式、提示后 3 轮内匹配 facade 调用转化、jcode 证据 3 轮内同文件原生 `read` 采纳、受跟踪 Java 目标上的原生 `grep`/`read` 对比，以及审计报告生成/打开与审计完成/失败。仅保存哈希会话键、工具名、计数与时间，不存源码、提示词、路径、查询或参数；关闭后停止采集和写入。「代码索引」页顶部的统计卡片同样显示本机累计的 **工具调用次数** 与 **召回文本字节**（按工具返回文本的原始字节估算，非 tokenizer 计数），读数来自同一份度量快照；关闭度量后仍显示关闭前的历史累计并注明。

### AI 采用度看板（1.5.0）

**代码索引**页现在分为两个标签：**项目与索引**（默认，原统计卡片、筛选与项目列表保持不变）与 **AI 使用统计**。看板不新增任何采集，全部由已有本地度量派生：顶部四张结论 KPI（工具调用次数、召回文本字节、摘要先行 `summary_only` 占比、结果采用率），并给出每会话均调用数、每次调用均字节与证据文件采纳数；下方三张证据卡——**JCodeIndex 调用 vs 原生检索**份额（含原生 `grep`/`read` 次数与 JCodeIndex 调用后的原生跟随次数）、**工具调用分布** Top 列表（次数、均字节、总字节与份额条）、**提示与路由**（提示转化率、eager/on-demand 加载模式分布、审计报告生成/打开计数）。窗口与更新时间显示在页脚，并可一键导出完整 JSON。

统计口径：份额分母是已观测的 JCodeIndex 调用 + 受跟踪 Java 工作区内的原生 `grep`/`read`；原生调用只在该范围内计数，其他会话不在分母里。证据采用率 = 3 轮内同文件原生 `read` 的 facade 证据数 / 带证据的成功 facade 结果数（adopted/eligible）。旧版度量快照缺少的派生字段显示 `—` 或按原始计数兜底，不伪造 0；`metricsEnabled:false` 时仍可查看关闭前的历史累计并明确标注。指标定义、公式、布局取舍与后续方向见 [docs/statistics-dashboard-design.md](docs/statistics-dashboard-design.md)。

`node scripts/benchmark/run.mjs` 在 10 个固定任务上离线比较 `core+eager` 与 `full+on-demand`：实测 MCP schema 体积、记录标注为人工计划的调用数，并通过真实度量/提示管线回放固定事件。真实模型成功率与真实用户采纳率**未测**；数字、局限与默认值依据见 [docs/benchmark-report.md](docs/benchmark-report.md)（维持 `core+eager`、提示冷却 3 轮与 ≤4000 字符技能）。

### 按工作区路由、改动前预检与低噪提示（1.6.0）

随包 **JCodeIndex 3.4.2** 在多项目模式下对业务工具强制要求 `project`：缺失、`null`、空串或空白会返回含 `PROJECT_REQUIRED` 的错误与可用项目列表，不再静默查询第一个项目；单项目模式仍可省略。core 档首次查询触发 1–8 个文件的小增量刷新时最多等待 3 秒，完成则直接返回 `fresh`；否则不阻塞，返回 `index.refreshing:true`/`index_notice` 与 `job_id`，后续以 `job.status` 为准。`jcode_impact` 新增 `mode:"precheck"`：改动前一次取得直接引用、实现类、相关测试及 `risks[]`、`verify[]`、`next_steps[]`；它是静态线索，不保证运行期影响，空结果或索引不新鲜必须标注边界。`index.fresh:false` 时仍不能把空结果当作“无引用/无调用”。

**路由规则前移到动手之前**：计划、修改签名或字段、评审与跨文件代码问答先用 `jcode_index`/`jcode_impact`（改动前可用 `precheck`），单点读、单文件文本或字面量仍用原生 `grep`/`read`。原生提示不再对所有 Java `grep`/`read` 触发：只对受跟踪项目的高置信结构信号（如 Spring 路由注解、配置绑定、Bean 注入、接口实现，`grep` 至少命中两处生产符号）给出一条建议，并带 `project` 与下钻用的 `summary_only:true`；提示中的项目与当前工作区不一致时不要调用。

**自适应冷却**：基础间隔由 `hintCooldownTurns`（默认 3）决定；新增 `hintAdaptiveCooldown`（默认 `true`）、`hintCooldownStep`（0–10，默认 1）与 `hintMaxCooldownTurns`（默认 0 表示基础值×4，非 0 为 1–200）。连续提示未被采纳时冷却逐步增加至上限，后续被采纳或显式调用 facade 后回到基础值。关掉自适应可设 `hintAdaptiveCooldown:false` 或 `hintCooldownStep:0`。

**度量 v1 向后兼容扩展**：会话与 `totals` 新增 `hintsByType`（`trigger:facade:reason → {shown, converted}`）以及 `byTrigger`/`byFacade`/`byReason`；`facadeCalls`/`facadeErrors`/`facadeNoEvidenceCalls` 分别统计 facade 调用、错误与无证据可采纳的结果，**不按 facade 拆调用数**。只记录计数、工具名、时间与哈希会话键；不存 `project`、工作区路径、源码、查询或参数，仍离线、有界（最多 200 会话）且可关闭。旧快照可读，新字段缺失时补零；看板同步展示提示分布，但历史小样本与真实模型效果仍不作保证。

### 省 token 路由与证据安全（1.3.0）

核心 3.4.2 的 brief 默认 5 条 / 12 KB。结构性问题先用 facade：默认 brief 或 `summary_only:true` 取 `counts`/`answer`，再按需用 `limit`/`max_result_bytes`/`detail:"full"` 下钻；facade 已返回的证据不要再用 `grep`/`read` 重复读取，`verify[]` 只在索引不新鲜、`total==0` 或证据不足时运行。字面量或单文件搜索仍用原生 `grep`/`read`。结果带有 `index.fresh` 与 `index.negative_claim_safe`：任一不安全或正在刷新时，零结果与“未使用”结论不可靠。本地度量新增 `jcodeBytes`、`jcodeBytesByTool`、`summaryOnlyCalls` 与 `nativeFollowup`（jcode 调用后 3 次工具调用内的原生 `grep`/`read`）。

## 配置

打开 **DSH → 插件 → JCodeIndex**，设置卡片包含项目、运行时、工具加载和高级选项。

![JCodeIndex 设置卡片](docs/screenshots/settings.png)

*设置卡片中的多项目和按需加载选项；截图里的项目名称与路径已做马赛克处理。*

| 字段 | 用途 |
| --- | --- |
| `projectRoot` | 单项目根目录；索引保存在该目录的 `.jindexer/` 中。 |
| `projects` | 多项目模式的 `{ name, root }` 列表；非空时优先于 `projectRoot`。 |
| `runtimeMode` | `auto`（默认）、`java` 或 `native`。自动模式优先 Java 21+，不可用时尝试兼容的原生运行时。 |
| `javaPath` / `nativePath` | 指定首选 Java 可执行文件或已有的原生可执行文件，按需填写。 |
| `toolProfile` | `core`（默认）：6 个任务 facade；`full`：全部底层工具。自定义 jar 须兼容 `3.4.x` 契约。 |
| `toolLoading` | `on-demand` 或 `eager`。留空时跟随档位默认值（`core` → `eager`，`full` → `on-demand`）；显式填写会覆盖档位默认。 |
| `jarPath` | 可选：覆盖随包的 JCodeIndex 核心，一般留空即可。 |
| `metricsEnabled` | 默认 `true`：仅本机、有界的采用度量，设置页有统计面板与 JSON 导出；`false` 停止采集和写入，从不记录源码内容。 |
| `autoIndex` / `promptGuidance` / `proactiveHints` | 默认 `true`：Java 工作区后台预热、按工作区先手路由规则、高置信原生工具提示。冷却：`hintCooldownTurns` 默认 3，`hintAdaptiveCooldown` 默认 `true`，`hintCooldownStep` 默认 1，`hintMaxCooldownTurns` 默认 0（基础值×4）。 |
| `reportsDir` | 相对项目根目录的报告目录，默认 `.jindexer/reports`。 |

插件按 `toolProfile` 向核心传递 `JINDEX_TOOL_PROFILE=core|full`。高级设置可调整启动与工具调用超时、运行时路径以及额外环境变量。在卡片中勾选工作区会自动维护 `projects` 与 DSH 工作区的同步。从插件中移除工作区只会停止跟踪，不会删除源码或它的 `.jindexer/` 索引。

## 准确性与隐私

- **索引留在本机**：每个项目只写入自己的 `.jindexer/` 目录，索引后端不上传源码。
- **「就绪」才可信**：只有索引新鲜且必需的 AST 用法证据完整时，面板才把项目计入已就绪。过期索引、证据不完整或配置错误都会明确标出；大规模重构或切换分支后，必要时完整重建。
- **不伪造进度**：后台任务展示核心给出的真实阶段、已处理/总数、耗时与日志。离开面板不会中断任务；同一项目已有任务时会复用。
- **空间占用可核对**：面板展示主库、WAL 和共享内存占用。「合并 WAL」会执行 checkpoint 并截断可释放的日志帧，返回实际回收回执；它不会删除文件，也不承诺缩小主库。
- **结果只是线索**：`jcode_audit`（底层 `detect_dead_code`）返回的死代码候选仍需人工核对反射、生成代码、配置接线和框架回调；`uncertain[]` 不是死代码候选。随包完整参考已写明这些检查及每个工具的能力边界。

## 常见问题

- **还没有项目**：在面板中添加工作区，或从右键菜单启用。此时技能仍然可用；没有配置项目前 MCP 服务保持停止。
- **项目显示已过期**：自愈由核心刷新策略决定；点击该项目卡片上的「重建索引」可强制完整重建。
- **找不到 Java**：安装 Java 21+，或在插件设置中填写 `javaPath`，然后刷新面板。
- **看不到 facade 或底层工具**：检查设置里的 `toolProfile` 与 `toolLoading`。core 档只暴露 6 个 `jcode_*` facade，直接调底层工具会得到 `tool_not_available_in_core_profile`；要直接调底层工具请切到 `full`（再用 `mcp__jcodeindex__load_tools` 加载，或强制 `toolLoading: "eager"`）。full 档不提供 facade（调用得到 `tool_not_available_in_full_profile`）；core 档内想要完整平铺字段请用 `verbose: true`。
- **升级后界面看起来是旧版**：按一次 DSH 右上角的刷新按钮。

## 开发与链接

```bash
npm test                       # 单元测试与契约测试
node scripts/check-package.mjs # 发布包、内置资产、文档与自检门禁
npm run smoke                  # 真实 MCP 冒烟；需要 Java 21+ 和随包 JAR
```

完整行为变更与验证记录见 [CHANGELOG.md](CHANGELOG.md)，精简 facade 技能见 [skills/jcodeindex/SKILL.md](skills/jcodeindex/SKILL.md)，底层工具完整手册与审计流程见 [docs/SKILL-REFERENCE.md](docs/SKILL-REFERENCE.md)，许可信息见 [LICENSE](LICENSE)。
