---
name: jcodeindex
description: 使用 JCodeIndex 本地索引理解和导航 Java/Spring 项目：查找符号定义、引用、调用图、接口路由、Bean 依赖、配置绑定、相关测试与代码度量。当任务涉及 Java 代码库、跨文件定位调用关系、排查路由或依赖，或需要比纯文本搜索更结构化的结果时使用；工具以 mcp__jcodeindex__ 为前缀。
---
# JCodeIndex 代码索引使用指南

JCodeIndex 是本地 Java 代码索引器，由 `dsh-jcodeindex` 插件以内置 MCP 服务器 `jcodeindex` 的形式提供。它适合回答“这个类/方法/字段在哪定义”“谁调用它”“这个 URL 由哪个方法处理”“这个 Bean 依赖谁”这类问题，比逐文件 grep 更结构化。索引来自本地源码解析，不调用大模型。运行时可以是 Java 21+（内置 2.1.1 jar）或 GraalVM 原生版（`runtimeMode`: `auto` / `java` / `native`）。

## 一、先确认工具可用

- 工具名统一以 `mcp__jcodeindex__` 开头，例如 `mcp__jcodeindex__find_symbol`。
- 若工具列表里只有 `mcp__jcodeindex__load_tools`：说明服务器运行在按需加载模式。先调用它，参数 `tools` 是**原始工具名数组**，例如 `{"tools":["index_status","reindex","find_symbol","search_symbols"]}`；不要带 `mcp__jcodeindex__` 前缀。加载后，这些工具在下一轮请求中才会出现。只加载本次需要的工具，不要一次全加载。如果当前是单项目模式（未配置 `projects`），只注册 29 个原始工具，即下方速查表中未标注“仅多项目模式注册”的那些；`list_projects` 与 `search_all_projects` 在单项目模式下不存在，不要请求。
- 若完全看不到 `mcp__jcodeindex__` 工具：插件未启用、没有已启用的工作区、没有可用运行时（Java 21+ 或已安装的 GraalVM 原生版）或子进程启动失败。此时向用户说明原因，请其打开 DSH 的插件 → JCodeIndex 详情：在「工作区」里勾选要索引的目录（或在目录右键菜单选择「允许 JCodeIndex 索引」），然后检查运行时状态并按提示选择 `javaPath` 或下载原生版；修改保存后重试。在索引不可用期间可以退回 `read` / `grep` / shell 搜索，但要明确告知结果不是来自 JCodeIndex 索引。

## 一·五、运行时与工作区（给用户的操作指引）

- **工作区**：推荐让用户在插件详情的「工作区」列表中勾选 DSH 已添加的工作区，或在目录右键菜单里启用/重新索引；无需手动填写 `projectRoot`。被勾选的工作区会保存为插件的 `projects`（`name` + `root`），每个项目在各自的 `<root>/.jindexer/` 建索引。新勾选、新增或根目录变化的项目会由插件自动在后台启动增量索引，不需要先调用 `reindex`；插件启动/重载时已有的未变项目不会重复全量重建。只有单项目且未发现 `projects` 时才是单项目模式（29 个工具，无 `project` 参数）。
- **独立控制面板**：用户可在 DSH 左侧栏打开「代码索引」查看各项目真实索引状态、符号/文件数、索引占用、上次索引时间和后台任务日志，也可在面板内添加/移除 DSH 工作区、开始/重建/重试或刷新状态。面板移除仅取消跟踪、不删 `.jindexer`；无可用运行时会提示打开设置。面板不显示伪造百分比，任务离开后继续运行；需要向用户解释状态时优先引用 `index_status` / `health` 的真实结果。
- **运行时**：`runtimeMode` 默认 `auto`（先找可用的 Java 21+，否则用已安装的 GraalVM 原生版）；`java` 只用 Java；`native` 只用原生版（`nativePath` 或插件托管版本）。`nativePath` 可指定自定义 `jindexer` 可执行文件；托管原生版位于 `%DSH_HOME%/jcodeindex/runtimes/v2.1.1/<platform>-<arch>/`（`DSH_HOME` 默认 `%USERPROFILE%\.dsh`）。
- **没有 JDK 21 时**：设置卡片会显示 Java 与 GraalVM 原生运行时状态；只有用户明确点击「下载 GraalVM 原生版」并确认后，插件才从 JCodeIndexer 官方 v2.1.1 Release 下载约 31 MB 的原生包，校验 SHA-256 后解压到托管目录，并把 `runtimeMode` 切到 `native`。官方只提供 `win32-x64`、`linux-x64`、`darwin-arm64`。不要替用户声称下载已完成；以配置页状态或工具结果为准。

## 二、推荐工作顺序

1. **确认索引状态**：调用 `index_status`，关注 `last_indexed_at`、`symbols`、`files` 是否为空或明显过期；必要时调用 `health` 确认服务存活、版本与项目数。
2. **索引为空或已过期**：先看它是否是刚被添加到插件配置的项目——这类项目插件已经自动提交后台索引，稍等后重查 `index_status` 即可，不要立即重复触发。若是启动时已有的项目、索引确实过期，或自动索引启动失败，再调用 `reindex`。大项目首次索引可能较慢，插件已给足超时；不要在索引期间并发调用 `reindex`。返回里通常有处理文件数、符号数与耗时。多项目模式下 `reindex` 需要指定 `project`。如果 `index_status` 显示已有较新的数据，可直接查询，不必每次都先重建索引；文件监听器默认也会做增量更新。
3. **按任务选工具查询**：见下方速查表。结果通常包含文件路径、行号与符号信息；引用代码位置时使用真实返回，不要编造。
4. **读源码确认**：索引结果是定位线索，不替代读源码。修改代码前用 `read` 查看相关行；若结果与当前文件不一致，可能索引过期，`reindex` 后再判断。

