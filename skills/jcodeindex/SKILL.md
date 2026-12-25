---
name: jcodeindex
description: 用 JCodeIndex 本地索引理解 Java/Spring 项目：先按工作区路由，再用 6 个任务型 facade 查改动前影响、路由、Bean、配置、误删审计与索引状态；优先读 answer、evidence、verify 与 next.cursor。
---
# JCodeIndex（核心 3.4.2 · 插件 1.6.0 · 6 个 facade）

默认 `tool_profile=core`，直接暴露 6 个 `mcp__jcodeindex__jcode_*`，无需 `load_tools`。有实际代码任务先调结构工具，不等用户点名；纯讨论可不用。**多项目每次传 `project`**：3.4.2 缺省会报 `PROJECT_REQUIRED`，不猜默认项目；按当前工作区映射，拿不准先 `jcode_index {"mode":"status","project":"..."}`，别把 A 仓问题查到 B 仓。主动提示中的项目只是线索，与当前工作区不一致时不要调用。

## 何时用哪个
- 改动前/改签名/看影响：`jcode_impact`，`mode:"precheck"`（一次预检：改动前索引/新鲜度、直接引用与测试、同文件重载/歧义及按端点/Bean/配置入口的关联候选；未命中不等于无影响）；`summary_only:true` 先看规模，再 `references`/`implementations`/`overrides`/`tests` 下钻。
- 路由：`jcode_routes`（`query`/`path`/`http_method`）；Bean：`jcode_beans`（dependencies/dependents/conditional/by_annotation）；配置：`jcode_config`（trace/bindings/audit）；误删/半接线：`jcode_audit`（dead_code/half_wired/all）；索引：`jcode_index`（status/reindex）。单点符号、字面量或单文件文本仍用原生 `grep`/`read`。

## 工作流程
1. 先确认索引：`jcode_index {"mode":"status","project":"..."}`，或直接发首次查询——3.4.2 对小增量最多等 3 秒，能收敛则直接 fresh；否则仍 `index.refreshing:true`/`index_notice`，看 `job_id` 后先做其他事或稍后查 status，不立即重放或 reindex。`auto_refresh` 默认开；`refreshing:false` 不等于新鲜。`index.fresh:false`、`index.negative_claim_safe:false`、`index.state` 非 fresh、`ast_usage_complete:false` 或解析待重试时，零结果不能证明无引用/无调用/未使用。3.4.1 修复 #11 并发忙锁与 #12 刷新收尾状态；以 `job.status` 终态判完成，`stale`+`refreshing:true` 正常。
2. 先省后查：默认 brief 返回 `answer`、`evidence[]`（≤5 条 file:line）、`verify[]`、`next.cursor`、`index`、`truncated`、`report`；`summary_only:true` 只给 `answer`、`counts`、`verify[]`、`next`、`index`，先量规模再下钻。默认每页 5 条/12 KB；用 `limit`、`fields`、`verbose:true` 或原样回传 `next.cursor`（同一工具同一查询参数）。已有 evidence 不要再用 grep/read 重读。
3. `jcode_audit` 的 `dead_code[]` 只是候选，`uncertain[]` 是证据不足项，不是死代码；`usage_status` 非 complete 时只答证据不完整。3.4.2 预检的关联候选同样不是确定影响；空结果/预检未覆盖时标注覆盖边界并用 verify 或源码复核。
4. 显式重建才用 `jcode_index {"mode":"reindex","project":"..."}`，拿 `job_id` 轮询 status；`succeeded` 带 warnings/待重试 AST 文件仍要转述。核心 3.4.0 起刷新由 `/v1/refresh` 裁决（增量/全量、single-flight、冷却、人工处理）；插件自愈只调该接口。需要可分享报告用面板一键审计或核心 audit CLI（只读现有索引）。
5. 合法参数错误是 JSON-RPC 顶层 `error`（读 `error.message`），不是空结果。`limit<=0`、未知 `fields`、跨查询复用 `cursor`、多项目缺 `project` 都需修正参数。

## 示例与版本
- `jcode_impact` `{"project":"app","name":"OrderService.createOrder","summary_only":true}`；预检 `{"project":"app","mode":"precheck","name":"OrderService.createOrder"}`。
- `jcode_config` `{"project":"app","mode":"trace","config_key":"server.port"}`（`key` 是别名）。
- `jcode_impact` 默认 references/implementations/overrides/tests；`jcode_routes`、`jcode_beans`、`jcode_config`、`jcode_audit`、`jcode_index` 的其余用法见完整手册。
- 需要全部 32/34 个底层工具：用户把设置 `toolProfile` 切 `full`，先 `mcp__jcodeindex__load_tools`；core 用 `verbose:true`（等同 `detail:"full"`）取完整平铺字段。完整参考：`docs/SKILL-REFERENCE.md`。
- 本技能与度量依据见 `docs/benchmark-report.md`。本地度量可用 `metricsEnabled:false` 关闭；3 轮基础窗口，只记计数/工具名/原因/时间/哈希会话键，**不存源码**、项目、路径、查询或参数；有界且离线。1.6.0 提示仅在受跟踪 Java 项目的高置信结构信号上出现，带项目与下次参数；连续不采纳时冷却自适应增长（`hintCooldownTurns`/`hintAdaptiveCooldown`/`hintCooldownStep`/`hintMaxCooldownTurns`）。
