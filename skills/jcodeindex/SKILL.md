---
name: jcodeindex
description: 使用 JCodeIndex 本地索引理解和导航 Java/Spring 项目：查找符号定义、引用证据、调用图、接口路由、Bean 依赖、条件 Bean、配置键追踪、相关测试与代码度量，并在死代码清理、半接线组件和配置审计中给出有证据的筛选流程。当任务涉及 Java 代码库、跨文件定位调用关系、排查路由或依赖、评估零引用候选或需要比纯文本搜索更结构化的结果时使用；工具以 mcp__jcodeindex__ 为前缀。
---
# JCodeIndex 代码索引使用指南

JCodeIndex 是本地 Java 代码索引器，由 `dsh-jcodeindex` 插件以内置 MCP 服务器 `jcodeindex` 的形式提供。当前随包核心为 **2.6.4**，运行时优先用 Java 21+（内置 2.6.4 jar）；`runtimeMode`: `auto` / `java` / `native`，GraalVM 原生需 2.2.0+ 的可执行文件（完整新字段建议 2.6.3+；本插件未接入官方 2.6.4 原生包的已校验托管下载，用 Java）。索引来自本地源码解析，不调用大模型。2.6.4 是纯性能版本（精确符号名索引、逐文件引用缓存、批量引用写入），不新增或改变任何工具/字段/配置/HTTP 契约，索引格式仍为 4；从 2.6.3 升级无需重建索引，旧格式 4 库启动时自动补建辅助索引。

## 一、先确认工具可用

- 工具名统一以 `mcp__jcodeindex__` 开头；加载后的实际调用名例如 `mcp__jcodeindex__find_symbol`、`mcp__jcodeindex__index_status`。若工具列表里只有 `mcp__jcodeindex__load_tools`，先调用它，参数 `tools` 是**原始工具名数组**，例如 `{"tools":["index_status","reindex","find_symbol","search_symbols"]}`，不要带前缀。加载后在下一轮出现。只加载本次需要的工具，按任务分批（通常 4–8 个），不要一次加载全部索引工具。单项目模式注册 **31** 个原始工具；`list_projects` 与 `search_all_projects` 仅多项目注册（实际还会随核心新增能力增加，数量以工具清单为准；当前多项目共 **33** 个）。
- 若完全看不到 `mcp__jcodeindex__` 工具：插件未启用、没有已启用的工作区、没有可用运行时或核心启动失败。请用户在 DSH 的插件 → JCodeIndex，或直接在左侧「代码索引」面板检查工作区、运行时和服务状态。索引不可用时可退回 `read` / `grep` / shell，但要说明结果不来自 JCodeIndex。

## 一·五、运行时、新鲜度与工作区

- **工作区**：推荐用户在左侧「代码索引」面板添加工作区，或在 DSH 工作区目录右键启用，或在设置卡片勾选；无需手动填写 `projectRoot`。DSH 已登记但尚未跟踪的工作区可在面板里勾选，添加会写入插件 `projects` 并自动提交索引。移除只取消跟踪，不删 `.jindexer`。多项目时绝大多数工具接受 `project`，不传用默认项目。
- **独立面板**：左侧栏「代码索引」展示每个项目真实状态（已就绪/已过期/AST 证据不完整/不可用/未知/索引中/空白/失败）、符号/文件/引用/代码块、上次索引时间、实际阶段、已用时与日志；还展示存储明细（主库、WAL、SHM、物理总占用、空闲页估算）与 WAL 收尾维护记录。只有核心确认新鲜可读的索引计入就绪统计和符号/文件总数；过期/不可用/未知不能当成就绪。**2.6.3 起**，`state:"stale"` 且 `detection` 为 `ast_usage_missing` / `ast_usage_incomplete`（或 `ast_usage_complete:false`）的项目会显示为「AST 证据不完整」，面板明确提示其引用结果与死代码结论不可信、空引用结果不能当作没有引用。索引任务 `succeeded` 但带 `warnings`/`errors` 或 `ast_usage_pending_files` 时，面板仍显示成功态并给出可展开的告警、Java 解析错误与待重试文件明细，**告警不是任务失败**。面板可在无核心时显示「服务不可用」；核心可回退旧版 CLI 时显示降级说明。任务离开面板继续，同项目已有任务会复用。
- **运行时**：`runtimeMode` 默认 `auto`（先 Java 21+，再兼容原生）；`java`/`native` 只用对应项。`nativePath` 需是可执行且版本 ≥ 2.2.0 的原生 `jindexer`；2.1.1 原生版没有控制面，会被拒绝。上游 v2.6.4 Release 已上传原生归档，但本插件版本未接入其校验值与托管下载，设置里的下载按钮呈禁用说明，不要声称已下载或可用；优先让用户安装/指定 Java 21+，或指定已有的兼容 `nativePath`。

