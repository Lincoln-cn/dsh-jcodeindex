---
name: jcodeindex
description: 用 JCodeIndex 本地索引理解 Java/Spring 项目：先按工作区路由，再用 6 个任务型 facade 查改动前影响、路由、Bean、配置、误删审计与索引状态；优先读 answer、evidence、verify 与 next.cursor。
---
# JCodeIndex（核心 3.8.0 · 插件 1.10.0；承接核心 3.7.1 / 插件 1.9.1、核心 3.7.0 / 插件 1.9.0、核心 3.6.1 / 插件 1.8.1、核心 3.6.0 / 插件 1.8.0）

默认 `tool_profile=core`（`toolProfile=core`）：6 个 `mcp__jcodeindex__jcode_*` 可用，无需 `load_tools`；Java/Spring 改动、调用链、路由、Bean、配置或审计先调 facade，纯讨论/字面量用 `grep`/`read`。

## 先路由，再调用
- 路由规则给工作区 `project` 别名。`project` 可传别名、根路径或唯一后缀/目录名；别名优先。多项目省略报 `PROJECT_REQUIRED`；同名/歧义列候选。主动提示项目仅为线索：与当前工作区不一致**不要调用**，先按规则或 `jcode_index status` 确认。
- 未提交改动：`jcode_impact {"project":"…","mode":"changes","summary_only":true}`（`base` 默认 `HEAD`；默认 6 个变更符号，`limit` 至 20；最多 50 个变更文件）。改前评估：`jcode_impact {"project":"…","mode":"precheck","name":"Type.method"}`（直接引用、实现/重写、相关测试、风险与验证）。
- 其余按问题选：`jcode_routes`（query/path/http_method）；`jcode_beans`（dependencies/dependents/conditional/by_annotation）；`jcode_config`（trace/bindings/audit）；`jcode_audit`（dead_code/half_wired/all）；`jcode_index`（status/reindex）。

## 证据、规模与索引状态
1. 先 `summary_only:true` 看 `counts`、`verify[]`、`next_steps[]`：无证据可采纳不等于失败。brief 默认 5 条/12 KB 返回 `answer`/`evidence[]`/`verify[]`/`next.cursor`/`index`/`truncated`/`report`。已有 evidence 勿再 grep/read；用 `limit`/`max_result_bytes`/`verbose:true`（`detail:"full"`）下钻；`next.cursor` 原样回传同 facade、参数不变。
2. `auto_refresh` 默认开；`index.fresh:false`、`index.negative_claim_safe:false`、`index.state` 非 fresh、`ast_usage_complete:false` 或待重试 AST 时，零结果不能证明无引用/无调用/未使用。小增量首查等至多 3 秒，超时看 `index.refreshing`/`index_notice`/`job_id`，不立即重放或重建；完成以 `job.status` 终态为准。
3. `jcode_audit` 的 `dead_code[]` 是候选，`uncertain[]` 是证据不足项；`usage_status` 非 complete 时只答证据不完整。预检/关联/`changes` 的覆盖不足、索引过期、未索引源码与截断须标为风险。
4. 显式全量才用 `jcode_index {"mode":"reindex","project":"…"}` 并轮询 `job_id`；`succeeded` 带 warnings/重试文件仍要说明。核心 `/v1/refresh` 裁决增量/全量、single-flight、冷却；`refreshing:false` 不等于新鲜。
5. 参数错误是 JSON-RPC 顶层 `error`（读 `error.message`），不是空结果。`limit<=0`、未知 `fields`、跨查询复用 cursor、多项目缺 project 都需修正。
6. 完整参数见 `docs/SKILL-REFERENCE.md`。底层 32/34 个工具仅在 `toolProfile:"full"` 下先 `mcp__jcodeindex__load_tools`；core 用 `verbose:true` 取完整字段。
7. **3.6.0/3.6.1 证据边界**：`jcode_config(mode:"trace")` 的 brief `evidence[]` 带 `match_type` 与 `field_path`，`value_reads:0` 不等于字段未用；`parent_prefix_only:true` 仅父键前缀承接，不证明子键存在。`jcode_audit` 候选带 `reason_code`、`reason_label`、`review_bucket`，可按 `reason`/`min_confidence` 过滤；`uncertain[]` 与框架用途不可当可删除项。`jcode_routes` 证据带 `http_method`、`full_path`、`java_method`、`handler`；零结果看 `answer` 的 `negative_claim_safe`。`summary_only:true` 的 `counts` 是未展开总账；`next.cursor` 跨 `verbose` 投影切换。brief `evidence[]` 被上限省略时带 `evidence_truncated:true`、`evidence_total`、`evidence_omitted`、`evidence_note`，`truncated:false` 仍可能省略；审计零候选时 `has_more:false`、`next:null`、`truncated:false`。
8. **3.7.0 paths**：`jcode_impact {"mode":"paths","name":"Type.method","direction":"callers|callees|both","depth":3}` 给 `paths[]`，每跳带 `kind`（`direct_call`/`interface_impl`/`override`）、`confidence`（`exact`/`inferred`/`name_only`）、`file:line`；`depth` 默认 3 上限 5、≤200 节点。`cycles[]`、`unresolved[]` 不静默断链，`boundary_nodes[]`/`truncated_reason` 标截断；`callers`/`both` 给 `entry_points[]`。静态有界；参数/局部/链式/反射不推断。
9. **3.8.0 tests（破坏性）**：`jcode_impact {"mode":"tests","name":"Type.method"}` 或 `files`/`base`/`head`；旧参数 `class_name`/`symbol_name`/`symbol_id`/`direction` 报错，旧 `related_tests` 移除。`tests[]` 每项带 `selector`、`bucket`（`direct`/`transitive`）、`confidence`、`depth`、`covers[]`；`changes[]` 的 `status` 为 `covered`/`weak_only`/`no_test_found`。`name_only` 路径与类名 `name_pattern` 只进 `weak_candidates[]`（`name_only_path`/`name_pattern`），不算强测试；`suggested_commands[]` 仅建议（`executed:false`、`covers_tests`）。只识别 Java 方法 JUnit 4/5 注解；不推断路由/配置键/Bean 名；零强关联不能据此跳过测试。

## 隐私与边界
本地度量可 `metricsEnabled:false` 关闭；只记计数/工具名/原因/时间/哈希会话键，**不存源码**或项目/路径/查询/参数。提示自适应冷却（`hintAdaptiveCooldown`、`hintCooldownStep`、`hintMaxCooldownTurns`）；3 轮基础窗口，采用率以本机度量为准。版本与依据见 `docs/benchmark-report.md` 和 `docs/ai-adoption-analysis.md`。
