---
name: jcodeindex
description: 用 JCodeIndex 本地索引理解 Java/Spring 项目：先按工作区路由，再用 6 个任务型 facade 查影响、路由、Bean、配置、误删审计与索引状态；优先读 answer、evidence、verify 与 next.cursor。
---
# JCodeIndex（核心 3.9.0 · 插件 1.13.0；承接核心 3.8.2/插件 1.12.0、核心 3.8.1/插件 1.11.0）

默认 `tool_profile=core`：6 个 `mcp__jcodeindex__jcode_*` 可用；Java/Spring 改动、调用链、路由、Bean、配置或审计先调 facade，纯讨论用 `grep`/`read`。

## 先路由，再调用
- 路由规则给工作区 `project` 别名。`project` 可传别名、根路径或唯一后缀/目录名；别名优先。多项目省略报 `PROJECT_REQUIRED`；同名/歧义列候选。主动提示仅为线索：不一致**不要调用**，先 `jcode_index status` 确认。
- 未提交改动：`jcode_impact {"project":"…","mode":"changes","summary_only":true}`；改前评估：`jcode_impact {"project":"…","mode":"precheck","name":"Type.method"}`。
- 其余按问题选：`jcode_routes`（query/path）；`jcode_beans`（dependencies/dependents）；`jcode_config`（trace/bindings/audit/chain）；`jcode_audit`（dead_code/half_wired）；`jcode_index`（status/reindex）。

## 证据、规模与索引状态
1. 先 `summary_only:true` 看 `counts`、`verify[]`、`next_steps[]`。brief 默认 5 条/12 KB：`answer`/`evidence[]`/`verify[]`/`next.cursor`/`index`/`truncated`/`report`。已有 evidence 勿重复 grep/read；用 `limit`/`max_result_bytes`/`verbose:true` 下钻；`next.cursor` 原样回传、参数不变。
2. `auto_refresh` 默认开；`index.fresh:false`、`negative_claim_safe:false`、`index.state` 非 fresh、`ast_usage_complete:false` 或待重试 AST 时，零结果不能证明无引用/无调用/未使用。增量首查限时等待，超时看 `index.refreshing`/`index_notice`/`job_id`/`waited_ms`/`stale_reason`/`next_retry_after_ms`，不立即重放或重建；完成以 `job.status` 终态为准；`degraded` 快照仅供查看。
3. `jcode_audit` 的 `dead_code[]` 是候选，`uncertain[]` 证据不足；`usage_status` 非 complete 时只答证据不完整。覆盖不足、索引过期、未索引源码与截断须标风险。
4. 显式全量才用 `jcode_index {"mode":"reindex","project":"…"}` 并轮询 `job_id`；`succeeded` 带 warnings 仍要说明。`/v1/refresh` 裁决增量/全量、single-flight、冷却；`refreshing:false` 不等于新鲜。
5. 参数错误看 JSON-RPC 顶层 `error.code`/`error.message`（-32602 Invalid params 含 PROJECT_REQUIRED 与 `error.data` 可用项目；-32603 才是服务端异常），非空结果。`limit<=0`、未知 `fields`、多项目缺 project 都需修正。
6. 参数见 `docs/SKILL-REFERENCE.md`。底层 33/35 个工具仅在 `toolProfile:"full"` 下先 `mcp__jcodeindex__load_tools`；core 用 `verbose:true` 取完整字段。
7. **3.6.x 证据边界**：`jcode_config(mode:"trace")` 带 `match_type`/`field_path`；`parent_prefix_only:true` 仅父键前缀承接。`jcode_audit` 候选带 `reason_code`/`reason_label`/`review_bucket`，可按 `min_confidence` 过滤。`jcode_routes` 带 `http_method`/`java_method`/`handler`。brief `evidence[]` 省略带 `evidence_truncated:true`/`evidence_total`/`evidence_omitted`/`evidence_note`；审计零候选 `has_more:false`、`next:null`、`truncated:false`。
8. **3.7.0 paths**：`jcode_impact {"mode":"paths","name":"Type.method","direction":"callers|callees|both","depth":3}` 给 `paths[]`，每跳 `kind`（`direct_call`/`interface_impl`/`override`）与位置；`depth` 默认 3 上限 5、≤200 节点。`cycles[]`/`unresolved[]` 不静默断链，`boundary_nodes[]`/`truncated_reason` 标截断；`entry_points[]` 给入口。静态有界。
9. **3.8.x tests**：`jcode_impact {"mode":"tests","name":"Type.method"}` 或 `files`/`base`/`head`；旧参数报错。`tests[]` 带 `selector`/`bucket`（`direct`/`transitive`）/`confidence`/`covers[]`；`changes[]` 的 `status`：`covered`/`weak_only`/`no_test_found`。`name_only`/`name_pattern` 只进 `weak_candidates[]`（`name_only_path`）；`suggested_commands[]` 仅建议（`executed:false`）。仅 Java 方法 JUnit 4/5；零强关联不能跳过测试。3.8.1：`next` 为 `{cursor}`；`summary_only` 不提未返回 report；`changes_analyzed` 标截断；生命周期强关联；`@Nested` 用 `Outer$Inner`。3.8.2：`snapshot_kind`/`commit_verified` 定 `negative_claim_safe`；`degraded` 快照；`waited_ms`/`stale_reason`/`next_retry_after_ms`；-32602；`facadeParamErrors`/`facadeServerErrors`/`facadeTimeouts`。
10. **3.9.0 config chain**：`jcode_config {"mode":"chain","config_key":"…"}`（full：`trace_config_chain`）返回 `config_entries`/`bindings`/`chains`/`conditional_usages`/`gaps`；绑定带 `value_reads`、`getter_refs`、`field_reads`、`environment_reads`；`parent_prefix` 不等于叶子键存在，零读取不证明未使用，反射/SpEL 标 unknown，不承诺运行时生效。

## 隐私与边界
本地度量可 `metricsEnabled:false` 关闭；只记计数/工具/原因/时间哈希，**不存源码**或项目/路径/查询/参数。提示自适应冷却（`hintAdaptiveCooldown`、`hintCooldownStep`、`hintMaxCooldownTurns`）；200 轮内同 facade+文件去重（窗口 3 轮），@Autowired 等不触发 Bean 提示，仅 facade 采纳清零未转化。见 `docs/benchmark-report.md` 和 `docs/ai-adoption-analysis.md`。