## 二、推荐工作顺序

1. **先看新鲜度**：调用 `index_status`，重点看 `state`（`empty`/`stale`/`fresh`/`unknown`）、`detection`（`none`/`legacy`/`mtime`/`git_head`/`scope_changed`/`config_error`/`ast_usage_missing`/`ast_usage_incomplete`/…）、`indexing`、`job`、`notice`、`message`、`index_format_version`、`ast_usage_version`、`ast_usage_expected_version`、`ast_usage_complete`、`ast_usage_pending_files`（待重试 Java 文件数或 `null`）、`ast_usage_pending_sample`（待重试文件样例）与符号/文件数。必要时 `health`。实际随包 2.6.4 中，`health.project_stats[]` 与 `list_projects` 的每个项目条目只附带 `ast_usage_version`、`ast_usage_complete`、`ast_usage_pending_files`；`ast_usage_expected_version` 与 `ast_usage_pending_sample` 只在 `index_status`（以及同源的控制面项目总览）中出现，缺失时不要假设。**2.6.3 起当前索引格式是 4（2.6.4 不变）**；`index_format_version` 缺失或小于 4（例如从 2.5.0 升级前的格式 3）属于旧格式，核心会标 `stale`/`legacy`，需要一次完整重建。旧库升级后会自动创建 AST 用法表，但**增量索引不会回填 `symbol_usages`，只有完整 `reindex` 才会写入新证据**；未重建时 `find_references` 仍可能走旧回退、`detect_dead_code` 新语义不完整。`scope_changed` 表示 `scope_fingerprint` 与 `current_scope_fingerprint` 不一致（包含/排除范围变了），按核心建议重建；`config_error` 先让用户修正项目 `.jindexer/config.yaml` 的范围规则，恢复后范围一致则无需重建。`fresh` 只是结构索引新鲜，不等于运行期事实。**AST 证据状态（2.6.3 起）**：`state:"stale"` 且 `detection:"ast_usage_missing"` 表示索引缺少 AST 用法证据版本（`ast_usage_version` 缺失或与 `ast_usage_expected_version`（当前为 `"1"`）不一致）；`detection:"ast_usage_incomplete"` 表示上次索引有 Java 文件的 AST 用法提取失败（`ast_usage_pending_files` 非空，样例见 `ast_usage_pending_sample`）。这两种状态下 `ast_usage_complete:false`，**引用证据不完整：空引用结果与死代码结论不可信**，不得据此说“没有引用/确定未使用”；先看索引 `errors` 修复解析问题，再调用 `reindex`（增量索引会定向重试失败文件，完整重建会重新回填）。`ast_usage_complete:true` 且版本匹配才说明 AST 用法证据完整；`fresh` 且 `ast_usage_complete:true` 才是真正就绪。2.6.0–2.6.2 写出的旧库即使有失败文件也没有失败清单，首次升级不会自动发现，建议对这类旧库做一次完整重建。
2. **需要更新时调用异步 `reindex`**：返回 `status:"accepted"` 只表示受理；从 `job.job_id` 取任务 ID，用 `index_status(job_id=…)` 轮询嵌套 `job.status`：`queued → running → succeeded | failed`。完成后看 `files_processed`、`symbols_count`、`duration_ms`、`job.maintenance`、`warnings`、`errors`、`ast_usage_pending_files`；失败看 `error`。2.6.3 起 `errors` 也包含 Java 解析错误（`<相对路径>: <错误>`），`warnings` 包含非 Java 解析器等告警。**`job.status:"succeeded"` 但有 `warnings` 或 `ast_usage_pending_files` 非空时任务并没有失败**，仍按成功处理，但若 `ast_usage_pending_files` 非空则 AST 证据不完整：引用结果与死代码结论不可信，应转述告警/错误明细，修复解析问题后再 `reindex`。重复调用会复用进行中任务，不要并发重复提交。多项目指定 `project`。刚添加的新项目通常已自动提交，先查 `index_status`，不要立刻重复触发；已有新鲜数据直接查询，无需每次重建。插件启动参数为 `--no-auto-index-on-start`，从旧核心升级后不会静默全量重建，应提醒用户在面板对旧格式项目点「重建索引」。
3. **按任务选工具**：见速查。若普通查询返回 `index_notice`，先读其 `state/indexing/message`：可能旧格式、过期或后台索引中，这时结果可能不完整，应等待/重建后再确认；2.6.3 的 `index_notice` 还会带 `ast_usage_version`/`ast_usage_complete`/`ast_usage_pending_files`，为 `ast_usage_missing`/`ast_usage_incomplete` 时先完成 AST 用法回填/重试；**空结果不能证明没有引用或调用**。
4. **交叉核对并读源码**：结构结果只是线索，不替代 `read` 或文本搜索。结合 `index_status` 返回的源码版本/时间、查询结果的 `index_notice`、`coverage`、`evidence_mode` 与证据字段判断强度；修改代码或下结论前看真实相关行。**空引用/空调用只能说明索引里没找到，不能证明不存在。** 同一会话复用已确认的结论，避免重复全量扫描。

