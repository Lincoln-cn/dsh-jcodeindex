# dsh-jcodeindex

[English](README.md) · 简体中文

把 [JCodeIndex](https://github.com/Lincoln-cn/JCodeIndexer) 的本地 Java 代码索引能力带进 DeepSeek Harness（DSH）：一个 MCP 服务器（`jcodeindex`）、一份自动注册的使用技能，以及设置卡片与独立的「代码索引」控制面板。

索引与查询都在本机完成，不调用大模型，也不需要账号。**正常使用不联网**。

## 0.8.0 提供什么

- **0.8.0 内置 2.9.0 修复版（无新工具、无新字段）**：仍为 34 个工具（单项目 32 个）、26 个经 OutputShaper 整形的列表工具、索引格式 4，MCP 工具名与 schema、分页/字面量匹配/顶层 JSON-RPC 错误/严格布尔等 2.8.0 语义与索引迁移逻辑均不变。`find_dependencies` 的 `dep_type` 新增 `IVY`：静态解析 `ivy.xml` 与 `build.xml` 内联 Ivy 依赖（`org`/`name`/`rev|revConstraint|version`/`conf`/`classifier`），默认 `include_patterns` 追加 `**/build.xml`、`**/ivy.xml`；**不执行 Ant**，`fileset`/`pathelement`/`file` 依赖不计入，Ant 多模块构建不自动发现；`scope` 按 `conf=` 值启发式推断（`test`→`test`、`provided`/`system`→`provided`、`runtime`→`runtime`、其余→`compile`），`ivy.xml` 缺 `org` 时回退 `<info organisation>`；根存在清单或索引中已有 IVY 依赖时响应附带 `notice` 说明静态解析限制（旧库首次打开会自动迁移 `dependencies` 表 CHECK 约束，无需手工操作）。配置解析修正：YAML `config_entries[].line` 精确指向每个嵌套叶子键自身行号（同名叶子不再串行）；`.properties` 支持 `=`/`:`/空白分隔、`#`/`!` 注释、奇数尾部反斜杠续行（行号取逻辑行起始行）、`\uXXXX` 等转义与 UTF-8 BOM（值后的 `#` 仍属于值）；`.env` 剥离小写 `export ` 前缀、未加引号值的行内注释只从前有空白的 `#` 开始（保留 URL 片段、`COLOR=#fff` 与引号内 `#`）、空值得到 `""`。从 2.8.0 升级无需强制重建（格式 4 不变）；要让新增的 `build.xml`/`ivy.xml` 产生 IVY 依赖行，重新索引这些文件即可，全量 `reindex` 最稳妥。
- **延续自 0.7.7 的 2.8.0 修复版语义（无新工具、无新字段）**：仍为 34 个工具（单项目 32 个）、26 个经 OutputShaper 整形的列表工具、索引格式 4，MCP 工具 schema、配置项与索引迁移逻辑均不变。`find_dependencies` 只报告 Maven 项目**自身直接声明**的依赖，不再包含 `dependencyManagement`、POM 的 `<build><plugins>` 依赖、profile 依赖或 `<exclusions>` 里的条目；Gradle 解析修正旧式命名参数（如 `implementation group: 'g', name: 'a', version: 'v'`）、真实作用域映射（`runtimeOnly`→`runtime`、`compileOnly`→`provided`、`testImplementation`→`test` 等）与 `gradle.properties` 点号变量。`search_config` 与 `find_dependencies` 现在按 `limit`/`offset`/`next_offset` 真实分页，`total` 是真正的 `COUNT(*)`；`query` 中的 `%`、`_`、`\` 按**字面量**匹配（`find_dependencies` 的 `query:"*"` 仍表示全部）。`search_config` 的 `content` 是整份文件原文：同一文件任一命中都会返回该文件的全部配置条目，按 `key` 定位更精确。非法参数（如 `limit:0`、`dep_type:"NPM"`）现在由 MCP 返回 JSON-RPC 顶层 `error` 对象（读 `error.message`），不再是 `result.isError`；YAML 未加引号的整数 `1`/`0`（裸写 1/0）在布尔位会被严格拒绝（`config_error`），旧版平铺配置别名可与同一小节共存。
- **随包 JCodeIndex 2.9.0 核心，并保留证据驱动的专项审计**：`vendor/java-code-indexer-2.9.0.jar`，Java 21+ 直接运行。MCP 服务器同时托管**唯一**的索引调度器；启动参数 `--no-auto-index-on-start` 避免插件另起进程，MCP `reindex` 与面板共享同一个后台任务表。工具数量现为**单项目 32 个、多项目 34 个**：2.7.0 新增 **`audit_config_tree`**（全量配置树审计：未绑定配置键、已绑定但未被读取的 `@ConfigurationProperties` 字段），核心还会自动向列表工具注入公共输出参数（经 OutputShaper 整形的工具 25→26 个）。随包 `jcodeindex` 技能继续使用“索引闸门 → 候选分层 → 读写不对称 → 四类反查”的审计方法，并改为消费 2.7.0 的真实输出：原生 `framework_usage[]`/`read_write_asymmetry[]` 列表、逐候选 `confidence_reason`/`verify_commands`、`evidence.prod_refs`/`evidence.test_refs`/`evidence.last_test` 与 `audit_config_tree`。
- **更完整的死代码证据（2.7.0 `detect_dead_code`）**：`framework_usage[]` 与 `read_write_asymmetry[]` **始终返回**（没有 `include_framework_usage`/`include_read_write_asymmetry` 参数，只有 `uncertain[]` 受 `include_uncertain` 控制折叠）。`framework_usage[]` 是框架/反射使用的**正向归类**（`confidence:"high"`，如 Logback 反射 setter、注入字段、record/Jackson/Lombok/persistence 访问器、配置绑定），**不是死代码候选**；`read_write_asymmetry[]` 列出“读取侧有生产调用、写入侧生产调用为 0”的类（`confidence:"medium"`，启发式）。`summary` 新增 `framework_usage_total`、`framework_usage_by_reason`、`read_write_asymmetry_total`。`dead_code`/`uncertain`/`framework_usage` 每项新增 `confidence_reason` 与 `verify_commands`，其 `evidence` 新增 `prod_refs`（= `exact_usages + ambiguous_usages`）、`test_refs`（= `test_usages`）与 `last_test`（第一条测试文件 `"file:line"` 或 `null`）。新增 `export:true`：把完整未截断报告写到 `<root>/.jindexer/exports/dead-code-<时间戳>.json`，顶层 `export: {file, relative_path, bytes, lists, hint}`（失败为 `{error:"export_failed: …"}`）。
- **新鲜度开始跟踪工作区（2.7.0）**：`index_status`/`health` 新增 `index_worktree_digest`、`current_worktree_digest`、`indexed_worktree_dirty_files`、`current_worktree_dirty_files`。同一 `HEAD` 下脏文件摘要变化时项目为 `state:"stale"`、`detection:"worktree_changed"`；记录的提交与当前 `HEAD` 不一致时仍为 `stale`（`git_head`/`git_commit_and_mtime`）。非 git 项目或空索引中这些字段为 `null`/省略。核心在带顶层 `project` 的普通查询结果顶层附带 `index_commit_line`（如 `索引对应提交 abc1234 vs 当前 HEAD abc1234`），这是说明文字，不要解析；面板在就绪信息区展示它，并按 `worktree_changed` 解释建索引时与当前的脏文件数差异。
- **默认索引范围收窄（2.7.0）**：`index_non_java_sources` 默认改为 `false`，默认不再索引 Kotlin/Scala/Shell，只索引 `.java`、配置文件（`.yml/.yaml/.properties/.env`）与 `pom.xml`/`build.gradle(.kts)`。`respect_gitignore: true`（默认）时 `ProjectScope` 默认追加排除 `**/innerdoc/**`、`**/tmp/**`、`**/temp/**`、`**/.tmp/**`；`respect_gitignore: false` 时这些默认排除不生效。`search_code` 的工作区文本扫描不受来源类型限制。已有索引需完整 `reindex` 一次才会清理之前入库的被排除文件并写入新的工作区摘要元数据；索引格式仍为 4，无新表、无迁移。
- **更适合模型的输出与证据**：核心提供 `detail:"compact"` 默认截断、`hint_codes`、`context_truncated` 与 `detail:"full"` 完整值；列表型工具支持 `offset/limit/fields/max_result_bytes`，多列表工具按 `pagination.<list>.next_offset` 分列表续页。`find_references` 提供 `evidence_mode:symbol_usages`、`resolution:exact|ambiguous` 与 `basis`（`+subtype_dispatch` 为启发式）；`detect_dead_code` 区分经过筛选的 `dead_code[]` 候选与默认折叠的 `uncertain[]`（`include_uncertain:true`），并报告 `unresolved_usages/external_usages`。随包技能按这些语义及静态候选的证据边界编写。
- **新鲜度与范围指纹**：核心以 `state` / `detection` 报告 `fresh`（已确认新鲜）、`stale`（`mtime`/`git_head` 等检测到源码变动、`scope_changed` 范围变化、2.7.0 的 `worktree_changed`、`legacy` 旧格式、`corrupt` 等）与 `unknown`（如 `config_error`）。面板只把**新鲜且可读**的索引计入「已就绪」及符号/文件总数；卡片展示 `scope_fingerprint` / `current_scope_fingerprint` 对应的范围变化与核心给出的具体原因。旧格式需完整重建；`config_error` 先修正包含/排除配置，恢复后范围未变无需重建。2.6.3 起的 `stale` 原因 `ast_usage_missing` 与 `ast_usage_incomplete`：AST 用法证据缺失、版本不匹配或不完整时，卡片显示「AST 证据不完整」，项目不计入就绪，且此时的空引用结果与死代码结论不可信。
- **存储明细与 WAL 维护**：卡片展示核心实测的主库、`-wal`、`-shm` 与物理总占用，以及主库空闲页估算。WAL 待合并量非零是增量写入的正常现象；重建/全量索引完成后核心自动做一次 `TRUNCATE` checkpoint，并回传实际回收字节、状态、耗时与日志帧数。也可在空闲项目上点「合并 WAL」手动触发同一核心维护（不删除文件、不缩小主库；主库空间需核心执行深度压缩才释放）。
- **独立的左侧栏「代码索引」面板**：默认固定在 DSH 导航栏，可用 DSH 自带功能取消固定。整页展示运行时、新鲜度、存储、真实任务阶段与日志；可添加/移除 DSH 工作区、后台重建、合并 WAL。页面自带纵向滚动区，项目较多或展开日志后仍能滚到全部卡片与页脚。运行中每 1.5 秒自动轮询真实阶段与维护状态；启动尚未就绪或短暂超时会自动恢复，不把历史磁盘统计当作实时新鲜数据。
- **清晰的降级与实时进度**：不伪造百分比；显示核心给出的真实阶段、已处理/总数、已用时、日志。控制面不可达时提示具体原因，只显示明确标注的历史统计。认证/应用错误（含 `409 project_busy`）不会回退去并行启动 CLI；仅缺少兼容控制面的旧核心才允许显式旧版回退。离开页面后后台任务继续，同项目已有任务会复用。
- **保留完整插件能力**：随包 `jcodeindex` 技能加载时同时提供 DSH 要求的正文与 `source: "runtime"`、结果边界与省上下文指南、工作区右键菜单（JCodeIndex 品牌图标）、设置卡片、多项目、新加入工作区自动索引、中英文界面与设置热应用。移除只取消跟踪，不删除源码或 `.jindexer`。

## 环境要求

| 项 | 要求 |
| --- | --- |
| DSH | Desktop 0.3.0-rc.4 及以上（本插件在该版本实测） |
| Java | 内置 2.9.0 jar 需要 Java 21+。`JAVA_HOME` 指向旧版本时，可在设置卡片填写 `javaPath` |
| GraalVM 原生版（可选） | 需要 **2.2.0+** 的原生 `jindexer`（完整新证据契约需要 2.6.3+，2.7.0 新增的工具/字段需要 2.7.0+），可在高级设置 `nativePath` 手工指定。上游 v2.9.0 Release 已发布原生归档，但**本插件版本尚未接入并验证这些可执行文件**，因此设置里的托管在线下载仍呈禁用说明，插件不会下载冒充；已有 Java 21+ 即完整可用 |
| OS | Windows 实测；其他平台的单元测试覆盖路径/运行时逻辑，但未在真实 DSH Desktop 验证 |

## 安装与更新

- **插件市场**：搜索 **JCodeIndex**（`dsh-jcodeindex`）；收录/升级状态以市场为准。
- **本地目录/源码**：[Lincoln-cn/dsh-jcodeindex](https://github.com/Lincoln-cn/dsh-jcodeindex)。在 DSH 插件管理添加本地目录或安装 GitHub Release 的 tarball。

安装后启用插件。更新/重载 Host 后，如页面仍是旧界面，按一次 DSH 右上角刷新按钮（或 `Ctrl+R`）让浏览器端重新加载插件模块；正在运行的对话不受影响。

## 配置

DSH → 插件 → **JCodeIndex**。「项目与索引设置」卡片支持：

- **索引范围 / 工作区**：卡片列出 DSH 已注册的工作区，勾选后写入本插件的 `projects` 并热应用。新出现或根变化的项目会自动提交后台索引（现在由核心调度）；启动/重载时已有的非空索引不会仅因重载被全量重建。取消勾选/移除只取消跟踪。
- **运行时**：`runtimeMode = auto | java | native`；显示 Java 21+ 探测结果及原生版状态。`nativePath` 仅接受可正常执行且版本 ≥ 2.2.0 的原生程序。
- **工具加载方式**：按需加载（推荐）或全部加载。当前版本下单项目有 32 个工具，多项目有 34 个；2.7.0 新增 `audit_config_tree`（2.8.0、2.9.0 数量不变）。
- **高级设置**：`javaPath`、`nativePath`、`jarPath`、启动/调用超时、`env` 等。
- **草稿与校验**：修改暂存草稿，逐项校验，保存才写入；revision 冲突时提示重载，不静默覆盖。

| 字段 | 类型 | 默认 | 说明 |
| --- | --- | --- | --- |
| `projectRoot` | string | `""` | 单项目根目录；索引在其 `.jindexer/` 下 |
| `projects` | `[{name,root}]` | `[]` | 多项目；非空优先于 `projectRoot`；每个项目仍使用自己的 `<root>/.jindexer/` 存索引 |
| `runtimeMode` | `"auto" \| "java" \| "native"` | `"auto"` | 自动先试 Java 21+，否则兼容的原生版；`java`/`native` 只试对应项 |
| `javaPath` | string | `""` | 首选 Java 可执行文件；填写后是严格候选，不合格不回退；留空才依次看 `JCODEINDEX_JAVA`、`JAVA_HOME`、`PATH` |
| `nativePath` | string | `""` | 已有的 JCodeIndex 2.2.0+ GraalVM 原生可执行文件；旧版无控制面会被拒绝 |
| `jarPath` | string | `""` | 覆盖内置核心 jar；留空使用随包 2.9.0。自定义核心最低兼容 2.2.0 控制面；存储详情、范围指纹和 WAL 维护需要 2.5.0+，新证据契约与索引格式 4 需要 2.6.3+，`audit_config_tree`/`framework_usage`/`read_write_asymmetry`/`index_commit_line` 与工作区摘要字段需要 2.7.0+ |
| `toolLoading` | `"on-demand" \| "eager"` | `"on-demand"` | 按需经 `mcp__jcodeindex__load_tools` 加载，或启动即全部可见 |
| `startupTimeoutMs` | number | `60000` | MCP 启动超时（1000–300000） |
| `toolCallTimeoutMs` | number | `600000` | 单次 MCP 工具调用超时（1000–3600000） |
| `env` | `Record<string,string>` | `{}` | 给核心进程的额外环境变量，不写入插件文件 |

项目解析顺序：`projects` → `projectRoot` → 环境变量 `JCODEINDEX_PROJECT_ROOT` → 回退文件 `%DSH_HOME%/jcodeindex/config.json`。均无可用配置时插件注册技能但不启动 MCP；可在面板或设置中添加工作区。

## 使用

对助手说「用 JCodeIndex 查 `OrderService` 的调用链」「哪些配置键绑定到 `PaymentProperties`」「改这个 Bean 前哪些调用方受影响」即可。工具前缀为 `mcp__jcodeindex__`；按需模式下先调用 `mcp__jcodeindex__load_tools({tools:[原始名...]})`。完整速查见 [SKILL.md](skills/jcodeindex/SKILL.md)。

### 2.9.0 行为修复（与 2.8.0 契约一致，无新工具或字段）

- **新增 Ant/Ivy 静态依赖**：`find_dependencies` 的 `dep_type` 取值扩为 `POM` | `GRADLE` | `IVY`。`IVY` 来自 `ivy.xml` 与 `build.xml` 内联 Ivy `<dependency org/name/rev|revConstraint|version/conf/classifier>` 的静态属性解析；**不执行 Ant**，`fileset`/`pathelement`/`file` 依赖不计入，Ant 多模块构建不自动发现（仅扫描根内模块）。`scope` 按 `conf=` 启发式推断：`test`→`test`、`provided`/`system`→`provided`、`runtime`→`runtime`、其余→`compile`；`ivy.xml` 缺 `org` 时回退 `<info organisation>`。根存在 `build.xml`/`ivy.xml` 或索引已有 IVY 依赖时响应新增 `notice` 字段说明上述限制；根 `build.xml` 仅有 `<dependency file="…">` 时也会提示且 `total` 可为 0，属预期。默认 `include_patterns` 追加 `**/build.xml`、`**/ivy.xml`；`dependencies` 表的 CHECK 约束在旧库首次打开时自动迁移，无需手工操作。
- **配置解析修复**：YAML `config_entries[].line` 现在精确指向每个嵌套叶子键自身的位置（此前同名叶子键可能串行）；`.properties` 支持 `=`/`:`/空白分隔、`#`/`!` 注释、奇数尾部反斜杠续行（行号取逻辑行起始行）、`\uXXXX` 等转义与转义分隔符、UTF-8 BOM（值后的 `#` 仍属于值，Java Properties 无行内注释）；`.env` 剥离小写 `export ` 前缀，未加引号值的行内注释仅在前有空白的 `#` 开始（保留 `https://…/#frag`、`COLOR=#fff` 与引号内 `#`），空值得到 `""`、未闭合引号行为确定。
- **兼容性**：索引格式仍为 4，已有索引无需因本版本强制重建（从 2.8.0 升级到 2.9.0 可直接使用）；新增的 `build.xml`/`ivy.xml` 只有重新索引后才会出现 IVY 依赖行（全量 `reindex` 最稳妥）。`search_config`/`find_dependencies` 的 `query` 字面量匹配、`limit`/`offset`/`total` 与分页行为不变。

### 2.8.0 行为修复（与 2.7.0 契约一致，无新工具或字段）

- **依赖只列直接依赖**：`find_dependencies` 在 Maven 模块上只返回项目自身声明的直接依赖，不再包含 `dependencyManagement`、`<exclusions>`、profile 依赖或 POM `<build><plugins>` 里的依赖；需要它们时请查看 POM 源码。Gradle 依赖仍来自 `build.gradle`/`build.gradle.kts`。
- **Gradle 解析修正**：旧式命名参数（`implementation group: 'g', name: 'a', version: 'v'` 等）可正确识别，作用域按真实配置映射（`runtimeOnly`→`runtime`、`compileOnly`→`provided`、`testImplementation`/`testRuntimeOnly`→`test` 等），`gradle.properties` 里的点号变量可解析；无法静态求值的动态版本仍按实际返回（可能缺版本）。
- **`search_config` 与 `find_dependencies` 真实分页**：两者接受 `limit`/`offset`，`total` 为真正的 `COUNT(*)`，并返回 `returned`/`has_more`/`next_offset`（有更多时）。`query` 按**字面量**匹配：`%`、`_`、`\` 不是 SQL 通配符；`find_dependencies` 的 `query:"*"` 仍表示全部。`search_config` 的 `content` 是整份文件原文，同一文件任一命中都会返回该文件的所有配置条目——按 `key` 过滤更精确，并用 `next_offset` 翻页。
- **非法参数返回 JSON-RPC 顶层 error**：核心现在返回 `{"jsonrpc":"2.0","id":…,"error":{"code":…,"message":"…参数无效…"}}`，而不是带 `isError:true` 的成功结果。MCP 客户端（包括 DSH）直接呈现 `error.message`；请读取该消息修正参数（例如非正的 `limit`，或 `find_dependencies` 的 `dep_type:"NPM"`），不要原样重试，也不要去 `content[].text` 里找这类错误。
- **YAML 布尔更严格**：布尔项里未加引号的整数 `1`/`0`（unquoted，例如 `index_non_java_sources: 1`）现在会被直接拒绝并报告 `config_error`，不再强制转换；请写 `true`/`false`，确需字符串时加引号。旧版平铺配置别名仍可与同一小节共存。

### 2.7.0 的调用约定（保留 2.6.x 语义）

- `reindex` 是**异步**的：返回 `status:"accepted"` 与 `job.job_id`；随后用 `index_status({job_id})` 轮询，看嵌套 `job.status` 从 `queued → running → succeeded | failed`。不要仅凭顶层 accepted 判断完成，也无需重复调用 `reindex`（同项目已有任务会复用）。结束的任务还报告 `warnings`（如非 Java 解析器告警）、`errors`（2.6.3 起包含 Java 解析错误 `<相对路径>: <错误>`）与 `ast_usage_pending_files`（AST 用法提取失败、下次增量索引会重试的 Java 文件）。**`status:"succeeded"` 但带 `warnings`、解析错误或待重试文件时任务并未失败**，面板保留成功态并展示明细；不过 `ast_usage_pending_files` 非空仍表示 AST 证据不完整。
- 查询前看 `index_status.state/detection/indexing`。普通查询结果若带 `index_notice`（见下方状态说明），要先提示结果可能不完整，不能把空结果当“没有引用/没有调用”。`fresh` 也不代表运行期事实，最终仍需读源码与运行时验证。**2.7.0** 新增 `detection:"worktree_changed"`（同一 `HEAD`、脏文件摘要变化）与 `index_worktree_digest`/`current_worktree_digest`/`indexed_worktree_dirty_files`/`current_worktree_dirty_files`；带顶层 `project` 的普通查询结果顶层还附带说明文字 `index_commit_line`。`health` 的这些字段与 `index_commit_line` 位于 `health.project_stats[]`/`health.index_notice` 内，顶层没有；非 git 项目或空索引省略或为 `null`。在 git 工作区中 `index_status` 顶层返回这四个字段与 `index_commit_line`。
- **索引格式现在是 4**：`state=stale` 的 `detection=legacy` 表示 `index_format_version` 缺失或低于 4（从旧核心升级且尚未重建的格式 3 即属此类），需要一次完整重建；只做增量索引不会补写新的 AST `symbol_usages` 表。插件启动采用 `--no-auto-index-on-start`，不会在升级后静默重建所有项目，请在面板逐个项目点「重建索引」。`scope_changed` 表示包含/排除范围指纹与建索引时不同；`git_head`、`mtime`、`git_commit_and_mtime` 等表示源码变化，重建更新。`unknown/config_error` 先修正范围配置。所有原因以核心报告为准。
- **AST 用法证据本身也可能过期或不完整（2.6.3）**：`index_status`（以及同源的 `/v1/overview` 项目项）新增 `ast_usage_version`、`ast_usage_expected_version`（当前期望 `"1"`）、`ast_usage_complete`、`ast_usage_pending_files`（数量，未知为 `null`）与 `ast_usage_pending_sample`（待重试文件样例）；`health.project_stats[]` 与 `list_projects` 项目条目附带其中 `ast_usage_version`、`ast_usage_complete`、`ast_usage_pending_files` 三项（随包 2.6.3 实际输出，不含期望版本与样例字段）。`state:"stale"` 且 `detection:"ast_usage_missing"` 表示版本缺失或不匹配；`detection:"ast_usage_incomplete"` 表示上次索引有 Java 文件的 AST 用法提取失败，后续增量索引会定向重试这些文件。`ast_usage_complete` 为 false 时，**引用结果与死代码结论不可信，空引用不能证明没有引用**；应查看 `errors`、修复解析问题后 `reindex`，完整重建是可靠的兜底。2.6.0–2.6.2 写出的旧库即使有失败文件也没有失败清单，首次升级不会自动发现，建议对这类旧项目做一次完整重建。
- **统一输出整形与分页**：列表工具默认 `detail:"compact"`，较长 `context/content`（约 160 字符）可能截断并带 `context_truncated:true`/`hint_codes`；需要完整证据时传 `detail:"full"`，只需部分字段可传 `fields`。统一分页字段为 `offset/limit/total/returned/has_more/next_offset/stop_reason`；多列表工具（调用图、死代码的 `dead_code`/`uncertain`/`framework_usage`/`read_write_asymmetry`、`audit_config_tree` 的 `unbound_config_keys`/`bound_but_unread_fields`、配置追踪、文件信息、类型层次）必须分别使用 `pagination.<list>.next_offset` 翻页。2.7.0 起核心自动向列表工具注入这些公共输出参数（经 OutputShaper 整形的工具 25→26 个）；`audit_config_tree` 的专属参数只有可选的 `project`（默认每页 50、最大 200），没有 `export` 或过滤参数。`search_code` 保持自己的匹配与分页结构，不套用其他列表工具规则。**2.8.0**：`search_config` 与 `find_dependencies` 改为真实分页（`total` 为真正的 `COUNT(*)`，有更多时返回 `has_more`/`next_offset`），`query` 中的 `%`/`_`/`\` 按字面量匹配（`find_dependencies` 可用 `query:"*"` 表示全部）；`search_config` 的 `content` 是整份文件原文，请按 `key` 定位。核心根级 `max_result_bytes`（1024–524288，默认 32768）可由项目 `.jindexer/config.yaml` 调整；插件设置卡片未暴露该高级项。
- **引用证据看模式与 resolution**：`find_references` 返回的 `evidence_mode=symbol_usages` 是新 AST 证据；旧回退为 `code_references`。新证据逐条看 `resolution`：`exact` 可作正向引用证据，`ambiguous` 只能表述为“可能相关/需查源码”。`basis` 作不透明字符串处理，带 `+subtype_dispatch` 后缀表示类型层次推断的子类重写分派候选，是启发式而非确定运行期绑定。同名重载会混在一起，精确查某重载先用 `find_symbol` 取 `symbol_id`。
- **死代码只是校准后的待复核候选**：`detect_dead_code` 的 `dead_code[]` 不等于确认可删；`uncertain[]` 默认折叠，需要 `include_uncertain:true`，并按 `uncertain_by_reason` 区分 `ambiguous_usage`、`used_only_by_tests`、`annotation_string_mention`、`text_mention_only`、`self_reference_only` 等低置信原因（以实际输出为准）。`summary.usages_indexed` 说明新证据是否已建立；`unresolved_usages`、`external_usages` 非零时尤其不能宣称“确认未使用”。旧格式索引必须先完整重建再看结论。**2.6.3 新增证据门槛**：`summary.usage_status` 为 `complete`、`indexing`、`ast_usage_missing`、`ast_usage_version_mismatch`、`ast_usage_pending_files` 之一；只有 `complete` 时 `summary.usage_evidence_complete` 为 true，`summary.ast_usage_version`、`ast_usage_expected_version`、`ast_usage_pending_files` 说明原因。证据不完整时核心返回空的 `dead_code[]`，把所有原候选降级到 `uncertain[]`（`reason:"usage_index_incomplete"`，默认仍折叠），并在顶层附带 `warning`。绝不能把这些 `uncertain` 项当作死代码候选或宣称“确认未使用”；先修复索引。插件在此时展示证据不完整告警、不显示“没有死代码”的结论，并把 `uncertain` 与候选分开呈现。
- **2.7.0 为 `detect_dead_code` 增加正向证据、读写不对称与导出**：`framework_usage[]`（`category:"framework_or_reflective_usage"`、`confidence:"high"`，原因如 `logback_reflection_setter`、`injected_field`、`record_accessor`、`jackson_accessor`、`lombok_generated_accessor`、`configuration_binding_accessor`、`persistence_accessor`）是**已有的框架/反射使用，永远不是死代码候选**；`read_write_asymmetry[]`（`class_name`、`qualified_name`、`file`、`line`、`category:"read_write_asymmetry"`、`confidence:"medium"`、`reason:"read_paths_called_but_write_paths_uncalled"`、`confidence_reason`、`write_prod_calls`/`read_prod_calls`、`write_test_calls`/`read_test_calls`、`write_methods[]`/`read_methods[]`（含 `name`/`qualified_name`/`line`/`method_kind`/`prod_calls`/`test_calls`/`prod_call_locations`）与 `verify_commands`）列出“读取侧有生产 `EXACT` AST 调用、写入侧为零”的类——`medium` 启发式，**没有 `name`/`evidence`/`prod_refs`/`test_refs` 字段**，只统计精确解析、非自调用的生产 `CALL`。两个数组始终返回，分别在 `pagination.framework_usage`/`pagination.read_write_asymmetry` 下分页；**没有** `include_framework_usage`/`include_read_write_asymmetry` 参数（传入会被忽略，不要在提示或 UI 中暴露这两个不存在的开关）。`summary` 新增 `framework_usage_total`、`framework_usage_by_reason` 与 `read_write_asymmetry_total`。`dead_code[]`/`uncertain[]`/`framework_usage[]` 每项的 `evidence` 新增 `prod_refs`（= `exact_usages + ambiguous_usages`）、`test_refs`（= `test_usages`）与 `last_test`（第一条测试文件路径的 `"file:line"` 字符串或 `null`，不是对象）；项顶层新增 `confidence_reason`（中文说明文案，不是枚举码，不要与 `reason` 混用）与 `verify_commands`（两条 `git grep -n -F` 命令）。`used_only_by_tests` 展示为 `evidence.prod_refs: 0`、`evidence.test_refs: N`、`evidence.last_test`；顶层没有 `prod_refs`。`export:true` 把完整未截断报告写到 `<root>/.jindexer/exports/dead-code-<yyyyMMdd-HHmmss-SSS>.json`，并在顶层增加 `export: {file, relative_path, bytes, lists, hint}`：`file` 是绝对路径，`lists` 是四个全量列表（`dead_code`/`uncertain`/`framework_usage`/`read_write_asymmetry`）在文件中的条数，文件内容不受 `include_*`/`limit`/`max_result_bytes` 影响（未展开的 `uncertain` 也会导出）。导出失败为 `{error:"export_failed: …"}`，要如实转述，不能当成空结果。2.7.0 的 `notice` 文案略有调整，不要依赖精确文本匹配。
- **2.7.0 新工具 `audit_config_tree`（全量配置树，静态 medium 候选）**：返回两个列表——`unbound_config_keys[]`（`key`、`normalized_key`、`value`、`config_type` 取 `YAML`/`PROPERTIES`/`ENV`、`file`、`line`、`occurrences`、`locations` 最多 10 个 `file:line`、`confidence:"medium"`、`reason:"no_static_binding_consumer"`、`confidence_reason`、`verify_commands`）与 `bound_but_unread_fields[]`（`config_key`、`normalized_key`、`field_name`、`binding_type`、`owner_class`、`owner_qualified_name`、`file`、`line`、`getter_names`、`field_prod_reads`、`getter_prod_calls`、`confidence:"medium"`、`reason:"bound_but_no_getter_or_field_read"`、`confidence_reason`、`verify_commands`）——以及 `summary`（`distinct_config_keys`、`bindings_total`、`configuration_properties_fields`、`unbound_config_keys_total`、`unbound_config_keys_returned`、`bound_but_unread_fields_total`、`bound_but_unread_fields_returned`）、`coverage`、`notice`。它弥补了 `trace_config_key` 只能追踪已知键、发现不了未绑定 YAML 键和未消费 getter 的缺口。所有条目都是静态 `medium` 候选；`coverage` 的限制包括不覆盖 Binder/整体 Map/List 绑定、构造器绑定、SpEL、反射、未索引模块等，**不得标成“确定未使用”**。
- **2.7.0 默认索引范围变化**：`index_non_java_sources` 默认 `false`，只索引 `.java`、配置（`.yml/.yaml/.properties/.env`）与 `pom.xml`/`build.gradle`/`build.gradle.kts`（2.9.0 起默认 `include_patterns` 还含用于 Ant/Ivy 静态依赖解析的 `**/build.xml`、`**/ivy.xml`），不再索引 Kotlin/Scala/Shell，需要时在项目 `.jindexer/config.yaml` 设 `true`。`respect_gitignore: true`（默认）时 `ProjectScope` 默认追加排除 `**/innerdoc/**`、`**/tmp/**`、`**/temp/**`、`**/.tmp/**`；`respect_gitignore: false` 时这些默认排除不生效。已有索引需完整 `reindex` 才会清理之前已入库的被排除文件；`search_code` 的工作区文本扫描不受来源类型限制。
- 新增只读展示字段：`index_status`、`/v1/overview` 的项目项与 `health.project_stats[]` 含 `storage`（`dbBytes/walBytes/shmBytes/totalBytes/pageSize/pageCount/freelistPages/freeBytesEstimate`）、`maintenance`（`state:idle|checkpointing` 与 `last` 回执）、`scope_fingerprint/current_scope_fingerprint`、`index_format_version`，2.6.3 的 `ast_usage_*` 证据字段（见上；完整五项在 `index_status` / `/v1/overview` 项目项，`health.project_stats[]` 与 `list_projects` 只含版本、完整性、待重试数三项），以及 2.7.0 的 `index_worktree_digest`/`current_worktree_digest`/`indexed_worktree_dirty_files`/`current_worktree_dirty_files` 与说明文字 `index_commit_line`（`index_status` 在 git 工作区顶层；`health` 在 `project_stats[]`/`index_notice` 内；非 git 或空索引省略/为 `null`）。这些是观测值，插件不会写 SQLite。
- 全量重建结束会自动执行 `TRUNCATE` WAL checkpoint 并回传 `job.maintenance` / `index_status.maintenance.last`：`status=done|partial|failed`，`before/after`、`reclaimedBytes`、`logFrames/checkpointedFrames/durationMs/finishedAt/message`、`trigger=auto_reindex|manual`。`partial` 表示 WAL 暂被其他连接占用，索引仍可用，可稍后重试。增量写入不再做阻塞式 TRUNCATE，非零 WAL 属正常。
- 手动 WAL 合并由插件向核心 `POST /v1/maintenance` 发送 `{action:"checkpoint_truncate", project?}`（单项目可省略 project）。它与核心任务共享项目锁：索引中或维护中返回忙，不会启动 CLI 旁路写入。该操作只合并/截断可释放 WAL，不缩小主库、不删除数据库；空闲页空间要核心深度压缩（VACUUM）才释放。
- `find_conditional_beans` 按 `config_overrides` 评估 `@ConditionalOnProperty`（未给属性一律 `unknown`，Bean/missing/class/profile 条件不猜测）；`trace_config_key` 从配置定义追到 `@ConfigurationProperties`、字段级 `@Value` 和环境字面量读取；**2.7.0** 的 `audit_config_tree` 负责全量配置树（未绑定键与已绑定但未读取字段，静态 `medium` 候选，带 `coverage` 限制）。
- `find_config_bindings` 现在覆盖 `@ConfigurationProperties`、字段级 `@Value`、`Environment` 字面量读取；`get_call_graph` 返回 `match_mode` 与 `coverage.complete=false`，名称级近似会明确提示；`search_code` 支持 `regex`、`include`/`exclude`、`offset`/`limit`、生产/测试分组，并标注是本地扫描结果，不代表运行期行为。

## 真实项目里的使用建议

- **先确认索引新鲜，再下结论**：先看 `index_status` 的 `state`、`detection`、`indexing` 及源码版本信息。结构索引是定位线索，不等于运行期事实：最终要读相关源码，并用文本检索交叉核对；空引用、空调用不证明不存在。
- **`detect_dead_code` 只当候选生成器**：2.6.3 已在核心内降噪，但 `dead_code[]` 仍可能包含被 Spring 生命周期、定时/事件/路由入口、Jackson/序列化、`@ConfigurationProperties` setter、反射或 Lombok/record 生成代码使用的成员；`uncertain[]` 还要显式 `include_uncertain:true` 查看低置信原因。零引用/候选/不确定项都不能作为删除依据；先确认索引格式 4、fresh 且 `ast_usage_complete:true`，查看 `summary.usage_status`/`usage_evidence_complete` 与 `usages_indexed/unresolved_usages/external_usages`，再限定真实源码目录逐个人工核查。若 `usage_evidence_complete` 为 false 或顶层带 `warning`，原因为 `usage_index_incomplete` 的 `uncertain` 项代表证据缺失，不是候选；先修复索引再重跑。**2.7.0** 中把始终返回的 `framework_usage[]` 读作正向的框架/反射使用（不是候选），把 `read_write_asymmetry[]` 当作 `medium` 启发式线索——逐条结合 `confidence_reason`、`verify_commands` 与（dead/uncertain/framework 条目的）`evidence.prod_refs`/`test_refs`/`last_test` 核实；需要四个列表的完整报告时用 `export:true`；配置类结论用 `audit_config_tree`，务必阅读 `coverage`，永远不要把静态候选写成“确定未使用”。该工具和复杂度等重型审计只在专门任务按需加载。
- **`find_conditional_beans` 需要明确假设**：不提供 `config_overrides` 时绝大多数结果只是 `unknown` 且返回很大；只在有具体假设时加载并传入 overrides，最终以真实配置与装配源码核对。
- **`get_call_graph` 注意覆盖范围**：先看 `match_mode` 和 `coverage.complete`；名称级近似、多态、反射与回调都可能漏，不把近似结果称为完整调用链。
- **让检索更安静也更完整**：`search_code` 先用返回路径判断是否混入文档/脚本/旧备份，再用 `include`/`exclude` 限定真实源码；其他列表工具默认 compact，需要完整上下文/证据时才 `detail:"full"`，列表项只要少数字段就 `fields`，按 `limit/offset` 与多列表 `pagination.<list>.next_offset` 续取。Java/Spring 定位通常先 `index_status → find_symbol/get_file_info → find_references → search_code`，按任务每次只加载 4–8 个工具。
- **缩小索引范围**：2.7.0 默认已不索引 Kotlin/Scala/Shell（`index_non_java_sources=false`），且 `respect_gitignore: true` 时默认排除 `**/innerdoc/**`、`**/tmp/**`、`**/temp/**`、`**/.tmp/**`。若仓库还含旧文档/重复源码副本，可在项目根自己的 `.jindexer/config.yaml` 进一步用 `include_patterns`/`exclude_patterns`/`index_non_java_sources` 调整（例如确认不需要的 `**/docs/**`；确实需要 Kotlin/Scala/Shell 时才设 `index_non_java_sources: true`）。这是 JCodeIndex 核心的本地配置，插件不会自动生成或修改；先从面板重建，再比较文件数与引用质量。完整操作指南见随包 [SKILL.md](skills/jcodeindex/SKILL.md)。

## 「代码索引」面板

- 顶栏：刷新状态、添加工作区、打开设置。索引进行中或核心正在合并 WAL 时每 1.5 秒自动刷新真实阶段、计数、维护状态与用时；启动时控制面尚未就绪、刚提交任务尚未出现或请求失败时自动重试，恢复后立即用实时数据替换告警，旧核心回退每 2.5 秒刷新任务状态；空闲稳定时只在你点击刷新或执行操作后更新。
- 概览：跟踪项目数、已就绪数、索引中、过期、不可用/未知、已就绪符号/文件总数、WAL 待合并总量、空闲页估算、物理占用（`index.db` + WAL + SHM）。只有核心确认新鲜就绪且可读项目的统计计入就绪符号/文件总数；磁盘占用仍按实际文件汇总。
- 项目卡片：名称、根目录、状态、符号/文件/引用/代码块数、上次索引；显示核心的范围变化/旧格式/配置错误等具体原因、阶段和真实计数。新增存储明细（主库、WAL、SHM、物理总计、空闲页估算）与「空间维护」区：维护状态、最近回执（保留/部分/失败标签、触发方式、实际回收、完成时间、耗时、日志帧/已检查帧、忙碌标记、消息）；无回执的旧核心不显示该区。
- AST 证据（2.6.3）：`ast_usage_complete:false` 的项目（`stale` 且原因为 `ast_usage_missing` / `ast_usage_incomplete`）显示为「AST 证据不完整」而非已就绪，卡片展示期望/实际 `ast_usage_version`、待重试文件数与样例，并提示在带完整 AST 证据的 `reindex` 成功前，空引用与死代码结论不可信；这类项目的统计不计入就绪。
- 工作区新鲜度与提交信息（2.7.0，插件 0.7.6）：就绪信息区展示核心给出的 `index_commit_line`（有则显示）。当 `state:"stale"` 且 `detection:"worktree_changed"` 时，卡片说明脏文件摘要与建索引时不一致（存在未提交/未索引改动，提交或保存后重建），并在核心提供计数时展示 `indexed_worktree_dirty_files` 与 `current_worktree_dirty_files`。非 git 或空项目不显示这些字段；过期项目仍不计入就绪，不会显示为已就绪。
- 任务诊断（2.6.3）：`succeeded` 但带 `warnings`、`errors` 或 `ast_usage_pending_files` 的任务保持成功徽标，并增加警告行（如“完成但有告警 / N 个 AST 文件待重试”）与可折叠明细，列出告警、Java 解析错误与待重试文件。告警不会把任务判为失败；失败任务另外展示错误。
- 操作：开始/重建索引（异步提交）、重试、移除（二次确认，仅取消跟踪）、合并 WAL（核心空闲时才可点）；核心控制面不可用或无兼容原生时禁用并解释原因。若核心不可达但计划仍可用，界面显示降级说明并允许旧版 CLI 显式索引。索引结果若带自动 WAL 维护回执，会单独播报回收结果；`partial/failed` 不掩盖索引成功。
- 添加工作区对话框只列出尚未跟踪的 DSH 工作区；添加后自动提交索引并显示结果。从 2.8.0 升级到核心 2.9.0 无需重建：格式 4 索引、工作区元数据与 32/34 个工具的契约均未变（新增 Ant/Ivy 清单重新索引后才会产生 IVY 依赖行，全量重建最稳妥）。从 2.6.x 升级来的项目仍建议对每个已跟踪项目执行一次完整重建，以写入 2.7.0 的工作区摘要元数据并按新的默认范围清理被排除文件（`innerdoc`/`tmp`/`temp`/`.tmp`、非 Java 源码）；格式 3 的 `legacy` 索引仍按原约定需要完整重建。

## 架构与隐私

```
DSH Host
 ├─ lib/index.js       Host：MCP/skills、同源 /api/jcodeindex/rpc、配置热应用
 ├─ lib/core-client.js 读取 <dataDir>/control.json，经回环 HTTP+Bearer 访问核心
 ├─ lib/runtime.js     Java 21+ 探测；2.2.0+ 原生兼容检查（本版未接入已校验的 2.9.0 托管下载，禁用下载）
 ├─ client.js          设置卡片 + 左侧「代码索引」整页面板 + 右键菜单
 └─ vendor/java-code-indexer-2.9.0.jar
        └─ MCP stdio + 127.0.0.1 随机端口控制面 + 单一索引任务表
```

- 内置核心是 [JCodeIndex v2.9.0 官方 Release](https://github.com/Lincoln-cn/JCodeIndexer/releases/tag/v2.9.0) 的 `java-code-indexer-2.9.0.jar`：**25,650,396** 字节，SHA-256：`820ddb0a6f0147fbd8bacf69c3aa370b302541ad184f8036a64f158d300a5279`，`--version` 输出 `java-code-indexer v2.9.0`，插件内置的就是这份官方发布资产。2.9.0 是修复版：34 个工具（单项目 32 个）、26 个经 OutputShaper 整形的列表工具、索引格式 4、配置项与 MCP 工具 schema 均不变；保留 2.6.3/2.6.4/2.7.0/2.8.0 契约（AST 用法证据状态、范围指纹、存储/WAL 观测、`/v1/maintenance`、输出整形与证据语义、`audit_config_tree`、`framework_usage[]`/`read_write_asymmetry[]` 与 `confidence_reason`/`verify_commands`/export、`index_commit_line` 与工作区摘要、更窄的默认索引范围、Maven 只列直接依赖、Gradle 命名参数/作用域/点号属性、真实分页与字面量匹配、顶层 JSON-RPC 参数错误、严格 YAML 布尔），并新增 Ant/Ivy 静态依赖解析（`dep_type:"IVY"`、`build.xml`/`ivy.xml`、可选 `notice`，不执行 Ant）与配置解析修复（YAML 叶子键精确行号，`.properties`/`.env` 转义、续行、BOM、`export ` 前缀与行内注释）。2.8.0 的格式 4 索引可原地使用、无需重建；重新索引 `build.xml`/`ivy.xml` 即可得到 IVY 依赖行；仅从 2.6.x 升级的项目建议完整重建一次。
- 核心启动时在其顶层数据目录写 `control.json`（回环端口、随机令牌、pid、版本）。插件每次请求都重读，不缓存凭据，不在错误/日志中输出令牌；只接受 `127.0.0.1` 与协议版本 1。旧 2.1.1 核心没有该文件，因此不会新建并行索引进程，只告警并显示不可用/受限的旧版回退。
- 多项目控制文件位于生成的 workspace 目录下的 `.jindexer/`；各项目自己的数据库仍在 `<root>/.jindexer/`。插件读取 SQLite 只用只读连接，不修改数据库。
- DSH 页面经同源 `/api/jcodeindex/rpc` 访问 Host，Host 经本机回环访问核心。需要联网的只有你显式触发的原生包下载；**本版尚未接入并验证上游 2.9.0 原生可执行文件，托管下载保持禁用，当前不会下载**。插件最低兼容已有的 2.2.0+ 原生程序，但完整的新鲜度/存储/WAL 能力建议使用 2.5.0+，格式 4 的 AST 引用证据与死代码新语义需要 2.6.3+，2.7.0 的工具与字段（`audit_config_tree`、`framework_usage`、`read_write_asymmetry`、`index_commit_line`、工作区摘要）需要 2.7.0+；2.1.1 原生程序没有控制面会被拒绝。
- 禁用/卸载插件不会自动删除源码索引、workspace 配置或下载的原生版。不要把密钥写进 `env`。

## 排错

| 现象 | 处理 |
| --- | --- |
| 面板显示「服务不可用」/红色 | 查看提示：核心可能在启动中，稍后点刷新；长期不可用检查 DSH 日志、MCP 是否注册、`javaPath`/`jarPath`。认证失败不会自动回退到 CLI；需刷新页面或重启插件 |
| 卡片是旧样式、没有「代码索引」 | 按 DSH 顶栏刷新按钮重载客户端；Host 更新后浏览器不会凭空更新已加载的 JS |
| 面板显示「已过期 stale」 | 点卡片的「重建索引」；它是异步任务，观察真实阶段与日志，结束后自动刷新统计。格式 3 旧索引会提示 `legacy`，必须完整重建才会写入 AST 用法证据；范围变化 `scope_changed` 也按核心建议重建；配置错误 `config_error` 先修正 `.jindexer/config.yaml` 的范围规则。从 2.8.0 升级到 2.9.0 无需重建（契约与格式不变）；从 2.6.x 升级的项目建议每个项目完整重建一次，以写入 2.7.0 工作区摘要元数据并应用新的默认范围排除 |
| 面板显示已过期且原因为 `worktree_changed`（2.7.0） | 同一 `HEAD` 下工作区脏文件摘要与建索引时不同（对比 `indexed_worktree_dirty_files` 与 `current_worktree_dirty_files`）：提交/保存改动后重建，重建前引用与符号结果可能落后于当前工作区 |
| 面板显示「AST 证据不完整」 | `state:"stale"` 且 `detection` 为 `ast_usage_missing`（版本缺失或不匹配）或 `ast_usage_incomplete`（部分 Java 文件 AST 用法提取失败，见 `ast_usage_pending_files`/`ast_usage_pending_sample`）。查看 `errors`（含 Java 解析错误），修复解析问题后点「重建索引」；增量索引也会定向重试失败文件。从 2.6.0–2.6.2 升级的旧项目没有失败清单，建议完整重建一次。证据不完整时不要依据空引用或死代码结果作结论 |
| `reindex` 成功但显示告警或待重试文件 | 任务没有失败：展开明细查看 `warnings`（非 Java 解析器告警）、Java 解析 `errors` 与 `ast_usage_pending_files`。待重试文件非空说明 AST 证据仍不完整，修复解析错误后重试 |
| `detect_dead_code` 出现「证据不完整」告警或 `usage_status` 不是 `complete` | `dead_code` 为空、原候选在 `uncertain`（`reason:"usage_index_incomplete"`），不得把它们当死代码候选或宣称“确定未使用”。先按 `index_status` 的 `ast_usage_complete`/`detection`/`errors` 修复并重建，再重新评估 |
| `find_dependencies` 不再列出被管理/被排除/插件依赖 | 2.8.0 的预期行为：Maven 结果只含模块自身直接依赖；`dependencyManagement`、`<exclusions>`、profile 依赖与 POM 插件依赖已故意排除，请查 POM 源码 |
| `search_config` 返回了命中文件里所有键的条目 | 2.8.0 的预期行为：`content` 是整份文件原文，任一命中会返回该文件所有条目；按 `key` 过滤，并用 `limit`/`offset`/`next_offset` 翻页（`total` 是真正的 `COUNT(*)`） |
| 出现 JSON-RPC 错误「…参数无效…」而不是工具结果 | 2.8.0 严格校验参数：读取 `error.message` 并修正参数（如 `limit` 必须为正整数，`find_dependencies` 的 `dep_type` 必须是 `POM`、`GRADLE` 或 `IVY`）。这是 JSON-RPC 顶层 `error` 对象，不是 `result.isError` |
| 把 `1`/`0` 写进布尔项后出现 `config_error` | 2.8.0 起 YAML 布尔项严格拒绝未加引号的 `1`/`0`（unquoted，裸写 1/0）；请写 `true`/`false`（确需字符串则加引号），再检查状态/重建 |
| `find_dependencies` 中出现 `dep_type:"IVY"` 或 `notice` | 2.9.0 新增：来自 `ivy.xml` 与 `build.xml` 内联 Ivy 依赖的静态解析，**不执行 Ant**（`fileset`/`pathelement`/`file` 依赖不计入、Ant 多模块构建不自动发现）。`scope` 按 `conf=` 启发式推断（`test`→`test`、`provided`/`system`→`provided`、`runtime`→`runtime`、其余→`compile`），`ivy.xml` 缺 `org` 时回退 `<info organisation>`；`notice` 说明这些静态限制。默认 `include_patterns` 已含 `**/build.xml`、`**/ivy.xml`，重新索引（全量 `reindex` 最稳妥）后才会出现 IVY 依赖行；旧库自动迁移 `dependencies` 的 CHECK 约束 |
| YAML 行号、`.properties` 或 `.env` 解析结果与旧版不同 | 2.9.0 的配置解析修复：YAML 每个叶子键行号精确指向自身（同名叶子不再串行）；`.properties` 支持 `=`/`:`/空白分隔、`#`/`!` 注释、奇数尾部反斜杠续行（行号取逻辑行起始行）、`\uXXXX` 等转义与 UTF-8 BOM（值后的 `#` 仍属于值）；`.env` 剥离小写 `export ` 前缀、未加引号值的行内注释仅在空白后的 `#` 开始（保留 URL 片段、`COLOR=#fff`、引号内 `#`），空值得到 `""` |
| 面板显示「不可用/未知」 | 核心新鲜度无法确认，不要当作已就绪；查运行中任务/控制面状态，必要时重建 |
| WAL 待合并量非零 | 这是增量索引后的正常状态，不表示索引损坏；点「合并 WAL」或等下一次全量重建由核心自动收尾。`partial`/忙时稍后重试；主库空闲页需深度压缩才会缩小 |
| 原生下载按钮禁用 | 本版尚未接入并验证上游 2.9.0 原生归档，因此托管下载保持禁用。使用 Java 21+，或自行准备可见的 2.2.0+ `jindexer` 填 `nativePath`（新证据需要 2.6.3+，2.7.0 新增工具与字段需要 2.7.0+）；2.1.1 原生程序不兼容 |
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
