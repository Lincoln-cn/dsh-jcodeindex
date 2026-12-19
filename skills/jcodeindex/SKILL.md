---
name: jcodeindex
description: 使用 JCodeIndex 本地索引理解和导航 Java/Spring 项目：查找符号定义、引用、调用图、接口路由、Bean 依赖、条件 Bean、配置键追踪、相关测试与代码度量。当任务涉及 Java 代码库、跨文件定位调用关系、排查路由或依赖，或需要比纯文本搜索更结构化的结果时使用；工具以 mcp__jcodeindex__ 为前缀。
---
# JCodeIndex 代码索引使用指南

JCodeIndex 是本地 Java 代码索引器，由 `dsh-jcodeindex` 插件以内置 MCP 服务器 `jcodeindex` 的形式提供。运行时优先用 Java 21+（内置 2.5.0 jar）；`runtimeMode`: `auto` / `java` / `native`，GraalVM 原生需 2.2.0+ 的可执行文件（完整新字段建议 2.5.0；官方 2.5.0 原生包未发布时用 Java）。索引来自本地源码解析，不调用大模型。

## 一、先确认工具可用

- 工具名统一以 `mcp__jcodeindex__` 开头；加载后的实际调用名例如 `mcp__jcodeindex__find_symbol`、`mcp__jcodeindex__index_status`。若工具列表里只有 `mcp__jcodeindex__load_tools`，先调用它，参数 `tools` 是**原始工具名数组**，例如 `{"tools":["index_status","reindex","find_symbol","search_symbols"]}`，不要带前缀。加载后在下一轮出现。只加载本次需要的工具，按任务分批（通常 4–8 个），不要一次加载全部索引工具。单项目模式注册 **31** 个原始工具；`list_projects` 与 `search_all_projects` 仅多项目注册（实际还会随核心新增能力增加，数量以工具清单为准；当前多项目共 **33** 个）。
- 若完全看不到 `mcp__jcodeindex__` 工具：插件未启用、没有已启用的工作区、没有可用运行时或核心启动失败。请用户在 DSH 的插件 → JCodeIndex，或直接在左侧「代码索引」面板检查工作区、运行时和服务状态。索引不可用时可退回 `read` / `grep` / shell，但要说明结果不来自 JCodeIndex。

## 一·五、运行时、新鲜度与工作区

- **工作区**：推荐用户在左侧「代码索引」面板添加工作区，或在 DSH 工作区目录右键启用，或在设置卡片勾选；无需手动填写 `projectRoot`。DSH 已登记但尚未跟踪的工作区可在面板里勾选，添加会写入插件 `projects` 并自动提交索引。移除只取消跟踪，不删 `.jindexer`。多项目时绝大多数工具接受 `project`，不传用默认项目。
- **独立面板**：左侧栏「代码索引」展示每个项目真实状态（已就绪/已过期/不可用/未知/索引中/空白/失败）、符号/文件/引用/代码块、上次索引时间、实际阶段、已用时与日志。2.5.0 还展示存储明细（主库、WAL、SHM、物理总占用、空闲页估算）与 WAL 收尾维护记录。只有核心确认新鲜可读的索引计入就绪统计和符号/文件总数；过期/不可用/未知不能当成就绪。面板可在无核心时显示「服务不可用」；核心可回退旧版 CLI 时显示降级说明。任务离开面板继续，同项目已有任务会复用。
- **运行时**：`runtimeMode` 默认 `auto`（先 Java 21+，再兼容原生）；`java`/`native` 只用对应项。`nativePath` 需是可执行且版本 ≥ 2.2.0 的原生 `jindexer`；2.1.1 原生版没有控制面，会被拒绝。上游发布 2.5.0 官方原生资产之前，设置里的下载按钮呈禁用说明，不要声称已下载或可用；优先让用户安装/指定 Java 21+。

## 二、推荐工作顺序

1. **先看新鲜度**：调用 `index_status`，重点看 `state`（`empty`/`stale`/`fresh`/`unknown`）、`detection`（`none`/`legacy`/`mtime`/`git_head`/`scope_changed`/`config_error`/…）、`indexing`、`job`、`notice`、`message` 与符号/文件数。必要时 `health`。`stale` 的 `legacy` 旧格式（`index_format_version` 缺失或 <3）需要一次完整重建；`scope_changed` 表示 `scope_fingerprint` 与 `current_scope_fingerprint` 不一致（包含/排除范围变了），按核心建议重建；`config_error` 先让用户修正项目 `.jindexer/config.yaml` 的范围规则，恢复后范围一致则无需重建。`fresh` 只是结构索引新鲜，不等于运行期事实。
2. **需要更新时调用异步 `reindex`**：返回 `status:"accepted"` 只表示受理；从 `job.job_id` 取任务 ID，用 `index_status(job_id=…)` 轮询嵌套 `job.status`：`queued → running → succeeded | failed`。完成后看 `files_processed`、`symbols_count`、`duration_ms`、`job.maintenance`；失败看 `error`。重复调用会复用进行中任务，不要并发重复提交。多项目指定 `project`。刚添加的新项目通常已自动提交，先查 `index_status`，不要立刻重复触发；已有新鲜数据直接查询，无需每次重建。
3. **按任务选工具**：见速查。若普通查询返回 `index_notice`，先读其 `state/indexing/message`：可能旧格式、过期或后台索引中，这时结果可能不完整，应等待/重建后再确认；**空结果不能证明没有引用或调用**。
4. **交叉核对并读源码**：结构结果只是线索，不替代 `read` 或文本搜索。结合 `index_status` 返回的源码版本/时间、查询结果的 `index_notice`、`coverage` 与 `match_mode` 判断证据强度；修改代码或下结论前看真实相关行。**空引用/空调用只能说明索引里没找到，不能证明不存在。** 同一会话复用已确认的结论，避免重复全量扫描。