## 二·五、专项审计：把候选变成有证据的缺陷

> 仅在用户要求死代码清理、半接线组件排查、配置审计或健康/监控失真调查时执行。日常定位和修 Bug 仍按上一节的轻量流程；工具输出是线索，不是缺陷清单。

1. **先过索引与证据闸门**：查 `health`/`index_status`，确认 `state:"fresh"`、`indexing:false`、格式 4、`ast_usage_complete:true`、`ast_usage_pending_files` 为空且没有阻塞性解析错误。调用 `detect_dead_code` 后还要看其自身 `summary.usage_status:"complete"` 与 `summary.usage_evidence_complete:true`（`index_status` 用的是 `ast_usage_complete`，两者不要混写）；不满足时先修复错误并 `reindex`，不得把 `uncertain` 或空 `dead_code[]` 写成“没有引用”。**`fresh` 只说明当前检测认为结构索引就绪，不等于提交一致或运行期可达**：默认检测经常依赖 mtime，在切分支、合并、切换 worktree、批量重构或工作区有未提交改动后可能误判；高可信审计要把索引报告的 `head_commit` 等提交信息与 `git rev-parse HEAD`、`git status --porcelain` 对照，不一致或无法确认时先完整重建再下结论。
2. **分层消费候选**：先读 `summary`、`uncertain_by_reason` 与各列表分页计数，不把整份候选当 bug。`dead_code[]` 里的 medium/public-API 残留先视为集中清理线索，价值通常低于行为缺陷，不要逐条上报。随后用 `include_uncertain:true` 取低置信项，**优先看 `used_only_by_tests`**：生产调用面疑似为零、却有测试守护，可能是生产接线丢失或回归；测试本身不是生产调用证据。`annotation_string_mention`、`text_mention_only`、`self_reference_only`、`ambiguous_usage` 等要逐条读源码，框架/反射/SPEL 常在其中。原因集合以实际返回为准。
3. **主动找“读写不对称/半接线”**：比整体零调用更高价值的模式是类还活着、读路径被端点/健康检查/前端消费，但写入/记录/缓存/重试入口没有生产调用，导致监控值恒定、健康项虚报或缓存永不更新。可把 `put* / cache* / record* / schedule* / update* / cleanup* / trigger* / publish* / persist*` 及 setter/事件处理当作**检索启发式**（不是死代码判定），对命中的类追问“谁写入、谁读取、读出的值给谁看、消费方实际看到什么”。若读侧也无真实消费方，不要升格成用户可见缺陷。`find_usages` 可辅助看字段读写，但动态入口仍需人工核对。
4. **每条候选做四类反查**，工具零结果不代替核实：
   - **生产调用面**：用 `find_references` 的 `exact` 结果与 `git grep -n -F` 等源码检索交叉，按路径/模块区分主源码、测试、示例和生成物；`ambiguous` 或文本命中只作待核实线索，最终写清 file:line。
   - **框架/反射入口**：检查 `@Scheduled`、`@EventListener`、`@Bean`、`@PostConstruct`、`@ConditionalOn*`、`@Profile`、SPI/接口回调、动态代理/工厂、Jackson/record/Lombok 访问器、`@Autowired(required=false)` 注入点、`@Value`/SPEL 字符串，以及 Logback/XML 等外部配置的反射 setter。注解出现只代表候选入口，还要确认条件成立且调用链可达。
   - **真实消费方与影响**：从注入点/端点映射追到前端、告警或健康检查；说明哪条路径被误导、触发条件与可观察后果。没有消费方的形状按低影响/加固处理，不夸大严重级别。
   - **历史处置**：仓库使用 GitHub Issues 且 `gh` 可用时，用 `gh issue list --state all --search` 按类名、方法名、配置键、指标名查已开/已关闭问题。旧问题只修了相邻路径时，新报告必须写明遗留关系和仍未覆盖的证据，避免把半修复当新缺陷或重复上报。