## 三、多项目模式

- 插件配置的 `projects` 非空时，JCodeIndex 运行在多项目模式（哪怕只配置了一个项目）；绝大多数工具额外接受 `project`（项目名字符串）参数，不传时使用列表中的第一个项目。
- 先用 `list_projects` 或 `search_all_projects` 确认项目名，再发起调用；不要假设单项目模式的参数和返回结构。
- `health` 的 `project_stats` 可快速比较各项目的索引状态。

## 四、工具速查（原始名 → 用途与关键参数）

> 参数名、可选值与默认值以本轮工具实际返回的 JSON Schema 为准；下表列出常用参数，未列出的可选参数按需参考 schema。

### 项目与索引
- `list_projects`：列出已配置项目（仅多项目模式注册；多项目时先调用）。
- `list_modules`：列出当前 Java 项目的模块/子模块。
- `health`：健康检查；返回服务版本、项目数、运行时与各项目统计。
- `index_status`：索引状态；最近索引时间、符号/代码块/文件/配置/依赖数量。
- `reindex`：手动触发重建或更新索引；返回处理文件数、符号数与耗时。

### 符号与引用
- `search_symbols`：按名称查符号；参数 `query`（支持 `*` 通配）、`kind`（`CLASS` / `METHOD` / `FIELD`）、`annotation`、`limit`。查找类、方法、字段定义优先用它。
- `find_symbol`：按 `query` 查符号（支持 `*` 通配）、`limit`；名称不完全确定时好用。
- `find_references`：查找符号引用；参数 `symbol_id` 或 `symbol_name`（支持 `*` 通配）、`limit`。问“谁用了它”时使用。
- `find_usages`：查找字段在哪些方法中被使用；参数 `field_name`（字段限定名）、`limit`。
- `get_call_graph`：方法调用图；参数 `method_name`（**限定名**，如 `com.example.Service.save`）、`direction`（`callers` 查谁调用它 / `callees` 查它调用谁 / `both`）、`filter`（`all` / `project` / `jdk`）、`limit`。
- `find_implementations`：按 `interface_name` 查找接口实现类；`limit`。
- `find_overrides`：按 `method_name` 与 `class_name`（父类限定名）查找子类覆写；`limit`。
- `get_type_hierarchy`：按 `class_name` 查类型层次；`direction`（`up` / `down` / `both`）、`limit`。
- `find_annotations`：按 `symbol_name` 查符号上的注解。
- `find_by_annotation`：按 `annotation_name` 查带有某注解的符号（如 `RestController`、`Service`）；`limit`。

### Java / Spring 项目知识
- `find_api_routes`：查 HTTP 接口路由；参数 `query`（可空）、`http_method`、`limit`。
- `find_route`：按 `http_method` 与 `path` 精确定位处理该 URL 的方法。
- `get_bean_dependencies` / `get_bean_dependents`：按 `bean_name` 查 Spring Bean 依赖 / 被谁依赖；`limit`。
- `find_bean_sources`：按 `type_name` 查 Bean 定义来源（`@Bean` 方法、组件类等）；`limit`。
- `find_config_bindings`：按 `config_prefix` 查配置属性绑定（`@ConfigurationProperties` 等）；`limit`。
- `search_config`：按 `query` 搜索配置项；`config_type`（`YAML` / `PROPERTIES` / `ENV`）、`limit`。
- `find_dependencies`：按 `query` 查 Maven/Gradle 依赖声明；`dep_type`（`POM` / `GRADLE`）、`limit`。
- `search_all_projects`：跨项目搜索代码（仅多项目模式注册）；`query`、`limit`（每个项目的返回上限）。

### 文件、测试与度量
- `search_code`：按 `query` 全文/代码模式搜索（支持 `*` 通配）、`limit`；适合按字符串或代码片段定位文件。
- `get_file_info`：按 `file_path`（相对项目根的路径）查文件信息。
- `find_related_tests`：按 `class_name` 查找相关测试类；`limit`。修改某个类后可用它定位该跑的测试。
- `complexity_report`：按 `class_name` 或 `file_path` 生成复杂度报告。
- `get_code_metrics`：按 `class_name` 或 `file_path` 获取代码度量。
- `detect_dead_code`：查找疑似死代码；`limit`。
- `find_circular_deps`：查找类之间的循环依赖；参数 `class_name`（可选）、`limit`。

## 五、结果使用与排错

- 首次查询为空时：换关键词（限定名换成简单名、加 `*` 通配符）、去掉过窄的过滤条件或换工具再试；多项目时确认 `project` 未选错。
- 报错提示连接、启动失败或 `mcp-manager`：确认插件已启用且项目路径存在、所选运行时可用（`java -version` 主版本不低于 21 或原生版 `--version` 正常）、内置 jar 未被安全软件隔离；让用户在插件设置中检查运行时状态、切换 `runtimeMode` 或下载原生版，保存（配置会自动热应用，无需重启插件）后再调用 `health`。工具路由到 `native` 时仍支持按需加载，只是不传 `javaPath`/`jarPath`。
- 查询异常或 `reindex` 报 `SQLITE_CORRUPT_VTAB`、`database disk image is malformed`：旧索引缓存损坏（索引可重建，不会影响源码）。让用户先禁用插件，将 `<projectRoot>/.jindexer/` 下的 `index.db`、`index.db-shm`、`index.db-wal` 移到备份目录（多项目时对每个需要恢复的项目根分别处理），再启用插件并调用 `reindex`。
- 工具调用超时：大项目首次 `reindex` 可在插件配置里调大 `toolCallTimeoutMs`；或等待文件监听器的增量索引完成后再查 `index_status`。
- 不要为了“刷新索引”在每次查询前都调用 `reindex`；先看 `index_status`。