## 三、工具速查（原始名 → 用途与关键参数）

> 实际参数/可选值以本轮工具 JSON Schema 为准。

### 项目与索引
- `list_projects`：列出项目（仅多项目）。
- `list_modules`：列出模块/子模块。
- `health`：服务存活、版本、运行时与各项目统计（2.5.0 的 `project_stats[]` 含 `storage` 与 `maintenance`）。
- `index_status`：新鲜度、范围、存储与统计；参数 `job_id`、`project`。返回 `state/detection/indexing/job/index_notice?/notice/health`，以及 `scope_fingerprint/current_scope_fingerprint`、`storage`、`maintenance`、`index_format_version` 等。
- `reindex`：**异步**提交/复用后台重建任务；参数仅多项目 `project`。按上文用 `index_status` 轮询。完成后 `job.maintenance` 可能带自动 WAL 收尾回执（`status:done|partial|failed`、`reclaimedBytes`、`durationMs` 等）。

### 符号、引用与调用
- `search_symbols`：按 `query`（可 `*`）、`kind`、`annotation`、`limit` 查定义。
- `find_symbol`：按名称/通配快速定位，`query`、`limit`。
- `find_references`：谁引用了符号；`symbol_id` 或 `symbol_name`、`limit`。
- `find_usages`：字段在哪些方法中读写；`field_name`（限定名）、`limit`。
- `get_call_graph`：`method_name`（限定名优先）、`direction`（callers/callees/both）、`filter`（all/project/jdk）、`limit`。结果有 `match_mode`（exact/loose_name_only/none）、`coverage.complete=false`、可能 `notice`；名称级近似不等于运行期完整调用链，多态/反射/回调可能漏。
- `find_implementations`：接口实现，`interface_name`、`limit`。
- `find_overrides`：子类覆写，`method_name`、`class_name`、`limit`。
- `get_type_hierarchy`：类型层次，`class_name`、`direction`（up/down/both）、`limit`。
- `find_annotations`：符号上的注解，`symbol_name`。
- `find_by_annotation`：按注解找符号，`annotation_name`、`limit`。

### Java / Spring 配置、Bean 与路由
- `find_api_routes`：查 HTTP 路由；`query`、`http_method`、`limit`。
- `find_route`：按 `http_method` 与 `path` 精确定位处理方法。
- `get_bean_dependencies` / `get_bean_dependents`：按 `bean_name` 查依赖/反向依赖；`limit`。
- `find_bean_sources`：按 `type_name` 查 Bean 定义来源（@Bean 方法、组件类等）。
- `find_config_bindings`：按 `config_prefix` 查绑定；现覆盖 `@ConfigurationProperties` 字段、字段级 `@Value`、`Environment` 字面量读取；`limit`。
- `trace_config_key`（新增）：按 `config_key`（可给完整键或父前缀）追踪 YAML/Properties/.env 定义 + `@ConfigurationProperties` + 字段级 `@Value` + `*env*` 接收者的字面量 `getProperty/getRequiredProperty/containsProperty`；`limit`、`project`。看 `summary`、`bindings`、`config_entries` 与 `coverage`。只覆盖字面量；常量引用、拼接、嵌套占位符、方法参数 @Value、第三方 jar 不提取。
- `find_conditional_beans`：按 `config_overrides`（`key=value,...`）、`filter`、`limit`、`project` 评估 `@ConditionalOnProperty` 候选及 `@Bean`。未给出的属性即使 `matchIfMissing=true` 也一律 `unknown`；`@ConditionalOnBean/MissingBean/Class/Expression`、`@Profile` 等一律 `unknown`。**没有明确假设和 overrides 时不要单独调用它来判 Bean 是否加载**：输出会很大且几乎全是 `unknown`。`present` 只是给定假设下可证满足，`absent` 才是条件矛盾；不要宣称运行时一定加载，最终用实际配置/条件装配源码核对。
- `search_config`：`query` 搜配置；`config_type`（YAML/PROPERTIES/ENV）、`limit`。
- `find_dependencies`：`query` 查 Maven/Gradle 依赖；`dep_type`（POM/GRADLE）、`limit`。
- `search_all_projects`：跨项目全文搜索（仅多项目）。