5. **工具边界要明说**：`find_api_routes` 只证明映射存在，不代表放行；权限/过滤器/认证需查 Spring Security 配置并尽可能运行态验证。`find_implementations` 看不到运行期才注册的 `ObjectProvider`、动态代理、工厂/条件 Bean 时不能断言“零实现”。`trace_config_key`/`find_config_bindings` 能找定义、绑定和显式读取，但**发现不了 YAML 中写了却无绑定字段的键**，也不会自动证明 getter 被消费；需核对 YAML 祖先链、绑定字段与实际读取点，区分“能设/能回显”和“有人用”。`search_symbols`/`find_symbol` 找定义快，`@Value` 字符串、XML、YAML 和反射名字仍用 `git grep` 或配置搜索补查。
6. **报告与降噪**：候选多时用 `detail:"compact"`、`fields`、小 `limit`、`max_result_bytes` 与各列表 `next_offset` 分批；若宿主把大结果落盘，用脚本只提取名称、计数、原因与分页游标，不依赖被截断的屏幕摘要或凭印象拼数量。上 issue 只写通过四类反查的项：环境/核心版本、索引状态、精确证据位置、为何不是框架/测试使用、影响路径、历史关联与建议验证方式。2.6.4 本身尚不输出逐候选的 `prod_refs/test_refs`、不做读写不对称分类、也不自动发现未绑定 YAML 键，这些缺口需要人工反查，不要编造字段或能力。

## 二·六、自 2.6.3 起的统一输出整形与分页

