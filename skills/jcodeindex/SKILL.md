---
name: jcodeindex
description: 用 JCodeIndex 本地索引理解 Java/Spring 项目：通过 6 个任务型 facade 查影响面、路由、Bean、配置、误删审计与索引状态；优先读 answer、evidence 与 next.cursor。
---
# JCodeIndex（核心 3.4.1 · 6 个 facade）

默认 `tool_profile=core`，只暴露 6 个 `mcp__jcodeindex__jcode_*` 工具，直接可调，无需 `load_tools`。先读 `answer`、`evidence[]`（≤5 条 `file:line`）、`verify[]`（≤2 条复核命令）、`next.cursor`、`index`；`report` 保留完整计数/分页，`truncated` 表示还有内容。`summary_only:true` 只返回 `answer`、`counts`、`verify[]`、`next`、`index`，最适合先确认规模。`verbose:true`（等同 `detail:"full"`）才取底层完整平铺字段；`fields` 可精简字段，`max_result_bytes` 控制体积。

## 何时用哪个
| 任务 | 工具与 mode |
|---|---|
| 改签名前查调用方、实现、重写、相关测试 | `jcode_impact`：默认 references；可选 implementations / overrides / tests（`name` 或 `symbol_name` 等） |
| HTTP 路由定位 | `jcode_routes`（`query` 或 `path`，可加 `http_method`） |
| Bean 依赖/被依赖、条件装配、按注解找 | `jcode_beans`：dependencies / dependents / conditional / by_annotation |
| 配置键追踪、绑定列表、配置树审计 | `jcode_config`：trace（`config_key`，别名 `key`/`name`）、bindings（`config_prefix`/`key`）、audit |
| 死代码、半接线、读写不对称 | `jcode_audit`：dead_code / half_wired / all；可设 include_uncertain、include_fields、export |
| 索引状态、后台重建 | `jcode_index`：status / reindex（返回 job_id）；通常先查 status |

## 工作流程
1. 先确认索引：`jcode_index {}`。`auto_refresh` 默认开启：`index.refreshing:true` 或 `index_notice` 表示后台刷新中，结果可能基于旧索引，稍后复查即可，不要立刻重复调用或 `reindex`。`refreshing:false` 不等于新鲜；`index.fresh:false`、`index.negative_claim_safe:false`、`index.state` 不是 `fresh`、`ast_usage_complete:false` 或有待重试 AST 文件时，空引用与“未使用/死代码”结论不可信。先修复解析错误并按需重建；过期或证据不足不等于没有引用。
2. 先省后查：结构性问题直接调对应 facade；只要规模时加 `summary_only:true`。默认 brief 每页 5 条 / 12 KB；不够再用 `limit`、`fields` 或沿 `next.cursor` 下钻。facade 已给出的 `evidence` 不要再用 `grep`/`read` 重读；`verify[]` 仅在索引不新鲜、`total==0` 或证据不足时运行，用它核对源码/反射入口/调用方。已知单点符号、字面量或单文件文本搜索直接用原生 `grep`/`read`，不要为它调 facade。
3. `jcode_audit` 的 `dead_code[]` 只是待核查候选，`uncertain[]` 是证据不足项，绝不是死代码候选，不要写成“确定未使用”。若 `usage_evidence_complete:false` 或 `usage_status` 非 `complete`，响应会带 warning、dead_code 为空，只能报告证据不完整。
4. 后台重建用 `jcode_index {"mode":"reindex"}`，拿 `job_id` 轮询 status。`succeeded` 但带 warnings/待重试 AST 文件不算失败，但要转述并修复。核心 3.4.0 起，自动刷新策略（增量/全量、single-flight、冷却、是否需人工处理）由核心控制面 `/v1/refresh` 裁决；插件自愈只调用该接口，不再传 `--no-auto-index-on-start`，也不自行安排重试节奏。3.4.1 修复 #11 并发忙锁与 #12 刷新收尾状态不一致；以 `job.status` 终态判完成，`stale`+`refreshing:true` 属正常。
5. 多项目时 facades 接受 `project` 指定项目。需要可分享的报告时，让用户在「代码索引」面板用一键审计（或核心 `audit` CLI）生成 MD/JSON 到 `.jindexer/reports`；报告只读现有索引，索引不可用（exit 3）先重建，报告只是待核实证据。

## 示例
- 查引用：`jcode_impact` `{"name":"OrderService.createOrder"}`；先看规模用 `{"name":"OrderService.createOrder","summary_only":true}`。
- 追配置键：`jcode_config` `{"mode":"trace","config_key":"server.port"}`（`key` 为别名）。
- 半接线体检：`jcode_audit` `{"mode":"half_wired","limit":10}`。

典型 brief：`{"answer":"找到 13 条引用（本页 5 条，用 next.cursor 继续）。","evidence":[{"file":"src/OrderService.java","line":42,"symbol":"createOrder","kind":"CALL"}],"verify":["git grep -n -F 'createOrder' -- src"],"next":{"cursor":"eyJ0IjoiamNvZGVfaW1wYWN0In0"},"index":{"state":"fresh","refreshing":false,"fresh":true,"negative_claim_safe":true},"truncated":true,"report":{"total":13}}`。`summary_only` 时同一信封改为 `counts`（含 `total`/`returned`/`has_more`/`summary`）与 `verify`，没有 `evidence`/`report`。

## 翻页、verbose 与错误
- 翻页：把 `next.cursor` 原样传回同一工具、同一查询参数；不要解析、构造或跨工具复用。末页 `next` 为 `null`，不要继续请求。只改 `limit`/`fields`/`verbose`/`detail` 不影响游标；改查询参数后复用会报错，去掉 cursor 重新查。
- 需要全部 32/34 底层工具：用户把设置里的 `toolProfile` 切到 `full`（加载回到 on-demand，先按需调 `mcp__jcodeindex__load_tools`）。core 档可用 `verbose:true` 取底层完整平铺字段；`jcode_index` 直接透传原结果（`summary_only` 不改变它）。
- 非法参数（`limit<=0`、非法 `dep_type`、`fields` 未知字段、游标不匹配等）返回 JSON-RPC 顶层 `error`；读 `error.message` 修正参数，不要当作没有结果。`cursor` 跨工具或查询复用会报错。
- 采用度量完全本地：设置页 `metricsEnabled` 可关，只记工具名、计数、字节数、时间与哈希会话键（不存源码、不保存代码内容，也不记路径/查询/参数）；`jcodeBytes`/`jcodeBytesByTool`/`summaryOnlyCalls`/`nativeFollowup` 看省 token 与后续原生调用。默认值（core+eager、提示冷却 3 轮、本技能 ≤4000 字符）与依据见 `docs/benchmark-report.md`，真实模型效果未测。
- 完整参考（全部底层工具、证据强度、语义边界与专项审计流程）见 [docs/SKILL-REFERENCE.md](../../../docs/SKILL-REFERENCE.md)。