### 文件、测试与度量
- `search_code`：按 `query` 搜索引中的符号和代码块，默认不区分大小写字面子串；可选 `regex:true`（Java 正则、区分大小写、支持 `(?i)`）、`include`/`exclude`（后端按文件名/路径过滤，默认排除 target/.git 等）、`offset`/`limit`（默认20、上限200）、`project`）。返回 `symbols/chunks/by_scope{production,test}/has_more/next_offset/mode/scan`；它是索引的本地扫描，不代表运行期行为；通配/正则的 highlights 为空。**默认结果可能混入未排除的文档、脚本、生成物或备份/忽略目录里的同名副本**；先看返回路径，再用 `include`/`exclude` 限定真实源码目录；引用、调用与死代码判断都要剔除重复类副本。
- `get_file_info`：按 `file_path`（相对项目根）查看文件符号/调用。
- `find_related_tests`：按 `class_name` 找相关测试。
- `complexity_report`、`get_code_metrics`：按 `class_name` 或 `file_path` 看复杂度/度量。
- `detect_dead_code`：**只生成待核查候选，不是死代码裁决，更不是删除清单**。原始结果可能包含非 Java 文件、生成物/备份副本，以及被框架或运行期调用的方法/字段（Bean 生命周期、定时任务、事件监听、路由/消息入口、Jackson/序列化访问器、`@ConfigurationProperties` setter、反射、Lombok/record 合成访问器等，索引常查不到这些引用）。仅在专门的清理审计中按需加载，配合小 `limit` 和过滤；每个候选都要在真实源码目录全文核对“唯一自身出现”并人工排除入口、框架、动态调用与对外 API。不得仅凭零引用建议删除。
- `find_circular_deps`：类间循环依赖；可选 `class_name`、`limit`。

## 四、结果使用与排错

- 结果带 `index_notice` 或为过期的：先处理索引，再下“无引用/无调用”的强结论。首次为空可换简单名、通配、放宽过滤、核对 `project` 或重建后再试。
- **WAL 不是数据库损坏**：增量索引后 `storage.walBytes` 非零正常。全量重建会由核心自动执行一次 TRUNCATE checkpoint 并返回回执；需要手动合并可让用户在面板对空闲项目点「合并 WAL」（走核心维护接口，同项目共享锁；忙时返回 409 要稍后重试，不能另起 CLI 写入）。`partial/failed` 的回执要如实转述，索引成功与 WAL 收尾是两件事。WAL 清理只回收日志帧，不缩小主库；主库空闲页要核心深度压缩才释放。不要把 `storage.freeBytesEstimate` 当成磁盘实际可释放字节。
- 报连接/启动/`mcp-manager`：确认插件启用、路径存在、运行时可用（Java 21+ 或兼容原生）、内置 jar 未被隔离。让用户在设置或「代码索引」面板查看状态。配置保存会自动热应用 MCP，无需重启插件；原生模式不传 `javaPath/jarPath`。原生旧版会被拒绝，不要建议用 2.1.1 原生替代。
- `SQLITE_CORRUPT_VTAB` 或数据库 malformed：停止/禁用插件，把对应项目根 `.jindexer/` 下 `index.db`、`index.db-shm`、`index.db-wal` 移到备份，重新启用后重建；不会影响源码。
- 工具调用超时：大项目首次异步索引可等；`toolCallTimeoutMs` 可调大。不要每次查询前都 `reindex`，先看 `index_status`。

### 上下文成本与真实项目降噪

- **按任务只加载必要工具**：定位/修 Bug 通常先 `index_status → find_symbol/get_file_info → find_references → search_code`；排查配置再按需加 `trace_config_key`、`find_config_bindings`、`search_config`；只有大型架构/清理审计才加载 `detect_dead_code`、`complexity_report`、`find_circular_deps` 等重型工具。
- **小步查询**：先窄后宽，设置 `filter`、小 `limit`（如 10–20）、`include/exclude` 与分页；需要全项目概览时先看统计/分组计数，再按需展开。结果很大且落盘到临时文件时，用脚本只抽取所需字段/行并截断，不要把整份结果读回上下文；同一事实不要跨工具重复全文扫描。
- **高噪仓库先缩小索引范围**：可建议用户在项目根的可选核心配置 `.jindexer/config.yaml` 中调整 `include_patterns` / `exclude_patterns`。例如确认不需要后排除旧备份/示例文档目录（如 `**/innerdoc/**`、`**/docs/**`）、构建与依赖目录，Java 项目保留 `**/*.java` 及需要的配置/构建文件。这是 JCodeIndex 核心级本地设置，本插件不会自动创建或修改；先确认排除不会丢失要查的源码/配置，再从「代码索引」重建并比较文件数与引用质量。