- **先选 `detail`**：多数列表工具默认 `detail:"compact"`，为省上下文会把较长的 `context` / `content`（约 160 字符）截断，并加 `context_truncated:true`（若出现于返回）与 `hint_codes`。`hint_codes` 是稳定的机器提示码，可据此调整下一次调用，不要把截断片段当成完整源码。需要看完整上下文、完整调用表达式或候选的 `basis` 等证据时，传 `detail:"full"`；`find_symbol` 的 `include_context` 等专用参数仍按其 schema。不要无条件全量 `full`，只对真正要读的记录取完整值或翻页。
- **项目字段裁剪**：列表项只要少数字段时传 `fields:["name","file","line",...]`（具体可裁字段以该工具 schema 为准）；同时仍需 `detail` 决定保留字段的完整值。`include_context:false` 等工具专用精简开关可叠加使用。
- **统一分页**：除 `search_code`（有自己的 `matches/pagination` 语义）外，列表型工具新增 `offset`/`limit`（另有 `detail`、`fields`、`max_result_bytes`，适用性以各 schema 为准）。顶层看 `total`、`offset`、`limit`、`returned`、`has_more`、`next_offset`、`stop_reason`。**多列表工具不能只看顶层 `next_offset`**：`get_call_graph`、`detect_dead_code`、`trace_config_key`、`get_file_info`、`get_type_hierarchy` 等在 `pagination.<列表名>.next_offset` 给出各列表自己的续页位置；不同列表配额不同、可能推进到不同 offset。继续某个列表时用父工具参数指定/仅请求该列表并用它的 `next_offset`，按 schema 取值；不要把所有列表一起翻倍，否则会漏项或重复。
- **结果体积预算**：核心配置根级 `max_result_bytes`（默认 32768，可调 1024–524288），与 `limit`/`offset`/`detail` 共同决定何时停止；被截断时看 `stop_reason` 与 `hint_codes` 后缩小查询或翻页，不要假设返回的首批就是全部。普通使用保持默认即可；需要调优时在单项目根 `.jindexer/config.yaml` 设置 `max_result_bytes`（不要嵌套在 `mcp:` 下）。本插件设置卡片当前未暴露它，多项目生成的 workspace 配置由插件管理，不要手改生成文件。

## 三、工具速查（原始名 → 用途与关键参数）

> 实际参数/可选值以本轮工具 JSON Schema 为准。下列列表型查询通常都支持二·六节的 `offset/limit/detail/fields` 与统一分页返回。

### 项目与索引
- `list_projects`：列出项目（仅多项目）。
- `list_modules`：列出模块/子模块。
- `health`：服务存活、版本、运行时与各项目统计（`project_stats[]` 含 `state`/`detection`、`storage` 与 `maintenance`，2.6.3 起还含 `ast_usage_version/ast_usage_complete/ast_usage_pending_files`；实际随包 2.6.4 的 `project_stats[]` 不带 `ast_usage_expected_version`、`ast_usage_pending_sample` 或 `job`，这些字段在 `index_status` 中）。
- `index_status`：新鲜度、范围、存储与统计；参数 `job_id`、`project`。返回 `state/detection/indexing/job/index_notice?/notice/health`，以及 `scope_fingerprint/current_scope_fingerprint`、`storage`、`maintenance`、`index_format_version`、**`ast_usage_version/ast_usage_expected_version/ast_usage_complete/ast_usage_pending_files/ast_usage_pending_sample`** 等；`list_projects` 的项目条目只带 `ast_usage_version/ast_usage_complete/ast_usage_pending_files` 三项子集，需要期望版本或待重试样例时以 `index_status` 为准。
- `reindex`：**异步**提交/复用后台重建任务；参数仅多项目 `project`。按上文用 `index_status` 轮询。完成后 `job.maintenance` 可能带自动 WAL 收尾回执（`status:done|partial|failed`、`reclaimedBytes`、`durationMs` 等）；2.6.3 的 `job` 还含 `warnings[]`、`errors[]`（含 Java 解析错误）与 `ast_usage_pending_files[]`（仍失败、待下次增量重试的 Java 文件相对路径，空数组表示完整）。`status:"succeeded"` 不因 warnings/待重试文件变成失败，但 `ast_usage_pending_files` 非空时 AST 证据不完整，不可当作已就绪。

