# dsh-jcodeindex

[English](README.md) · 简体中文

把 [JCodeIndex](https://github.com/Lincoln-cn/JCodeIndexer) 的本地 Java 代码索引能力带进 DeepSeek Harness（DSH）：一个 MCP 服务器（`jcodeindex`）、一份自动注册的使用技能，以及设置卡片与独立的「代码索引」控制面板。

索引与查询都在本机完成，不调用大模型，也不需要账号。**正常使用不联网**。

## 0.7.5 提供什么

- **随包技能加入证据驱动的审计方法（0.7.5，audit playbook）**：`jcodeindex` 技能新增一套基于现有 2.6.4 工具的专项审计流程——先以新鲜索引和完整 AST 用法证据为闸门；把 `detect_dead_code` 候选从 medium、uncertain 逐层筛到 `used_only_by_tests`；不只找零调用，也主动寻找“读取侧活跃、写入侧零调用”的读写不对称；每条结论都反查生产调用面、框架/反射入口、真实消费方和历史处置。插件运行逻辑、MCP 工具清单和随包 2.6.4 核心均未改动。

- **JCodeIndex 2.6.4 核心（随包）**：`vendor/java-code-indexer-2.6.4.jar`，Java 21+ 直接运行。MCP 服务器同时托管**唯一**的索引调度器；启动参数 `--no-auto-index-on-start` 避免插件另起进程，MCP `reindex` 与面板共享同一个后台任务表。单项目仍为 31 个工具，多项目为 33 个。2.6.4 是纯性能版本：新增精确符号名索引、逐文件引用缓存与批量引用写入，大型项目全量索引实测约 21 倍提速；不改变工具、字段、配置、HTTP 端点或索引格式（仍为 4）。既有 2.6.3 输出与证据语义完整保留：默认紧凑输出与完整输出、统一分页/字段裁剪/体积预算、AST 用法证据和校准后的死代码候选；`reindex` 报告 `warnings`、`errors`（含 Java 解析错误）与 `ast_usage_pending_files`，项目状态含 `ast_usage_complete`，证据不完整时候选降级为 `uncertain`。从 2.6.3 升级到 2.6.4 **无需重建索引**，旧格式 4 库在首次启动时自动补建辅助索引。
- **更适合模型的输出与证据**：内核提供 `detail:"compact"` 默认截断、`hint_codes`、`context_truncated` 与 `detail:"full"` 完整值；列表型工具支持 `offset/limit/fields/max_result_bytes`，多列表工具按 `pagination.<list>.next_offset` 分开续页。`find_references` 新增 `evidence_mode:symbol_usages`、`resolution:exact|ambiguous` 与 `basis`（`+subtype_dispatch` 为启发式）；`detect_dead_code` 区分确定证据缺失的 `dead_code[]` 与默认折叠的 `uncertain[]`（`include_uncertain:true`），并报告 `unresolved_usages/external_usages`。随包技能已按这些语义重写。
- **新鲜度与范围指纹**：核心以 `state` / `detection` 报告 `fresh`（已确认新鲜）、`stale`（`mtime`/`git_head` 等检测到源码变动、`scope_changed` 范围变化、`legacy` 旧格式、`corrupt` 等）与 `unknown`（如 `config_error`）。面板只把**新鲜且可读**的索引计入「已就绪」及符号/文件总数；卡片展示 `scope_fingerprint` / `current_scope_fingerprint` 对应的范围变化与核心给出的具体原因。旧格式需完整重建；`config_error` 先修正包含/排除配置，恢复后范围未变无需重建。2.6.3 新增 `stale` 原因 `ast_usage_missing` 与 `ast_usage_incomplete`：AST 用法证据缺失、版本不匹配或不完整时，卡片显示「AST 证据不完整」，项目不计入就绪，且此时的空引用结果与死代码结论不可信。
- **存储明细与 WAL 维护**：卡片展示核心实测的主库、`-wal`、`-shm` 与物理总占用，以及主库空闲页估算。WAL 待合并量非零是增量写入的正常现象；重建/全量索引完成后核心自动做一次 `TRUNCATE` checkpoint，并回传实际回收字节、状态、耗时与日志帧数。也可在空闲项目上点「合并 WAL」手动触发同一核心维护（不删除文件、不缩小主库；主库空间需核心执行深度压缩才释放）。
- **独立的左侧栏「代码索引」面板**：默认固定在 DSH 导航栏，可用 DSH 自带功能取消固定。整页展示运行时、新鲜度、存储、真实任务阶段与日志；可添加/移除 DSH 工作区、后台重建、合并 WAL。页面自带纵向滚动区，项目较多或展开日志后仍能滚到全部卡片与页脚。运行中每 1.5 秒自动轮询真实阶段与维护状态；启动尚未就绪或短暂超时会自动恢复，不把历史磁盘统计当作实时新鲜数据。
- **清晰的降级与实时进度**：不伪造百分比；显示核心给出的真实阶段、已处理/总数、已用时、日志。控制面不可达时提示具体原因，只显示明确标注的历史统计。认证/应用错误（含 `409 project_busy`）不会回退去并行启动 CLI；仅缺少兼容控制面的旧核心才允许显式旧版回退。离开页面后后台任务继续，同项目已有任务会复用。
- **保留完整插件能力**：随包 `jcodeindex` 技能加载时同时提供 DSH 要求的正文与 `source: "runtime"`、结果边界与省上下文指南、工作区右键菜单（JCodeIndex 品牌图标）、设置卡片、多项目、新加入工作区自动索引、中英文界面与设置热应用。移除只取消跟踪，不删除源码或 `.jindexer`。

## 环境要求

| 项 | 要求 |
| --- | --- |
| DSH | Desktop 0.3.0-rc.4 及以上（本插件在该版本实测） |
| Java | 内置 2.6.4 jar 需要 Java 21+。`JAVA_HOME` 指向旧版本时，可在设置卡片填写 `javaPath` |
| GraalVM 原生版（可选） | 需要 **2.2.0+** 的原生 `jindexer`（完整新证据契约需要 2.6.3+），可在高级设置 `nativePath` 手工指定。上游 v2.6.4 Release 已上传原生归档，但**本插件版本尚未接入并验证这些可执行文件**，因此设置里的托管在线下载仍呈禁用说明，插件不会下载冒充；已有 Java 21+ 即完整可用 |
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
| `jarPath` | string | `""` | 覆盖内置核心 jar；留空使用随包 2.6.4。自定义核心最低兼容 2.2.0 控制面；存储详情、范围指纹和 WAL 维护需要 2.5.0+，新证据契约与索引格式 4 需要 2.6.3+ |
| `toolLoading` | `"on-demand" \| "eager"` | `"on-demand"` | 按需经 `mcp__jcodeindex__load_tools` 加载，或启动即全部可见 |
| `startupTimeoutMs` | number | `60000` | MCP 启动超时（1000–300000） |
| `toolCallTimeoutMs` | number | `600000` | 单次 MCP 工具调用超时（1000–3600000） |
| `env` | `Record<string,string>` | `{}` | 给核心进程的额外环境变量，不写入插件文件 |

项目解析顺序：`projects` → `projectRoot` → 环境变量 `JCODEINDEX_PROJECT_ROOT` → 回退文件 `%DSH_HOME%/jcodeindex/config.json`。均无可用配置时插件注册技能但不启动 MCP；可在面板或设置中添加工作区。

## 使用

对助手说「用 JCodeIndex 查 `OrderService` 的调用链」「哪些配置键绑定到 `PaymentProperties`」「改这个 Bean 前哪些调用方受影响」即可。工具前缀为 `mcp__jcodeindex__`；按需模式下先调用 `mcp__jcodeindex__load_tools({tools:[原始名...]})`。完整速查见 [SKILL.md](skills/jcodeindex/SKILL.md)。

### 2.6.x 的调用约定

- `reindex` 是**异步**的：返回 `status:"accepted"` 与 `job.job_id`；随后用 `index_status({job_id})` 轮询，看嵌套 `job.status` 从 `queued → running → succeeded | failed`。不要仅凭顶层 accepted 判断完成，也无需重复调用 `reindex`（同项目已有任务会复用）。结束的任务还报告 `warnings`（如非 Java 解析器告警）、`errors`（2.6.3 起包含 Java 解析错误 `<相对路径>: <错误>`）与 `ast_usage_pending_files`（AST 用法提取失败、下次增量索引会重试的 Java 文件）。**`status:"succeeded"` 但带 `warnings`、解析错误或待重试文件时任务并未失败**，面板保留成功态并展示明细；不过 `ast_usage_pending_files` 非空仍表示 AST 证据不完整。
- 查询前看 `index_status.state/detection/indexing`。普通查询结果若带 `index_notice`（见下方状态说明），要先提示结果可能不完整，不能把空结果当“没有引用/没有调用”。`fresh` 也不代表运行期事实，最终仍需读源码与运行时验证。
- **索引格式现在是 4**：`state=stale` 的 `detection=legacy` 表示 `index_format_version` 缺失或低于 4（从旧核心升级且尚未重建的格式 3 即属此类），需要一次完整重建；只做增量索引不会补写新的 AST `symbol_usages` 表。插件启动采用 `--no-auto-index-on-start`，不会在升级后静默重建所有项目，请在面板逐个项目点「重建索引」。`scope_changed` 表示包含/排除范围指纹与建索引时不同；`git_head`、`mtime`、`git_commit_and_mtime` 等表示源码变化，重建更新。`unknown/config_error` 先修正范围配置。所有原因以核心报告为准。
- **AST 用法证据本身也可能过期或不完整（2.6.3）**：`index_status`（以及同源的 `/v1/overview` 项目项）新增 `ast_usage_version`、`ast_usage_expected_version`（当前期望 `"1"`）、`ast_usage_complete`、`ast_usage_pending_files`（数量，未知为 `null`）与 `ast_usage_pending_sample`（待重试文件样例）；`health.project_stats[]` 与 `list_projects` 项目条目附带其中 `ast_usage_version`、`ast_usage_complete`、`ast_usage_pending_files` 三项（随包 2.6.3 实际输出，不含期望版本与样例字段）。`state:"stale"` 且 `detection:"ast_usage_missing"` 表示版本缺失或不匹配；`detection:"ast_usage_incomplete"` 表示上次索引有 Java 文件的 AST 用法提取失败，后续增量索引会定向重试这些文件。`ast_usage_complete` 为 false 时，**引用结果与死代码结论不可信，空引用不能证明没有引用**；应查看 `errors`、修复解析问题后 `reindex`，完整重建是可靠的兜底。2.6.0–2.6.2 写出的旧库即使有失败文件也没有失败清单，首次升级不会自动发现，建议对这类旧项目做一次完整重建。
- **统一输出整形与分页**：列表工具默认 `detail:"compact"`，较长 `context/content`（约 160 字符）可能截断并带 `context_truncated:true`/`hint_codes`；需要完整证据时传 `detail:"full"`，只需部分字段可传 `fields`。统一分页字段为 `offset/limit/total/returned/has_more/next_offset/stop_reason`；多列表工具（调用图、死代码、配置追踪、文件信息、类型层次）必须分别使用 `pagination.<list>.next_offset` 翻页。`search_code` 保持自己的匹配与分页结构，不套用其他列表工具规则。核心根级 `max_result_bytes`（1024–524288，默认 32768）可由项目 `.jindexer/config.yaml` 调整；插件设置卡片未暴露该高级项。
- **引用证据看模式与 resolution**：`find_references` 返回的 `evidence_mode=symbol_usages` 是新 AST 证据；旧回退为 `code_references`。新证据逐条看 `resolution`：`exact` 可作正向引用证据，`ambiguous` 只能表述为“可能相关/需查源码”。`basis` 作不透明字符串处理，带 `+subtype_dispatch` 后缀表示类型层次推断的子类重写分派候选，是启发式而非确定运行期绑定。同名重载会混在一起，精确查某重载先用 `find_symbol` 取 `symbol_id`。
- **死代码只是校准后的待复核候选**：`detect_dead_code` 的 `dead_code[]` 不等于确认可删；`uncertain[]` 默认折叠，需要 `include_uncertain:true`，并按 `uncertain_by_reason` 区分 `ambiguous_usage`、`used_only_by_tests`、`annotation_string_mention`、`text_mention_only`、`self_reference_only` 等低置信原因（以实际输出为准）。`summary.usages_indexed` 说明新证据是否已建立；`unresolved_usages`、`external_usages` 非零时尤其不能宣称“确认未使用”。旧格式索引必须先完整重建再看结论。**2.6.3 新增证据门槛**：`summary.usage_status` 为 `complete`、`indexing`、`ast_usage_missing`、`ast_usage_version_mismatch`、`ast_usage_pending_files` 之一；只有 `complete` 时 `summary.usage_evidence_complete` 为 true，`summary.ast_usage_version`、`ast_usage_expected_version`、`ast_usage_pending_files` 说明原因。证据不完整时核心返回空的 `dead_code[]`，把所有原候选降级到 `uncertain[]`（`reason:"usage_index_incomplete"`，默认仍折叠），并在顶层附带 `warning`。绝不能把这些 `uncertain` 项当作死代码候选或宣称“确认未使用”；先修复索引。插件在此时展示证据不完整告警、不显示“没有死代码”的结论，并把 `uncertain` 与候选分开呈现。
- 新增只读展示字段：`index_status`、`/v1/overview` 的项目项与 `health.project_stats[]` 含 `storage`（`dbBytes/walBytes/shmBytes/totalBytes/pageSize/pageCount/freelistPages/freeBytesEstimate`）、`maintenance`（`state:idle|checkpointing` 与 `last` 回执）、`scope_fingerprint/current_scope_fingerprint`、`index_format_version`，以及 2.6.3 的 `ast_usage_*` 证据字段（见上；完整五项在 `index_status` / `/v1/overview` 项目项，`health.project_stats[]` 与 `list_projects` 只含版本、完整性、待重试数三项）。这些是观测值，插件不会写 SQLite。
- 全量重建结束会自动执行 `TRUNCATE` WAL checkpoint 并回传 `job.maintenance` / `index_status.maintenance.last`：`status=done|partial|failed`，`before/after`、`reclaimedBytes`、`logFrames/checkpointedFrames/durationMs/finishedAt/message`、`trigger=auto_reindex|manual`。`partial` 表示 WAL 暂被其他连接占用，索引仍可用，可稍后重试。增量写入不再做阻塞式 TRUNCATE，非零 WAL 属正常。
- 手动 WAL 合并由插件向核心 `POST /v1/maintenance` 发送 `{action:"checkpoint_truncate", project?}`（单项目可省略 project）。它与核心任务共享项目锁：索引中或维护中返回忙，不会启动 CLI 旁路写入。该操作只合并/截断可释放 WAL，不缩小主库、不删除数据库；空闲页空间要核心深度压缩（VACUUM）才释放。
- 新增 `find_conditional_beans`（按 `config_overrides` 评估 `@ConditionalOnProperty`；未给属性一律 `unknown`，Bean/missing/class/profile 条件不猜测）与 `trace_config_key`（从配置定义追到 `@ConfigurationProperties`、字段级 `@Value` 和环境字面量读取）。
- `find_config_bindings` 现在覆盖 `@ConfigurationProperties`、字段级 `@Value`、`Environment` 字面量读取；`get_call_graph` 返回 `match_mode` 与 `coverage.complete=false`，名称级近似会明确提示；`search_code` 支持 `regex`、`include`/`exclude`、`offset`/`limit`、生产/测试分组，并标注是本地扫描结果，不代表运行期行为。

## 真实项目里的使用建议

- **先确认索引新鲜，再下结论**：先看 `index_status` 的 `state`、`detection`、`indexing` 及源码版本信息。结构索引是定位线索，不等于运行期事实：最终要读相关源码，并用文本检索交叉核对；空引用、空调用不证明不存在。
- **`detect_dead_code` 只当候选生成器**：2.6.3 已在核心内降噪，但 `dead_code[]` 仍可能包含被 Spring 生命周期、定时/事件/路由入口、Jackson/序列化、`@ConfigurationProperties` setter、反射或 Lombok/record 生成代码使用的成员；`uncertain[]` 还要显式 `include_uncertain:true` 查看低置信原因。零引用/候选/不确定项都不能作为删除依据；先确认索引格式 4、fresh 且 `ast_usage_complete:true`，查看 `summary.usage_status`/`usage_evidence_complete` 与 `usages_indexed/unresolved_usages/external_usages`，再限定真实源码目录逐个人工核查。若 `usage_evidence_complete` 为 false 或顶层带 `warning`，原因为 `usage_index_incomplete` 的 `uncertain` 项代表证据缺失，不是候选；先修复索引再重跑。该工具和复杂度等重型审计只在专门任务按需加载。
- **`find_conditional_beans` 需要明确假设**：不提供 `config_overrides` 时绝大多数结果只是 `unknown` 且返回很大；只在有具体假设时加载并传入 overrides，最终以真实配置与装配源码核对。
- **`get_call_graph` 注意覆盖范围**：先看 `match_mode` 和 `coverage.complete`；名称级近似、多态、反射与回调都可能漏，不把近似结果称为完整调用链。
- **让检索更安静也更完整**：`search_code` 先用返回路径判断是否混入文档/脚本/旧备份，再用 `include`/`exclude` 限定真实源码；其他列表工具默认 compact，需要完整上下文/证据时才 `detail:"full"`，列表项只要少数字段就 `fields`，按 `limit/offset` 与多列表 `pagination.<list>.next_offset` 续取。Java/Spring 定位通常先 `index_status → find_symbol/get_file_info → find_references → search_code`，按任务每次只加载 4–8 个工具。
- **缩小索引范围**：若仓库含旧文档/重复源码副本，可在项目根自己的 `.jindexer/config.yaml` 用 `include_patterns`/`exclude_patterns` 排除（例如确认不需要的 `**/innerdoc/**`、`**/docs/**`）。这是 JCodeIndex 核心的本地配置，插件不会自动生成或修改；先从面板重建，再比较文件数与引用质量。完整操作指南见随包 [SKILL.md](skills/jcodeindex/SKILL.md)。

## 「代码索引」面板

- 顶栏：刷新状态、添加工作区、打开设置。索引进行中或核心正在合并 WAL 时每 1.5 秒自动刷新真实阶段、计数、维护状态与用时；启动时控制面尚未就绪、刚提交任务尚未出现或请求失败时自动重试，恢复后立即用实时数据替换告警，旧核心回退每 2.5 秒刷新任务状态；空闲稳定时只在你点击刷新或执行操作后更新。
- 概览：跟踪项目数、已就绪数、索引中、过期、不可用/未知、已就绪符号/文件总数、WAL 待合并总量、空闲页估算、物理占用（`index.db` + WAL + SHM）。只有核心确认新鲜就绪且可读项目的统计计入就绪符号/文件总数；磁盘占用仍按实际文件汇总。
- 项目卡片：名称、根目录、状态、符号/文件/引用/代码块数、上次索引；显示核心的范围变化/旧格式/配置错误等具体原因、阶段和真实计数。新增存储明细（主库、WAL、SHM、物理总计、空闲页估算）与「空间维护」区：维护状态、最近回执（保留/部分/失败标签、触发方式、实际回收、完成时间、耗时、日志帧/已检查帧、忙碌标记、消息）；无回执的旧核心不显示该区。
- AST 证据（2.6.3）：`ast_usage_complete:false` 的项目（`stale` 且原因为 `ast_usage_missing` / `ast_usage_incomplete`）显示为「AST 证据不完整」而非已就绪，卡片展示期望/实际 `ast_usage_version`、待重试文件数与样例，并提示在带完整 AST 证据的 `reindex` 成功前，空引用与死代码结论不可信；这类项目的统计不计入就绪。
- 任务诊断（2.6.3）：`succeeded` 但带 `warnings`、`errors` 或 `ast_usage_pending_files` 的任务保持成功徽标，并增加警告行（如“完成但有告警 / N 个 AST 文件待重试”）与可折叠明细，列出告警、Java 解析错误与待重试文件。告警不会把任务判为失败；失败任务另外展示错误。
- 操作：开始/重建索引（异步提交）、重试、移除（二次确认，仅取消跟踪）、合并 WAL（核心空闲时才可点）；核心控制面不可用或无兼容原生时禁用并解释原因。若核心不可达但计划仍可用，界面显示降级说明并允许旧版 CLI 显式索引。索引结果若带自动 WAL 维护回执，会单独播报回收结果；`partial/failed` 不掩盖索引成功。
- 添加工作区对话框只列出尚未跟踪的 DSH 工作区；添加后自动提交索引并显示结果。首次启动 `stale`/`legacy` 的既有索引需要用户点一次重建；重建后的全量索引才带范围指纹和自动 WAL 收尾。

## 架构与隐私

```
DSH Host
 ├─ lib/index.js       Host：MCP/skills、同源 /api/jcodeindex/rpc、配置热应用
 ├─ lib/core-client.js 读取 <dataDir>/control.json，经回环 HTTP+Bearer 访问核心
 ├─ lib/runtime.js     Java 21+ 探测；2.2.0+ 原生兼容检查（本版未接入已校验的 2.6.4 托管下载，禁用下载）
 ├─ client.js          设置卡片 + 左侧「代码索引」整页面板 + 右键菜单
 └─ vendor/java-code-indexer-2.6.4.jar
        └─ MCP stdio + 127.0.0.1 随机端口控制面 + 单一索引任务表
```

- 内置核心是 [JCodeIndex v2.6.4 官方 Release](https://github.com/Lincoln-cn/JCodeIndexer/releases/tag/v2.6.4) 的 `java-code-indexer-2.6.4.jar`：**25,605,929** 字节，SHA-256：`b8f0982ce6ad72fc621987e79469d29d06042ffc7ae314f57e4f8e5a7f21f602`，`--version` 输出 `java-code-indexer v2.6.4`。官方校验文件 `checksums-2.6.4.sha256` 与资产哈希一致。它保留 2.6.3 的 MCP 工具、AST 用法证据状态、范围指纹、存储/WAL 观测、`/v1/maintenance` 及输出整形与证据语义，只加入内部检索/写入性能优化；索引格式仍为 4，已有 2.6.3 索引原地可用。
- 核心启动时在其顶层数据目录写 `control.json`（回环端口、随机令牌、pid、版本）。插件每次请求都重读，不缓存凭据，不在错误/日志中输出令牌；只接受 `127.0.0.1` 与协议版本 1。旧 2.1.1 核心没有该文件，因此不会新建并行索引进程，只告警并显示不可用/受限的旧版回退。
- 多项目控制文件位于生成的 workspace 目录下的 `.jindexer/`；各项目自己的数据库仍在 `<root>/.jindexer/`。插件读取 SQLite 只用只读连接，不修改数据库。
- DSH 页面经同源 `/api/jcodeindex/rpc` 访问 Host，Host 经本机回环访问核心。需要联网的只有你显式触发的原生包下载；**本版尚未接入并验证上游 2.6.4 原生可执行文件，托管下载保持禁用，当前不会下载**。插件最低兼容已有的 2.2.0+ 原生程序，但完整的新鲜度/存储/WAL 能力建议使用 2.5.0+，格式 4 的 AST 引用证据与死代码新语义需要 2.6.3+；2.1.1 原生程序没有控制面会被拒绝。
- 禁用/卸载插件不会自动删除源码索引、workspace 配置或下载的原生版。不要把密钥写进 `env`。

## 排错

| 现象 | 处理 |
| --- | --- |
| 面板显示「服务不可用」/红色 | 查看提示：核心可能在启动中，稍后点刷新；长期不可用检查 DSH 日志、MCP 是否注册、`javaPath`/`jarPath`。认证失败不会自动回退到 CLI；需刷新页面或重启插件 |
| 卡片是旧样式、没有「代码索引」 | 按 DSH 顶栏刷新按钮重载客户端；Host 更新后浏览器不会凭空更新已加载的 JS |
| 面板显示「已过期 stale」 | 点卡片的「重建索引」；它是异步任务，观察真实阶段与日志，结束后自动刷新统计。从 2.5.0 或更旧核心升级到 2.6.3 后，格式 3 旧索引会提示 `legacy`，必须完整重建才会写入 AST 用法证据；范围变化 `scope_changed` 也按核心建议重建；配置错误 `config_error` 先修正 `.jindexer/config.yaml` 的范围规则 |
| 面板显示「AST 证据不完整」 | `state:"stale"` 且 `detection` 为 `ast_usage_missing`（版本缺失或不匹配）或 `ast_usage_incomplete`（部分 Java 文件 AST 用法提取失败，见 `ast_usage_pending_files`/`ast_usage_pending_sample`）。查看 `errors`（含 Java 解析错误），修复解析问题后点「重建索引」；增量索引也会定向重试失败文件。从 2.6.0–2.6.2 升级的旧项目没有失败清单，建议完整重建一次。证据不完整时不要依据空引用或死代码结果作结论 |
| `reindex` 成功但显示告警或待重试文件 | 任务没有失败：展开明细查看 `warnings`（非 Java 解析器告警）、Java 解析 `errors` 与 `ast_usage_pending_files`。待重试文件非空说明 AST 证据仍不完整，修复解析错误后重试 |
| `detect_dead_code` 出现「证据不完整」告警或 `usage_status` 不是 `complete` | `dead_code` 为空、原候选在 `uncertain`（`reason:"usage_index_incomplete"`），不得把它们当死代码候选或宣称“确定未使用”。先按 `index_status` 的 `ast_usage_complete`/`detection`/`errors` 修复并重建，再重新评估 |
| 面板显示「不可用/未知」 | 核心新鲜度无法确认，不要当作已就绪；查运行中任务/控制面状态，必要时重建 |
| WAL 待合并量非零 | 这是增量索引后的正常状态，不表示索引损坏；点「合并 WAL」或等下一次全量重建由核心自动收尾。`partial`/忙时稍后重试；主库空闲页需深度压缩才会缩小 |
| 原生下载按钮禁用 | 本版尚未接入并验证上游 2.6.4 原生归档，因此托管下载保持禁用。使用 Java 21+，或自行准备可见的 2.2.0+ `jindexer` 填 `nativePath`（新证据需要 2.6.3+）；2.1.1 原生程序不兼容 |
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
