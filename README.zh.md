# dsh-jcodeindex

[![GitHub Release](https://img.shields.io/github/v/release/Lincoln-cn/dsh-jcodeindex)](https://github.com/Lincoln-cn/dsh-jcodeindex/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

[English](README.md) · **简体中文**

**把 Java/Spring 代码理解带进 DeepSeek Harness（DSH）。** 用本地索引查询符号、调用方、路由、Bean、配置与测试，并透过可视化的「代码索引」面板管理它。

![DSH 中的代码索引面板](docs/screenshots/overview.png)

*真实 DSH 窗口截图：后台重建进行中。文档中的会话与工作区标识已做马赛克脱敏。*

## 能做什么

- **结构化导航与带证据的审计**：定义、引用、路由、Bean 依赖、条件装配、配置读取、相关测试，以及死代码候选、半接线组件与读写不对称；不只做文本搜索。
- **可用、能用、好用，才值得默认调用**：随包 **JCodeIndex 3.6.0** 与插件 **1.8.0** 让 `project` 接受配置别名、工作区根路径或唯一相对后缀；`jcode_impact(mode:"changes", summary_only:true)` 直接从当前 git 改动开始。默认注入的短路由规则带当前工作区真实项目名，不必让模型自己猜别名或参数。
- **默认轻量、按需深入**：`core` 档 eager 加载 6 个任务型 facade（`jcode_impact`、`jcode_routes`、`jcode_beans`、`jcode_config`、`jcode_audit`、`jcode_index`），返回 `answer`、`evidence[]`、`next.cursor` 等紧凑 brief；`summary_only:true` 只给 `counts` 与 `verify[]`；需要底层工具时把 `toolProfile` 切到 `full`（32/34 个）。
- **看得见、也能改进采用率**：「代码索引」面板展示新鲜度和本地采用度量；1.8.0 增加提示类型/触发原因/facade 分面与自适应冷却，让无效提示能被发现并降低频率，而不只是统计调用次数。
- **默认本地运行**：解析、索引、查询和度量都在本机完成。度量可关闭，且从不记录源码、路径、查询或参数。

为什么需要以及还有哪些未证明：见 [AI 采用深度分析](docs/ai-adoption-analysis.md)。

## 环境要求

| 项 | 要求 |
| --- | --- |
| **DSH** | Desktop `0.3.0-rc.4` 及以上 |
| **Java** | Java 21+（供随包 JCodeIndex 3.6.0 核心使用）。默认 JDK 较旧时在插件设置填写 `javaPath`。 |
| **系统** | Windows 已验证；其他 DSH 桌面端尚未端到端验证。 |

原生 GraalVM 可执行文件可选，通过 `nativePath` 指定。**下载原生版**安装经 SHA-256 校验的官方 3.2.0 构建；托管原生下载保持 3.2.0，随包核心是 3.6.0。

## 安装

1. 在 DSH 插件市场搜索 **JCodeIndex** 安装（以实际上架状态为准），或使用 [GitHub Releases](https://github.com/Lincoln-cn/dsh-jcodeindex/releases) 中的发布包。
2. 更新后若界面是旧版，按一次 DSH 右上角的刷新按钮；运行中的会话会保留。

## 快速开始

1. 打开 DSH 左侧栏的 **代码索引**。
2. 点 **添加工作区** 选择 DSH 工作区，或右键工作区选择 **使用 JCodeIndex 索引**。
3. 等项目显示 **已就绪**。后台重建可以离开页面继续运行。
4. 直接用代码任务提问，例如：

> 追踪 `OrderService.createOrder` 的调用方，并指出改变方法签名会影响哪些地方。

> 我刚改了这些文件，列出变更符号并评估这次未提交改动可能影响什么。

> 审计未使用的公有方法和半接线组件，区分生产/测试引用并核查框架用法，每条结论给出 file:line 证据。哪些配置键写了但从未绑定，或绑定了却从未被读取？

![工作区右键菜单](docs/screenshots/workspace-menu.png)

*右键工作区即可交给 JCodeIndex 建索引；背景中的对话内容已脱敏。*

随包 `jcodeindex` 技能是不到 4000 字符的选型指南；完整工具手册与审计方法见 [`docs/SKILL-REFERENCE.md`](docs/SKILL-REFERENCE.md)。

### 工具档位：core（默认）与 full

| `toolProfile` | 未填 `toolLoading` 时 | 暴露的工具 |
| --- | --- | --- |
| `core`（默认） | `eager`，直接可调，无需 `load_tools` | 6 个 facade：`jcode_impact`、`jcode_routes`、`jcode_beans`、`jcode_config`、`jcode_audit`、`jcode_index` |
| `full` | `on-demand`，用 `mcp__jcodeindex__load_tools` 预加载；或显式 `toolLoading:"eager"` | 全部底层工具：单项目 32 个，多项目路由 34 个 |

core brief 返回 `answer`、`evidence[]`（最多 5 条 file:line）、`verify[]`、`next.cursor`、`index`、`truncated` 与 `report` 计数。`summary_only:true` 返回 `counts`、`verify` 与 `answer` 而不带证据列表；`jcode_index` 透传。把 `next.cursor` 原样回传同一 facade 且查询参数保持不变；`verbose:true` 或 `detail:"full"` 获取完整平铺字段。

### 从当前工作区与改动直接开工（1.7.0–1.8.0）

**JCodeIndex 3.6.0** 的 `project` 先匹配配置别名，再匹配规范化/真实项目根路径，最后接受唯一后缀/目录名或唯一的相对路径（如 `service`、`gamma/alpha`）。同名或歧义一律拒绝并列出候选，不猜第一个项目；多项目省略 `project` 仍返回 `PROJECT_REQUIRED`，单项目可以省略。

`jcode_impact` 提供两个工作区入口：

- `mode:"changes"`（`base`/`since` 默认 `HEAD`）：读取已跟踪文件的未提交改动及未跟踪且未忽略的文件；默认聚焦最多 6 个变更符号（`limit` 上限 20），最多扫描 50 个变更源码文件，并复用 precheck 摘要。纯资源改动、空结果、索引过期、未索引源码或截断都会明示为风险/下一步。
- `mode:"precheck", name:"…"`：改动前一次汇总直接引用、实现类、相关测试、`risks[]`、`verify[]` 与 `next_steps[]`。

两者都是静态线索，不是运行期证明；`summary_only:true` 保持紧凑，`index.fresh`/`index.negative_claim_safe` 限定负面结论边界。首次查询遇到 1–8 个文件的小增量过期索引最多等待 3 秒；超时返回非阻塞 `index.refreshing`/`index_notice` 与 `job_id`。自愈只调用核心 `/v1/refresh`；显式「重建索引」仍强制全量。

### 先证据、后结论：配置、审计与路由（1.8.0）

- `jcode_config(mode:"trace")` 将命中的绑定保留在 brief `evidence[]`，逐条标注 `match_type`（`exact`/`parent_prefix`/`child_binding`）、可归属字段时的完整 `field_path`；`value_reads:0` 会说明未证实直接读取点，不能据此断言字段是死代码。
- `jcode_audit` 候选新增稳定 `reason_code`、可读 `reason_label`、`review_bucket` 与优先级，摘要增加原因分布；可按 `min_confidence`、`reason` 过滤。候选、`uncertain[]` 与框架/反射用途仍只是线索，需核验后处理。
- `jcode_routes` 证据包含 `http_method`、`full_path`、`java_method`、`handler`。零结果在答案中直接说明 `negative_claim_safe` 及依据；`summary_only` 的 `counts` 区分匹配总数与本次返回，游标可跨 `verbose` 投影切换。

### 工作区路由、低噪提示与自适应冷却

对 Java/Spring 任务，插件注入不超过 250 token 的路由规则：结构性问题先用 facade；当前改动用 `changes`；计划/评审用 `precheck`；单点查找保留原生 `grep`/`read`。规则直接带当前工作区的 `project` 别名，避免模型自行翻译工作区名。

原生提示只在受跟踪 Java 项目出现高置信结构信号时触发（Spring 路由、配置绑定、Bean 注入、接口实现、跨文件符号；grep 至少两处生产命中）。提示自带 `project` 与 `summary_only:true` 的下一步。基础冷却 `hintCooldownTurns` 默认 3；`hintAdaptiveCooldown` 默认 `true`，每个未转化窗口增加 `hintCooldownStep`（0–10，默认 1），上限 `hintMaxCooldownTurns`（默认 0 表示基础值×4，或 1–200）。被采纳或显式使用 facade 后复位；提示不改写原始工具结果。

### 本地采用度量

度量只在本机（`metricsEnabled` 默认开）：`DSH_HOME/jcodeindex/metrics.json` 最多 200 个哈希会话键，只存计数、工具名、分类和时间；**不存源码**、项目、路径、查询或参数。跟踪调用（core facade 与 full）与字节 `jcodeBytes`（返回文本字节，不是精确 tokenizer 计数）、`summary_only`、原生 `grep`/`read`、`nativeFollowup`（调用后 3 轮内的原生跟随）、3 轮内证据到同文件 `read` 的采纳、审计报告等。1.7.0 起提供 `hintsByType`（`trigger:facade:reason`）、`byTrigger`/`byFacade`/`byReason`、`facadeCalls`/`facadeErrors`/`facadeNoEvidenceCalls`，1.8.0 沿用；仍不存项目名。**代码索引**面板分「项目与索引」「AI 使用统计」，未知值显示 `—`，可离线导出 JSON；`metricsEnabled:false` 停止采集和写入。

### 省 token 路由与证据安全

brief 默认 5 条 / 12 KB。先用 facade（brief 或 `summary_only:true`），再用 `limit`/`max_result_bytes`/`detail:"full"` 下钻；不要用 `grep`/`read` 重读已有证据，`verify[]` 只在索引不新鲜、`total==0` 或证据不足时运行。字面量或单文件文本仍用原生工具。`index.fresh` 或 `index.negative_claim_safe` 为 false 时，零结果与「未使用」不可靠。面板支持一键 `dead-code`、`half-wired`、`config`、`all` 审计，MD/JSON 报告写入 `.jindexer/reports`（可用 `reportsDir` 改，自动加入 `.gitignore`）。

`node scripts/benchmark/run.mjs` 在 10 个固定任务上离线比较 `core+eager` 与 `full+on-demand`：实测 MCP schema 大小、记录人工计划调用数、用真实度量/提示代码回放固定事件。真实模型成功率与真实用户采纳率**未测**；数字、局限与默认值依据见 [基准报告](docs/benchmark-report.md)。

## 配置

打开 **DSH → 插件 → JCodeIndex**，设置卡片包含项目、运行时、工具加载和高级选项。

![JCodeIndex 设置卡片](docs/screenshots/settings.png)

*设置卡片中的多项目和按需加载选项；截图里的项目名与路径已脱敏。*

| 字段 | 用途 |
| --- | --- |
| `projectRoot` | 单项目根目录；索引保存在其 `.jindexer/`。 |
| `projects` | 多项目模式 `{ name, root }` 列表；非空时优先于 `projectRoot`。 |
| `runtimeMode` | `auto`（默认）、`java` 或 `native`；自动优先 Java 21+，再兼容原生。 |
| `javaPath` / `nativePath` | 可选：首选 Java 或已有的原生可执行文件。 |
| `toolProfile` | `core`（默认）6 个 facade；`full` 全部底层工具。自定义 jar 应兼容 `3.6.x` 契约。 |
| `toolLoading` | `on-demand` 或 `eager`；留空跟随档位默认（core→eager，full→on-demand）。 |
| `jarPath` | 可选覆盖随包核心，一般留空。 |
| `metricsEnabled` | 默认 `true`：仅本机、有界计数；`false` 停止采集与写入。 |
| `auto_refresh` | 核心侧自动刷新（默认 `true`）：`/v1/refresh` 决定增量/全量、single-flight 与冷却；延后时由 `index_notice` 告知。 |
| `autoIndex` / `promptGuidance` / `proactiveHints` | 默认 `true`：预热、工作区优先路由、高置信提示。冷却：`hintCooldownTurns` 3、`hintAdaptiveCooldown` true、`hintCooldownStep` 1、`hintMaxCooldownTurns` 0（基础值×4）。 |
| `reportsDir` | 相对项目根的报告目录，默认 `.jindexer/reports`。 |

插件按 `toolProfile` 传 `JINDEX_TOOL_PROFILE=core|full`；高级设置可调超时、路径与环境变量。勾选工作区会同步 `projects`；移除只停止跟踪，不删除源码或 `.jindexer/`。

## 准确性与隐私

- **索引留在本机**：每个项目只写入自己的 `.jindexer/`；索引后端不上传源码。
- **就绪才可信**：只有新鲜且 AST 用法证据完整才算 Ready；过期/不完整/错误都会明示，大重构或切换分支后按需重建。
- **不伪造进度**：后台任务显示真实阶段、已处理/总数、耗时和日志；离开面板不取消任务，已有任务会复用。
- **空间可核对**：「合并 WAL」checkpoint 并截断可释放帧，返回实际回执；不删除文件，不承诺缩小主库。
- **结果是线索**：`jcode_audit`（底层 `detect_dead_code`）候选需核对反射、生成代码、接线与回调；`uncertain[]` 不是死代码候选。`changes`/`precheck` 也不保证运行期影响。

## 常见问题

- **还没有项目**：从面板或右键菜单添加工作区；未配置项目前 MCP 服务保持停止。
- **项目过期**：自愈由核心刷新策略决定；点击「重建索引」可强制全量。
- **找不到 Java**：安装 Java 21+ 或设置 `javaPath` 后刷新面板。
- **看不到 facade 或底层工具**：检查 `toolProfile` 与 `toolLoading`；core 只暴露 6 个 facade，直接调底层工具得到 `tool_not_available_in_core_profile`，full 不提供 facade，core 内用 `verbose:true` 获取完整字段。
- **AI 很少调用 JCodeIndex**：检查工作区路由规则与「AI 使用统计」分面。未转化提示会自动延长冷却；工作区感知路由才是主路径。真实采用率以本机度量为准，不凭感觉假设。

## 开发与链接

```bash
npm test                       # 单元测试与契约测试
node scripts/check-package.mjs # 发布包、内置资产、文档与自检门禁
npm run smoke                  # 真实 MCP 冒烟；需要 Java 21+ 和随包 JAR
```

变更与验证记录见 [CHANGELOG.md](CHANGELOG.md)，精简技能见 [skills/jcodeindex/SKILL.md](skills/jcodeindex/SKILL.md)，完整手册见 [docs/SKILL-REFERENCE.md](docs/SKILL-REFERENCE.md)，必要性与采用分析见 [docs/ai-adoption-analysis.md](docs/ai-adoption-analysis.md)，许可见 [LICENSE](LICENSE)。