### 符号、引用、调用与证据
- `search_symbols`：按 `query`（可 `*`）、`kind`、`annotation` 查定义；用 `limit`/`offset` 翻页，默认 compact，看签名/上下文时按需 `full`。
- `find_symbol`：按名称/通配快速定位，`query`、`limit` 等。
- `find_references`：谁引用了符号；`symbol_id` 或 `symbol_name`，并配合 `detail` 与分页。**先看 `evidence_mode`**：`symbol_usages` 表示来自 2.6.3 AST 用法证据；`code_references` 表示旧索引/旧核心的回退证据。新证据逐条看 `resolution`：只有 `exact` 可作“此处引用了该符号”的正向证据；`ambiguous` 是结构上无法唯一绑定、可能相关，必须表述为“可能引用/需结合源码确认”，不要当成确定调用。`basis` 是证据来源/置信不透明字符串，不要解析或写死枚举；若带 `+subtype_dispatch` 后缀，表示按类型层次补充的子类重写分派候选，是启发式、可能高估，不是确定的运行期动态绑定。按 `symbol_name` 可能合并同名重载；要区分重载先用 `find_symbol` 取 `symbol_id` 再查引用。若 `index_status`/`index_notice`/`notice` 提示 `ast_usage_missing`、`ast_usage_incomplete` 或 `usage_status` 非 `complete`，说明 AST 用法证据不完整：此时空引用结果不可信，必须先按第二节处理（修复 `errors`、`reindex` 回填/重试），不能据此断言“没有引用”。
- `find_usages`：字段在哪些方法中读写；`field_name`（限定名）、`limit` 等。它和 `find_references` 的符号引用证据是不同视角，应分别表述。
- `get_call_graph`：`method_name`（限定名优先）、`direction`（callers/callees/both）、`filter`（all/project/jdk）、`limit`。结果有 `match_mode`（exact/loose_name_only/none）、`coverage.complete=false`、可能 `notice`；callers/callees 等列表分别看 `pagination.<list>.next_offset`，并用 `detail` 控制上下文大小。名称级近似与启发式分派都不等于运行期完整调用链，多态/反射/回调可能漏。
- `find_implementations`：接口实现，`interface_name`、`limit`。
- `find_overrides`：子类覆写，`method_name`、`class_name`、`limit`。
- `get_type_hierarchy`：类型层次，`class_name`、`direction`（up/down/both）、`limit`；父类/接口/子类等列表分别翻页，不要仅按顶层 `next_offset` 续取。
- `find_annotations`：符号上的注解，`symbol_name`。
- `find_by_annotation`：按注解找符号，`annotation_name`、`limit`。

### Java / Spring 配置、Bean 与路由
- `find_api_routes`：查 HTTP 路由；`query`、`http_method`、`limit`。
- `find_route`：按 `http_method` 与 `path` 精确定位处理方法。
- `get_bean_dependencies` / `get_bean_dependents`：按 `bean_name` 查依赖/反向依赖；`limit`。
- `find_bean_sources`：按 `type_name` 查 Bean 定义来源（@Bean 方法、组件类等）。
- `find_config_bindings`：按 `config_prefix` 查绑定；覆盖 `@ConfigurationProperties` 字段、`@Value`、`Environment` 读取点；`limit` 等。
- `trace_config_key`：按 `config_key`（可给完整键或父前缀）追踪 YAML/Properties/.env 定义 + `@ConfigurationProperties` + `@Value` + `Environment` 读取；还含 `summary`、`bindings`、`config_entries`、`coverage`。它包含多个列表，分别看 `pagination.config_entries` / `pagination.bindings` 等的 `next_offset`；只提取字面量，常量引用、拼接、嵌套占位符、方法参数 @Value、第三方 jar 不提取。
- `find_conditional_beans`：按 `config_overrides`（`key=value,...`）、`filter`、`limit` 评估 `@ConditionalOnProperty` 候选及 `@Bean`。未给出的属性即使 `matchIfMissing=true` 也一律 `unknown`；`@ConditionalOnBean/MissingBean/Class/Expression`、`@Profile` 等一律 `unknown`。**没有明确假设和 overrides 时不要单独调用它来判 Bean 是否加载**：输出会很大且几乎全是 `unknown`。`present` 只是给定假设下可证满足，`absent` 才是条件矛盾；不要宣称运行时一定加载，最终用实际配置/条件装配源码核对。
- `search_config`：`query` 搜配置；`config_type`（YAML/PROPERTIES/ENV）、`limit`。
- `find_dependencies`：`query` 查 Maven/Gradle 依赖；`dep_type`（POM/GRADLE）、`limit`。
- `search_all_projects`：跨项目全文搜索（仅多项目），遵循 `search_code` 的结果结构。

