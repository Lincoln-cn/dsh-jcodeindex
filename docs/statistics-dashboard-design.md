# 插件统计看板设计（1.5.0）

## 1. 背景与目标

插件已有本机、离线、有界的采用度量（`lib/metrics.js`）：按会话记录 JCodeIndex 工具调用、召回文本字节、`summary_only` 占比、证据采纳、提示转化、原生 `grep`/`read` 对比和审计活动，并在设置卡片提供 8 张小指标卡与 **导出 JSON**。但“我们想让 agent 更愿意用 JCodeIndex”需要一眼可读的结论与证据，而不只是把原始计数器堆在设置页里。

1.5.0 的目标：

- **answer-first**：打开「代码索引」页即可回答“本机 agent 有多愿意用索引工具？调用量/字节消耗是否可控？证据是否被真用上？”。
- **只派生、不扩采**：不新增任何采集字段、不记录代码/路径/查询/参数，零迁移地读取旧快照。
- **不破坏现有信息**：原「项目与索引」视图、设置卡片、导出 JSON 与既有 `summarizeUsage` 契约保持不变。
- **诚实展示未知**：旧快照、类型异常、关闭度量等情形不伪造 0 或虚假比例。

非目标：不做真实模型成功率评估、不上报任何遥测、不引入时间序列数据库、不在 1.5.0 做按工具/参数/模型的细分漏斗。

## 2. 数据来源与隐私边界

唯一数据源是 `overview.metrics`（即 `metrics.snapshot()`）：`totals`、`audits`、`retention{maxSessions,generatedAt}`、`enabled`。采集仍由 `metricsEnabled` 控制（默认开，可关），落在 `DSH_HOME/jcodeindex/metrics.json`，最多 200 个会话；只保存哈希会话键、工具名、计数与时间戳，不保存源码、路径、查询、参数或参数值。看板与导出均为本机读取，不发网络请求。

## 3. 指标定义

| 指标 | 公式 | 缺省/边界 |
| --- | --- | --- |
| 工具调用次数 `calls` | `totals.jcodeCalls` | 非法值 → `—`；原始 `number` 为有限非负值 |
| 召回文本字节 `bytes` | `totals.jcodeBytes`（工具返回文本原始 UTF-8 字节估算，不是 tokenizer 计数） | 非法 → `—`；旧版无此字段 → `—` |
| 每次调用均字节 `bytesPerCall` | 服务端 `jcodeBytesPerCall`，否则 `bytes / calls` | `calls==0` → `—` |
| 平均会话调用数 `avgCallsPerSession` | `calls / sessions` | `sessions==0` → `—` |
| 摘要先行占比 `summaryOnlyRate` | `summaryOnlyCalls / calls`（`summary_only:true` 的调用次数，含未返回者） | `calls==0` 或旧快照无该计数 → `—` |
| 摘要先行次数 `summaryOnlyCalls` | `totals.summaryOnlyCalls` | 旧快照无 → `—` |
| 原生调用 `nativeTotal` | `native.grep + native.read`（仅受跟踪 Java 工作区内的原生调用） | 缺失 → 不计入 / `—` |
| JCodeIndex 份额 `jcodeShare` | `calls / (calls + nativeTotal)` | 分母为 0 → `—` |
| 原生跟随 `nativeFollowupTotal` | `nativeFollowup.grep + nativeFollowup.read`（jcode 调用后 3 次工具调用内的原生 grep/read） | 旧快照缺字段 → `—` |
| 提示转化率 `hintConversionRate` | `hintsConverted / hintsShown`（提示后 3 轮内匹配 facade 调用） | `hintsShown==0` → `—` |
| 结果采用率 `adoptionRate` | `adoptionAdopted / adoptionEligible`（带证据成功 facade 结果 3 轮内同文件原生 `read`） | `eligible==0` → `—` |
| 工具分布 `tools[]` | 由 `jcodeByTool`、`jcodeBytesByTool` 形成：`{name, calls, bytes, share, bytesPerCall}`，`share = calls/calls`，按次数降序、次数相同按字节降序、再按名称升序 | 只保留 `calls > 0` 的有效工具 |
| 加载模式 | `byMode.eager.jcodeCalls` 与 `byMode['on-demand'].jcodeCalls`，会话数同理 | 缺失 → `—` |
| 审计 | `audits{reportsGenerated, reportsOpened, auditsCompleted, auditsFailed}` | 缺失 → `—` |

**分母口径约束**：原生 `grep`/`read` 只在被追踪的 Java 工作区内计数，其他会话中的原生工具调用不在分母里；份额只反映已观测范围，不应当作全局市场份额。旧版快照（只有 `sessions`、`jcodeCalls`、`jcodeByTool` 等原字段）缺派生字段时由原始计数兜底（例如 `share = calls/sum`, `bytesPerCall = bytes/calls`），不能推导的显示 `—`。

## 4. 派生层实现

