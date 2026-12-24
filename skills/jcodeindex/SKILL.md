---
name: jcodeindex
description: 用 JCodeIndex 本地索引理解 Java/Spring 项目：通过 6 个任务型 facade 查影响面、路由、Bean、配置、误删审计与索引状态；优先读 answer、evidence 与 next.cursor。
---
# JCodeIndex（核心 3.2.0 · 6 个 facade）

默认 `tool_profile=core`：只暴露 6 个 `mcp__jcodeindex__jcode_*` 工具，直接可用，无需 `load_tools`。返回 answer-first 的 brief 信封：`answer`（结论句）、`evidence[]`（最多 5 条 `{file,line,symbol,kind,note?}`）、`next.cursor`（还有下一页）或 `null`、`index`（`state/commit/head/committed_line/refreshing`）、可选 `index_notice`（`state/indexing/message`）、`truncated`、`report`（完整计数与分页）。先读 answer 与 evidence；不够时翻页或设 `verbose:true`（等同 `detail:"full"`）取底层完整平铺字段。`fields` 可精简字段，`max_result_bytes` 控制体积。

## 何时用哪个
| 任务 | 工具与 mode |
|---|---|
| 改签名前查调用方、实现、重写、相关测试 | `jcode_impact`：默认 references；可选 implementations / overrides / tests（`name` 或 `symbol_name` 等） |
| HTTP 路由定位 | `jcode_routes`（`query` 或 `path`，可加 `http_method`） |
| Bean 依赖/被依赖、条件装配、按注解找 | `jcode_beans`：dependencies / dependents / conditional / by_annotation |
| 配置键追踪、绑定列表、配置树审计 | `jcode_config`：trace（`key`/`config_key`）、bindings（`key`/`config_prefix`）、audit |
| 死代码、半接线、读写不对称 | `jcode_audit`：dead_code / half_wired / all；可设 include_uncertain、include_fields、export |
| 索引状态、后台重建 | `jcode_index`：status / reindex（返回 job_id）；通常先查 status |

## 工作流程
1. 先确认索引：`jcode_index {}`。3.1.0 起 `auto_refresh` 默认开启：`index.refreshing:true` 或 `index_notice` 表示后台刷新中，结果可能基于旧索引，稍后复查即可，不要立刻重复调用或 `reindex`。`refreshing:false` 也不等于新鲜；`index.state` 不是 `fresh`、`ast_usage_complete:false` 或有待重试 AST 文件时，空引用与死代码结论不可信，先修复解析错误并按需重建。过期或缺证据不等于没有引用。
2. 用对应 facade 取证据；`jcode_audit` 的 `dead_code[]` 只是待核查候选，`uncertain[]` 是证据不足项，绝不是死代码候选，不要写成“确定未使用”。下结论前用 `read`/`grep` 核对源码、框架反射入口与真实消费方。
3. 后台重建用 `jcode_index {"mode":"reindex"}`，拿 `job_id` 轮询 status；`succeeded` 但带 warnings/待重试 AST 文件不算失败，但要转述并修复。
4. 多项目时 facades 接受 `project` 指定项目。需要可分享的审计报告时，让用户在「代码索引」面板用一键审计（或核心 `audit` CLI）生成 MD/JSON 到 `.jindexer/reports`；报告只读现有索引，索引不可用（exit 3）时先重建，报告内容仍须人工核实。

## 三个最小示例
1. 查引用：`jcode_impact` `{"name":"OrderService.createOrder"}`（默认 references）。
2. 追配置键：`jcode_config` `{"mode":"trace","key":"server.port"}`（`key` 是别名，也可用 `config_key`）。
3. 半接线体检：`jcode_audit` `{"mode":"half_wired","limit":10}`。

## 输出示例（brief）
```json
{"answer":"找到 13 条引用（本页 5 条，用 next.cursor 继续）。","evidence":[{"file":"src/OrderService.java","line":42,"symbol":"createOrder","kind":"CALL"}],"next":{"cursor":"eyJ0IjoiamNvZGVfaW1wYWN0In0"},"index":{"state":"fresh","commit":"abc1234","head":"abc1234","refreshing":false},"truncated":true,"report":{"total":13,"pagination":{"total":13,"returned":5,"next_offset":5,"has_more":true}}}
```

## 翻页、verbose 与错误
- 翻页：把下一页要用的 `next.cursor` 原样传回同一工具、同一查询参数；不要解析、构造或跨工具复用。末页 `next` 为 `null`，不要继续请求。只改 `limit`/`fields`/`verbose`/`detail` 不影响游标；改查询参数后复用会报错，去掉 cursor 重新查。
- 需要原始字段或调用 all 32/34 底层工具：用户在设置中把 `toolProfile` 切到 `full`（工具加载会回到 on-demand，先调 `mcp__jcodeindex__load_tools` 按需加载）。core 档可用 `verbose:true` 取得底层的完整平铺字段。
- 非法参数（如 `limit<=0`、`dep_type` 非法、`invalid_fields`、游标不匹配）返回 JSON-RPC 顶层 `error`；读 `error.message` 修正参数，不要当作没有结果。
- 采用度量完全本地：设置页 `metricsEnabled` 可关，只记工具名、计数、时间与哈希会话键，不存源码或参数；默认值（core+eager、提示冷却 3 轮、本技能 ≤4000 字符）与实验依据见 `docs/benchmark-report.md`，真实模型效果未测。
- 完整参考（全部底层工具、证据强度、语义边界与专项审计流程）见 [`docs/SKILL-REFERENCE.md`](../../../docs/SKILL-REFERENCE.md)。