### 文件、测试与度量
- `search_code`：按 `query` 搜索索引中的符号、代码块及工作区文本；默认不区分大小写字面子串；可选 `regex:true`（Java 正则、区分大小写、支持 `(?i)`）、`include`/`exclude`（按文件名/路径过滤，默认排除 target/.git 等）、`offset`/`limit`。返回自己的 `symbols/chunks/matches/by_scope/pagination/mode/scan` 等字段；**分页用它的 `pagination`/`next_offset` 语义，不套用其他列表型工具的整形规则**；结果可能含文档、脚本、生成物或备份副本同名匹配，先看路径再用 include/exclude 限定真实源码。它是本地扫描，不代表运行期行为；引用、调用与死代码判断都要剔除重复类副本。
- `get_file_info`：按 `file_path`（相对项目根）查看文件结构；符号、代码块、调用关系等各列表分别翻页，按需选 `detail`。
- `find_related_tests`：按 `class_name` 找相关测试。
- `complexity_report`、`get_code_metrics`：按 `class_name` 或 `file_path` 看复杂度/度量。
- `detect_dead_code`：**只生成待核查候选，不是死代码裁决，更不是删除清单**。2.6.3 先在核心侧降噪并统计证据：`dead_code[]` 是经过筛选仍未找到正向引用证据的候选，可能仍被框架/运行期动态使用（Bean 生命周期、定时任务、事件监听、路由/消息入口、Jackson/序列化访问器、`@ConfigurationProperties` setter、反射、Lombok/record 合成访问器、注解字符串或文档提及等），只能称“待复核候选”，不得仅凭候选建议删除。**先看 `summary.usage_status` 与 `summary.usage_evidence_complete`（2.6.3 新增）**：`usage_status` 取值 `complete` / `indexing` / `ast_usage_missing` / `ast_usage_version_mismatch` / `ast_usage_pending_files`，只有 `usage_evidence_complete:true`（即 `usage_status:"complete"`）时 `dead_code[]` 才可作为候选展示；`summary` 还带 `ast_usage_version`、`ast_usage_expected_version`（当前 `"1"`）、`ast_usage_pending_files`。**`usage_evidence_complete:false` 时 `dead_code[]` 必为空、原候选全部降级到 `uncertain[]`（`reason:"usage_index_incomplete"`、`confidence:"low"`），响应顶层有 `warning`**：这时不得把 `uncertain` 当死代码候选，不得展示“确定未使用”结论（`dead_code` 为空只是证据不足）；应转述 `warning`，先 `index_status` 查看 `errors`/待重试文件，修复后 `reindex` 再评估。`uncertain[]` 默认折叠/不返回，只有显式 `include_uncertain:true` 才把低置信项带出；用 `uncertain_by_reason` 区分 `ambiguous_usage`（只有歧义引用）、`used_only_by_tests`（仅测试引用）、`annotation_string_mention`（注解文本提及）、`text_mention_only`（仅文本提及）、`self_reference_only`（只有自身引用）、`usage_index_incomplete`（AST 证据不完整导致的降级）等原因，**不要写死原因集合，以当前输出为准**。`summary` 中重点核对 `usages_indexed`（是否已构建新 AST 用法索引；旧索引可能为 false）、`unresolved_usages`（解析失败/无法归属的用法）、`external_usages`（外部/动态用法线索）、`uncertain_total`。存在未解析或外部用法时，更不能把零引用当作“确认未使用”；`basis` 的 `+subtype_dispatch` 仍是启发式。仅在专门清理审计中按需加载，配合小 `limit`/`fields`/分页；先在 `index_status` 确认格式 4、`fresh` 且 `ast_usage_complete:true`（旧格式或 AST 证据不完整先处理），再逐条核对真实源码、入口/框架/动态调用与对外 API，说明不确定性。该工具可能返回多个列表，分别用 `pagination.dead_code` / `pagination.uncertain` 的 `next_offset` 续取。
- `find_circular_deps`：类间循环依赖；可选 `class_name`、`limit`。