`lib/metrics.js` 的 `totals()` 在保留全部原有字段的前提下新增：`firstSeenAt`、`lastSeenAt`（会话首次/最近活跃时间）、`nativeTotal`、`nativeFollowupTotal`、`observedToolCalls`、`avgCallsPerSession`、`jcodeShare`、`summaryOnlyRate`、`nativeFollowupRate`、`toolUsage[]`。这些字段随 `snapshot()` 输出，导出 JSON 自动包含，无需改动存储结构。

`client.js` 新增纯函数 `summarizeUsageDashboard(overview)`：

- 入参为 `overview` 或 null；`metrics.totals` 缺失 → `{available:false, calls:null, tools:[], ...}`。
- `count` 使用 `nonNegative(Math.trunc(x))`，`rate` 只接受 `[0,1]`（兼容服务端已算好的比率）；`bytesPerCall`/`avgCallsPerSession` 允许任意非负值，避免把大于 1 的均值误判为非法。
- 先读服务端派生字段，缺失时从原始计数推导；原始字段缺失且无法推导时保持 `null`。
- `disabled=true` 仅表示当前度量已关闭（展示的是历史累计），数据仍可用；`retention.generatedAt` 原样透传用于“更新于”显示。

`tools` 取 `toolUsage` 的前 10 个；更多工具通过“其余 N 个工具见导出 JSON”或直接导出查看，不在主视图列出无限长列表。

## 5. 信息架构与视觉设计

「代码索引」页面顶部新增两个页签：**项目与索引**（默认）与 **AI 使用统计**。

- 选择页签而不是继续纵向堆卡片：索引面板已有 8 张统计卡、筛选栏、项目列表/日志；把采用度分析拆成独立视图，避免运维信息与效果分析互相抢占视线。
- **顶部四张结论 KPI**（answer-first）：工具调用次数（主强调）、召回文本字节、摘要先行占比、结果采用率。每张卡含主值 + 一句支撑说明（会话数/每会话均、每次调用均字节、summary_only 次数、adopted/eligible）。
- **索引 vs 原生检索**：一条堆叠份额条（JCodeIndex 主色 vs 原生中性色）+ 精确数值图例（jcode 次数、grep/read 次数）+ 调用后原生跟随提示；底部脚注解释分母范围，避免把份额过度解读。
- **工具调用分布**：每行“工具名（等宽）+ 右侧次数 / 均字节 / 总字节”，下一行是相对最大调用量的横条；空数据显示“尚无工具调用记录”。
- **提示与路由**：提示转化率、eager 与 on-demand 两种加载模式的会话数与调用数（并排小卡）、一键审计报告生成/打开次数。
- **页脚**：统计窗口（保留最近 N 个会话）与数据更新时间 + **导出 JSON**（复用 `metricsExportLink`）。
- 关闭度量时顶部显示提示条「使用统计已关闭：以下为关闭前的历史累计值」。无任何可用数据时显示空状态文案。
- 颜色全部使用 DSH 的 `--dsw-alias-*` 语义 token，无硬编码颜色；不新增 DSH 客户端包、不直接操作 DOM，保持与客户端契约测试兼容（含不使用 `@media`）。

## 6. 降级与兼容性

| 场景 | 表现 |
| --- | --- |
| `metrics` 缺失（旧核心/未启用） | `available:false`，看板显示空状态，不崩溃 |
| `totals` 缺派生字段 | 由原始计数兜底；不可推导的字段显示 `—` |
| 字段类型异常（字符串、负数、NaN） | 视为未知，不当作 0 或比例 |
| `metricsEnabled:false` | 仍展示历史累计并显示关闭提示 |
| 无工具的调用记录 | 工具列表显示空态文案，KPI 仍可用 |
| 原有 `summarizeUsage` | 未改动，项目页与既有测试保持通过 |

## 7. 测试与验证

- `test/metrics.test.mjs`：在既有会话统计用例中追加派生字段断言（`nativeTotal`、`observedToolCalls`、`jcodeShare`、`avgCallsPerSession`、`nativeFollowupRate`、`toolUsage` 的排序/份额/均字节、`firstSeenAt/lastSeenAt`）。
- `test/client.test.mjs`：新增 `summarizeUsageDashboard` 用例，覆盖正常快照、旧版缺派生字段兜底、非法值不伪造、`formatMetricsRate`，并断言页面源码确实渲染页签与关键看板节点（防止只加模型不渲染）。
- 全量 `npm test`、`node scripts/check-package.mjs`、真实核心 `node scripts/smoke.mjs` 在发布前执行，结果记录于 `CHANGELOG.md` 1.5.0 条目。

## 8. 后续方向（非 1.5.0 范围）

- 真实 agent 会话的采用度回放与阈值定稿（当前份额/转化率只反映已观测范围和固定 3 轮窗口）。
- 按工具/任务类型的更细漏斗（需要新增有界计数并评估隐私与存储成本）。
- 时间趋势（需要按天分桶的有界直方图，避免无界增长）。
- 看板截图与可访问性（ARIA 标签已用于份额条）的端到端 UI 验证；本机无法启动 DSH 桌面 UI 时以渲染函数与源码断言为回归门禁，不把“未在真实桌面 UI 目测”写成已验证。
