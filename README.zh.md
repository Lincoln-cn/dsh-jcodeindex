# dsh-jcodeindex

[![GitHub Release](https://img.shields.io/github/v/release/Lincoln-cn/dsh-jcodeindex)](https://github.com/Lincoln-cn/dsh-jcodeindex/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

[English](README.md) · **简体中文**

**把 Java/Spring 代码理解带进 DeepSeek Harness（DSH）。** 插件随包提供 JCodeIndex 3.9.1 核心与一个本地 MCP 服务：用结构化的任务型查询看懂符号、路由、Bean、配置与改动影响，并在「代码索引」面板管理索引、查看本地采用度量。

![DSH 中的代码索引面板](docs/screenshots/overview.png)

*真实 DSH 窗口截图：后台重建进行中。文档中的会话与工作区标识已做马赛克脱敏。*

## 为什么用它

- **结构化问题不该只靠 grep**：引用、实现、路由→handler、Bean 依赖、配置→绑定字段→读取点、相关测试与改动影响都有结构化证据；每条结论给 `file:line` 与 `verify`，并说清 `negative_claim_safe` 等边界。
- **从当前改动开工**：`jcode_impact(mode:"changes", summary_only:true)` 读取当前 git 改动；改动前评审用 `precheck`。
- **默认本地运行**：索引、查询与度量都在本机；度量可关闭，不存源码、项目名、路径、查询或参数。

## 环境要求

| 项 | 要求 |
| --- | --- |
| **DSH** | Desktop `0.3.0-rc.4` 及以上（`engines.dsh`） |
| **Java** | Java 21+（内置 JCodeIndex 3.9.1 核心需要）。默认 JDK 较旧时在插件设置填写 `javaPath`。 |
| **系统** | Windows 已验证；其他 DSH 桌面端尚未端到端验证。 |

原生 GraalVM 可执行文件可选，通过 `nativePath` 指定。托管原生下载独立锁定已校验的官方 3.2.0；随包的 Java 核心为 3.9.1。

## 安装

1. 在 DSH 插件市场搜索 **JCodeIndex** 安装（以实际上架状态为准），或使用 [GitHub Releases](https://github.com/Lincoln-cn/dsh-jcodeindex/releases) 中的发布包。
2. 更新后若界面仍是旧版，按一次 DSH 右上角的刷新按钮；运行中的会话会保留。

当前包版本为 **1.14.0**（随包 `java-code-indexer-3.9.1`）。完整变更与验证记录见 [CHANGELOG.md](CHANGELOG.md)。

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

随包的 [skills/jcodeindex/SKILL.md](skills/jcodeindex/SKILL.md) 是不到 4000 字符的选型指南；完整工具手册与审计方法见 [docs/SKILL-REFERENCE.md](docs/SKILL-REFERENCE.md)。

### 工具档位：core（默认）与 full

| `toolProfile` | 未填 `toolLoading` 时 | 暴露的工具 |
| --- | --- | --- |
| `core`（默认） | `eager`，直接可调，无需 `load_tools` | 6 个任务型 facade：`jcode_impact`、`jcode_routes`、`jcode_beans`、`jcode_config`、`jcode_audit`、`jcode_index` |
| `full` | `on-demand`，用 `mcp__jcodeindex__load_tools` 预加载；或显式 `toolLoading:"eager"` | 全部底层工具：单项目 33 个，多项目 35 个 |

`core` brief 默认返回 `answer`、`evidence[]`（最多 5 条 `file:line`）、`verify[]`、`next.cursor`、`index`、`truncated` 与 `report` 计数，默认 5 条 / 12 KB。`summary_only:true` 只返回 `answer`、`counts`、`verify` 与 `next`/`index`，不带证据列表；`jcode_index` 透传给索引状态结果。把 `next.cursor` 原样回传同一 facade 并保持查询条件不变；`verbose:true` 或 `detail:"full"` 获取完整平铺字段。

## 当前版本能力（JCodeIndex 3.9.1 + 插件 1.14.0）

### 先证据、后结论：配置、审计与路由

- `jcode_config(mode:"trace")` 在 brief `evidence[]` 中保留命中的绑定，逐条标注 `match_type`（`exact` / `parent_prefix` / `child_binding`）、可归属字段时的完整 `field_path` 与可读说明。`value_reads:0` 只表示未发现静态可解析的 `@Value` 读取点，不能据此断言字段未用。
- **3.9.0 配置到行为链路**：`jcode_config(mode:"chain", config_key:"…")`（full 档：`trace_config_chain`）一次返回 `config_entries`、`bindings`、`chains`、`conditional_usages` 与 `gaps`；每个绑定给出 `value_reads`、`getter_refs`、`field_reads`、`environment_reads`。`parent_prefix` 不代表叶子键存在，零静态读取不代表未使用，反射/SpEL 标 unknown；只描述静态接线，不承诺运行期生效。
- **3.9.1 / 插件 1.14.0**：brief 的每条 `evidence[]` 自带可复核的 `verify` 命令（`read <file>:<line>` 或 `git grep -n -F '…'`）；顶层 `verify[]` 继续给最先可执行的命令。
- `jcode_audit` 候选新增稳定 `reason_code`、可读 `reason_label`、`review_priority`、`review_bucket`（`likely_safe_to_delete` / `needs_review` / `probably_still_used`）与 `confidence_reason`；摘要附原因分布；可按 `min_confidence`（`medium` / `high`）与 `reason` 过滤。候选、`uncertain[]` 与框架/反射用途都只是线索，需核验后处理。
- `jcode_routes` 证据包含 `http_method`、`full_path`、`java_method`、`handler`、`controller`、`signature`、`parameters` 与 `return_type`；同一 controller 的多个路由可按 handler 方法区分。零结果在答案中直接说明 `negative_claim_safe` 及依据：只有索引 `fresh` 且 AST 用法证据完整才可作为静态否定证据。
- **省略要自描述**：brief `evidence[]` 上限 5 条；条目多于实际列出时返回 `evidence_truncated:true`、`evidence_total`、`evidence_omitted` 与 `evidence_note`；`verbose:true` / `detail:"full"` 给出完整列表。`truncated` 只表示分页/结果字节截断，不表示展示省略。
- **游标只跟随真实匹配**：`summary_only` 的 `counts` 区分匹配总数与本次返回（`returned:0` 表示未展开明细，`expanded:false`、`detail_omitted:true`）；brief 与 `summary_only` 可复用同一 `next.cursor`。审计零匹配或过滤后无候选时 `next:null`、`truncated:false`、`counts.has_more:false`；`framework_usage[]` 等辅助诊断不产生游标。

### 从当前工作区与改动开工

- `jcode_impact(mode:"changes")`（`base`/`since` 默认 `HEAD`）：读取已跟踪文件的未提交改动及未跟踪且未忽略的文件；默认聚焦最多 6 个变更符号（`limit` 上限 20），最多扫描 50 个变更源码文件，并复用 precheck 摘要。纯资源改动、空结果、索引过期、未索引源码或截断都会明示为风险/下一步，不能读成“无影响”。
- `jcode_impact(mode:"precheck", name:"…")`：改动前一次汇总直接引用、实现类、相关测试、`risks[]`、`verify[]` 与 `next_steps[]`。 `mode:"paths"` 走有界多跳调用链（`direction` 为 `callers|callees|both`，`depth` 默认 3 最大 5，最多 200 个节点）：`edges[]` 每跳带 `kind`/`confidence`/`file:line`，并返回 `cycles[]`、`unresolved[]`、`entry_points[]`（`http_route`/`scheduled`/`event_listener`/`messaging_listener`/`test`），仅深度截断时给 `boundary_nodes[]`；`truncated_reason` 标截断。
- `jcode_impact(mode:"tests")`（核心 3.8.2 / 插件 1.12.0，破坏性）：原地升级测试选择——传 `name`（方法/类）、`files[]` 或 `base`/`head`（-U0 diff 行级定位，`max_changes` 默认 20 最大 50）；旧 `related_tests` 字段与 `class_name`/`symbol_name`/`symbol_id`/`direction` 旧参数已移除，传入旧参数会明确报错。只识别 Java 方法上的 JUnit 4/5 注解：`tests[]` 每项带 `selector`、`bucket`（`direct`/`transitive`）、`confidence`、`depth` 与 `covers[]`；`changes[]` 的 `status` 为 `covered`/`weak_only`/`no_test_found`。`name_only` 路径与类名 `name_pattern` 只进 `weak_candidates[]`（`name_only_path`/`name_pattern`），不算强测试；`suggested_commands[]` 仅建议（`executed:false`、`covers_tests`），不自动执行。不推断 MockMvc 路由、配置键或 Bean 名的语义；零强关联时明确提示不能据此跳过测试。
- **3.8.1 补丁修复（#38–#42）**：`tests`/`paths` 分页的 `next` 恢复为 `{cursor}` 对象；`summary_only` 不再指向未返回的 `report`/`suggested_commands`；`max_changes` 截断时 `counts`/`report` 暴露 `changes_analyzed`，answer 区分命中总数与已分析数；被改动的生命周期方法（`@BeforeEach`/`@AfterEach`/`@BeforeAll`/`@AfterAll`/`@Before`/`@After`）强关联所在测试类（`covers[].reason` 以 `lifecycle:` 开头）；`@Nested` 测试类使用可运行二进制名 `Outer$Inner`，并能解析外层字段调用（索引格式升至 5，升级后需重建索引）。
- **3.8.2 补丁修复（#43–#46，插件 #6–#8）**：SQLite 忙碌时 `/v1/overview` 与 `jcode_index(status)` 改用内存快照降级（`degraded:true`、`degraded_reason`，不阻塞读）；控制面单请求 3 秒读超时后返回 `503 control_timeout`，不再无限挂起；`snapshot_kind` 与 `commit_verified` 决定 `negative_claim_safe`（无法确认快照来源或提交时返回 false，刷新后不再写空的 `last_indexed_commit`）；任意规模的增量刷新都进入等待预算（默认 3 秒，`coreIncrementalWaitMs` 0–30,000）并回传 `waited_ms`、`stale_reason` 与 `next_retry_after_ms`；参数错误（如 `PROJECT_REQUIRED`）改返回标准 `-32602 Invalid params`，携带 `error.data`（含可用项目），不再包成 -32603；自动索引失败按 1s→2s→4s 退避重试 3 次，失败、冷却与恢复都有明确提示；同一 facade+文件集合的提示 200 轮内去重，`@Autowired`/`@Resource`/`@Inject` 不再触发 Bean 提示，未转化提示不再因无关调用延长冷却；`facadeErrors` 细分 `facadeParamErrors`、`facadeServerErrors` 与 `facadeTimeouts`。
- `project` 先匹配配置别名，再匹配规范化根路径，最后接受唯一后缀/目录名或唯一相对路径；同名或歧义一律拒绝并列出候选。多项目省略 `project` 返回 `PROJECT_REQUIRED`；单项目可省略。
- `summary_only:true` 保持紧凑；`index.fresh` 与 `index.negative_claim_safe` 限定负面结论边界。两者都是静态线索，不是运行期证明。

### 工作区路由与低噪提示

对 Java/Spring 任务，插件注入不超过 250 token 的路由规则，带当前工作区的真实 `project` 别名：结构性问题先用 facade；当前改动用 `changes`；计划/评审用 `precheck`；单点查找保留原生 `grep`/`read`。

原生提示只在受跟踪 Java 项目出现高置信结构信号时触发（Spring 路由、配置绑定、Bean 注入、接口实现、跨文件符号；grep 至少两处生产命中）。每条提示自带 `project` 与 `summary_only:true` 的下一步，不改写原始工具结果。基础冷却 `hintCooldownTurns` 默认 3；`hintAdaptiveCooldown` 默认 `true`，每个未转化窗口增加 `hintCooldownStep`（0–10，默认 1），上限 `hintMaxCooldownTurns`（默认 0 表示基础值×4，或 1–200）；提示默认 200 轮内按 `facade` + 文件集合去重（`dedupeTtlTurns` 可调），`@Autowired`/`@Resource`/`@Inject` 不再触发 Bean 提示，grep 命中类型名（大写开头）才触发 references 提示；未转化计数只在提示被 facade 采纳后清零。

### 自动刷新与后台任务

`auto_refresh` 默认 `true`：查询入口遇到过期/空/旧格式索引时按核心策略在后台单飞刷新，本次结果照常返回并带 `index.refreshing:true` 与 `index_notice`（含 `job_id`）；任意规模的增量刷新（含进行中增量任务的单飞复用，受 `coreIncrementalWaitMs` 预算控制，默认 3 秒）最多等待 3 秒，超时则非阻塞返回并带 `waited_ms`；`stale` 结果不可当作当前事实，`stale_reason` 与 `next_retry_after_ms` 给出来源与建议重试时间。自愈只调用核心 `/v1/refresh`；显式「重建索引」仍强制全量。后台任务显示真实阶段、已处理/总数、耗时与日志，离开面板不取消任务。控制面 watchdog：`/v1/health` 连续两次判定核心不可达时，仅在 control.json 的 pid 已不存在时删除陈旧控制文件并重新注册 MCP 服务，无需重启应用即可恢复工具。

`autoIndex` 预热、`promptGuidance` 路由规则与 `proactiveHints` 原生提示默认都开启，可单独关闭；自动索引预热失败按 1s→2s→4s 退避重试 3 次（`autoIndexRetry` 可调），恢复与最终失败都会提示。面板的「一键审计」支持 `dead-code`、`half-wired`、`config` 与 `all`，调用核心 `audit` CLI（底层 `detect_dead_code`）把 MD/JSON 报告写入 `reportsDir`（默认 `.jindexer/reports`，自动加入 `.gitignore`）。

### 本地采用度量

度量只在本机（`metricsEnabled` 默认开）：`DSH_HOME/jcodeindex/metrics.json` 最多 200 个哈希会话键，只存计数、工具名、分类与时间，**不存源码**、项目、路径、查询或参数。跟踪调用（core facade 与 full）、字节 `jcodeBytes`（返回文本字节，不是精确 tokenizer 计数）、`summary_only`、原生 `grep`/`read`、`nativeFollowup`（调用后 3 轮内的原生跟随）、3 轮内证据到同文件 `read` 的采纳，以及审计报告等。分面含 `hintsByType`（`trigger:facade:reason`）、`byTrigger`/`byFacade`/`byReason`、`facadeCalls`/`facadeErrors`（细分 `facadeParamErrors`/`facadeServerErrors`/`facadeTimeouts`）/`facadeNoEvidenceCalls`；仍不存项目名。**代码索引**面板分「项目与索引」「AI 使用统计」，未知值显示 `—`，可离线导出 JSON；`metricsEnabled:false` 停止采集和写入。度量 v2（1.14.0）新增摘要下钻漏斗（`summaryOnlyFacadeCalls`/`summaryOnlyDrilldowns`/`summaryDrilldownRate`）、采纳信号（`adoptionUsed`/`adoptionEdited`/`adoptionVerifyRun`）、Wilson 95% 区间、按插件版本分布 `versions` 与 `facadeNoEvidenceByFacade`；设置页与用量仪表盘展示。

`node scripts/benchmark/run.mjs` 在 10 个固定任务上离线比较 `core+eager` 与 `full+on-demand`：记录真实 MCP schema 大小、人工最小调用计划与固定事件回放。真实模型成功率与真实用户采纳率**未测**；数字、局限与默认值依据见 [docs/benchmark-report.md](docs/benchmark-report.md)。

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

插件按 `toolProfile` 传 `JINDEX_TOOL_PROFILE=core|full`；高级设置可调超时、路径与环境变量。勾选工作区会同步 `projects`；移除只停止跟踪，不删除源码或 `.jindexer/`。核心侧还可设置 `max_result_bytes` 等参数，见核心仓库的配置参考。

## 准确性与隐私

- **索引留在本机**：每个项目只写入自己的 `.jindexer/`；索引后端不上传源码。
- **就绪才可信**：只有新鲜、AST 用法证据完整且来源可核对（`snapshot_kind` / `commit_verified`）才算 Ready，`negative_claim_safe` 随之为 true；来源未确认、过期/不完整/错误都会明示，大重构或切换分支后按需重建。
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