## 四、结果使用与排错

- 结果带 `index_notice` 或为过期的：先处理索引，再下“无引用/无调用”的强结论。2.6.3 的 `index_notice`/`notice` 可能说明 `ast_usage_missing`（缺少 AST 用法证据版本）或 `ast_usage_incomplete`（部分 Java 文件 AST 用法提取失败）：这时**引用/死代码证据不完整，空结果与 `detect_dead_code` 的空 `dead_code[]` 都不可信**；先看 `errors`，修复后 `reindex`。`detect_dead_code` 顶层出现 `warning` 或 `summary.usage_evidence_complete:false` 时同样先处理证据完整性。首次为空可换简单名、通配、放宽过滤、核对 `project` 或重建后再试。**compact 截断不等于数据不存在**：`context_truncated:true`/`hint_codes` 表示本次输出被整形，要看全该条时用 `detail:"full"` 或缩小查询；分页 `has_more:true` 表示还有页。
- **WAL 不是数据库损坏**：增量索引后 `storage.walBytes` 非零正常。全量重建会由核心自动执行一次 TRUNCATE checkpoint 并返回回执；需要手动合并可让用户在面板对空闲项目点「合并 WAL」（走核心维护接口，同项目共享锁；忙时返回 409 要稍后重试，不能另起 CLI 写入）。`partial/failed` 的回执要如实转述，索引成功与 WAL 收尾是两件事。WAL 清理只回收日志帧，不缩小主库；主库空闲页要核心深度压缩才释放。不要把 `storage.freeBytesEstimate` 当成磁盘实际可释放字节。
- 报连接/启动/`mcp-manager`：确认插件启用、路径存在、运行时可用（Java 21+ 或兼容原生）、内置 jar 未被隔离。让用户在设置或「代码索引」面板查看状态。配置保存会自动热应用 MCP，无需重启插件；原生模式不传 `javaPath/jarPath`。原生旧版会被拒绝，不要建议用 2.1.1 原生替代。
- `SQLITE_CORRUPT_VTAB` 或数据库 malformed：停止/禁用插件，把对应项目根 `.jindexer/` 下 `index.db`、`index.db-shm`、`index.db-wal` 移到备份，重新启用后重建；不会影响源码。
- 工具调用超时：大项目首次异步索引可等；`toolCallTimeoutMs` 可调大。不要每次查询前都 `reindex`，先看 `index_status`。

### 上下文成本与真实项目降噪

- **按任务只加载必要工具**：定位/修 Bug 通常先 `index_status → find_symbol/get_file_info → find_references → search_code`；排查配置再按需加 `trace_config_key`、`find_config_bindings`、`search_config`；只有大型架构/清理审计才加载 `detect_dead_code`、`complexity_report`、`find_circular_deps` 等重型工具。
- **小步查询**：先窄后宽，设置 `filter`、小 `limit`（如 10–20）、`include/exclude` 与分页；需要完整证据时才 `detail:"full"`，列表只需少数字段时用 `fields`。结果很大且落盘到临时文件时，用脚本只抽取所需字段/行并截断，不要把整份结果读回上下文；同一事实不要跨工具重复全文扫描。
- **高噪仓库先缩小索引范围**：可建议用户在项目根的可选核心配置 `.jindexer/config.yaml` 中调整 `include_patterns` / `exclude_patterns`。例如确认不需要后排除旧备份/示例文档目录（如 `**/innerdoc/**`、`**/docs/**`）、构建与依赖目录，Java 项目保留 `**/*.java` 及需要的配置/构建文件。这是 JCodeIndex 核心级本地设置，本插件不会自动创建或修改；先确认排除不会丢失要查的源码/配置，再从「代码索引」重建并比较文件数与引用质量。注意调整范围会改变范围指纹，核心可能提示 `scope_changed`，需要重建才能恢复 fresh。
