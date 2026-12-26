---
name: jcodeindex
description: 用 JCodeIndex 本地索引理解 Java/Spring 项目：先按工作区路由，再用 6 个任务型 facade 查改动前影响、路由、Bean、配置、误删审计与索引状态；优先读 answer、evidence、verify 与 next.cursor。
---
# JCodeIndex（核心 3.7.0 · 插件 1.9.0 · 6 个 facade；承接核心 3.6.1 / 插件 1.8.1、核心 3.6.0 / 插件 1.8.0）

默认 `tool_profile=core`（`toolProfile=core`），直接暴露 6 个 `mcp__jcodeindex__jcode_*`，无需 `load_tools`。有实际 Java/Spring 改动、调用链、路由、Bean、配置或审计任务先调结构工具；纯讨论或单点字面量仍用原生 `grep`/`read`。

## 先路由，再调用
- 路由规则会给出当前工作区的 `project` 别名。`project` 可传别名、项目根路径或唯一后缀/目录名（如 `service`、`gamma/alpha`）；别名优先。多项目省略仍报 `PROJECT_REQUIRED`（不猜第一个）；同名/歧义会列候选。主动提示的项目仅作线索：它与当前工作区不一致时**不要调用**，先按规则或 `jcode_index {"mode":"status"}` 确认。
- 当前工作区的未提交改动：`jcode_impact {"project":"…","mode":"changes","summary_only":true}`（`base` 默认 `HEAD`；最多默认 6 个变更符号，可 `limit` 至 20；扫描最多 50 个变更源码文件）。改前评估/签名影响：`jcode_impact {"project":"…","mode":"precheck","name":"Type.method"}`（直接引用、实现/重写、相关测试、风险与验证步骤）。
- 其余按问题选：`jcode_routes`（query/path/http_method）；`jcode_beans`（dependencies/dependents/conditional/by_annotation）；`jcode_config`（trace/bindings/audit）；`jcode_audit`（dead_code/half_wired/all）；`jcode_index`（status/reindex）。然后才下钻 `jcode_impact` 的 references/implementations/overrides/tests。

## 证据、规模与索引状态
1. 先 `summary_only:true` 看 `counts`、`verify[]`、`next_steps[]`：无证据可采纳不等于失败。brief 默认 5 条/12 KB 返回 `answer`、`evidence[]`（file:line）、`verify[]`、`next.cursor`、`index`、`truncated`、`report`。已有 evidence 勿用 grep/read 重读；用 `limit`/`max_result_bytes`/`verbose:true`（`detail:"full"`）下钻；`next.cursor` 原样回传同 facade、参数不变。
2. `auto_refresh` 默认开；`index.fresh:false`、`index.negative_claim_safe:false`、`index.state` 非 fresh、`ast_usage_complete:false` 或待重试 AST 时，零结果不能证明无引用/无调用/未使用。小增量首次查询最多等 3 秒，超时看 `index.refreshing`/`index_notice`/`job_id`，不立即重放或重建；完成以 `job.status` 终态为准。
3. `jcode_audit` 的 `dead_code[]` 是候选，`uncertain[]` 是证据不足项；`usage_status` 非 complete 时只答证据不完整。预检/关联/`changes` 的覆盖不足、索引过期、未索引源码与截断须标为风险。
4. 显式全量才用 `jcode_index {"mode":"reindex","project":"…"}` 并轮询 `job_id`；`succeeded` 带 warnings/重试文件仍要说明。核心 `/v1/refresh` 裁决增量/全量、single-flight、冷却；`refreshing:false` 不等于新鲜。需要可分享报告用面板一键审计或只读 audit CLI。
5. 参数错误是 JSON-RPC 顶层 `error`（读 `error.message`），不是空结果。`limit<=0`、未知 `fields`、跨查询复用 cursor、多项目缺 project 都需修正。
6. `jcode_routes`/`jcode_beans`/`jcode_config`/`jcode_audit` 的完整参数见 `docs/SKILL-REFERENCE.md`。底层 32/34 个工具仅在 `toolProfile:"full"` 下先 `mcp__jcodeindex__load_tools`；core 用 `verbose:true` 取完整平铺字段。
7. **3.6.0 证据边界**：`jcode_config(mode:"trace")` 的 brief `evidence[]` 带命中绑定、`match_type`（`exact`/`parent_prefix`/`child_binding`）和 `field_path`（仅归属字段）；`value_reads:0` 只说明未证实直接读取，不等于字段未使用。`jcode_audit` 候选带 `reason_code`、`reason_label`、`review_bucket` 与优先级，可用 `reason`/`min_confidence` 过滤；摘要给原因分布，`uncertain[]` 与框架用途不可当可删除项。`jcode_routes` 证据带 `http_method`、`full_path`、`java_method`、`handler`；零结果看 `answer` 的 `negative_claim_safe`。`summary_only:true` 的 `counts` 是未展开总账（区别于 `returned`）；`next.cursor` 可跨 `verbose` 投影切换，参数不变。
8. **3.6.1 补丁边界**：trace 的 `parent_prefix_only:true` 时，answer 明说仅父键前缀承接、未精确命中子键、未证明叶子键存在；不能当作子键已配置/绑定/读取的证据。brief 的 `evidence[]` 因展示上限未列全时带 `evidence_truncated:true`、`evidence_total`、`evidence_omitted`、`evidence_note`；顶层 `truncated:false` 仍可能省略 evidence，需用 `verbose:true` 取完整列表。`jcode_audit` 无匹配或过滤后零候选时 `has_more:false`、`next:null`、`truncated:false`，不返回辅助诊断 cursor。
9. **3.7.0 传递链**：`jcode_impact {"mode":"paths","name":"Type.method","direction":"callers|callees|both","depth":3}` 返回多跳 `paths[]`，每跳带 `kind`（`direct_call`/`interface_impl`/`override`）、`confidence`（`exact`/`inferred`/`name_only`）、`file:line`；`depth` 默认 3/上限 5，≤200 节点。`cycles[]`、`unresolved[]` 不静默断链，`boundary_nodes[]`（深度截断）/`truncated_reason` 标截断；`callers`/`both` 给 `entry_points[]`（路由/入口注解/关联测试）。`summary_only` 看 `counts`，`next.cursor` 翻页。静态有界，不作无影响证明；参数/局部/链式/反射调用不推断。

## 隐私与边界
本地度量可 `metricsEnabled:false` 关闭；只记计数/工具名/原因/时间/哈希会话键，**不存源码**、项目、路径、查询或参数。提示有自适应冷却（`hintAdaptiveCooldown`、`hintCooldownStep`、`hintMaxCooldownTurns`）与分面统计；3 轮基础窗口，采用率以本机度量为准。版本与依据见 `docs/benchmark-report.md` 和 `docs/ai-adoption-analysis.md`。
