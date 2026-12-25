# 实验报告：core+eager vs full+on-demand（10 任务，3.4.2 / 插件 1.6.0 口径）

日期：2026-12-26。本报告对应插件 **1.6.0**（内置 JCodeIndex 3.4.2），沿用 M3 的 10 任务方法，使用真实随包 JAR 与真实 metrics/hint 管线重新测量。脚本与原始 JSON 见 [scripts/benchmark/run.mjs](../scripts/benchmark/run.mjs)、[docs/benchmark-results.json](benchmark-results.json)。

> 结论先行：**没有真实模型/用户评测条件，不编造成功率或真实转化率，也不据此声称采用率已经改善**。3.4.2 新增多项目显式 `project`、`jcode_impact` 的 `mode:"precheck"` 与小增量首查最多等待 3 秒；插件 1.6.0 将路由规则前移到计划/改动前，原生提示仅在受跟踪 Java 项目的高置信结构信号上出现，并启用自适应冷却。下列“实测”只指可直接测量的 MCP schema 与固定脚本回放；“人工计划/模拟回放”均显式标注。结果仍带 `negative_claim_safe` 边界：索引非 fresh 或证据不足时，空结果不能证明无引用、无调用或未使用；首查等待只降低可吸收的往返，不改变这一证据规则。

## 1. 方法与环境

- 完全离线、可复现：`node scripts/benchmark/run.mjs --out docs/benchmark-results.json`（JDK 21；不调用 LLM、不存代码内容、不上传数据）。
- 基准核心：随包官方 `java-code-indexer-3.4.2.jar`（GitHub Release v3.4.2 官方资产，字节数 **25,721,953**；SHA-256 `9c68257c106892825e72e3cbcf766e330cd944821b49748dfbf7330d4e3ac405`；与产物包内 JAR 相同）。
- 10 个代表性任务（内嵌于脚本）：① 符号引用影响面；② 接口实现与重写；③ 路由冲突排查；④ 单条路由处理函数定位；⑤ Bean 依赖注入关系；⑥ 条件装配评估；⑦ 配置键绑定与读取点；⑧ 配置绑定字段核对；⑨ 死代码候选审计；⑩ 半接线组件审计。

| 对比档位 | 启动策略 | 暴露工具 |
| --- | --- | --- |
| `core+eager`（默认） | 默认 `toolProfile=core`，`toolLoading` 由档位推导为 `eager` | 6 个决策型 facade |
| `full+on-demand` | `toolProfile=full`，`toolLoading` 推导为 `on-demand`（或显式配置） | 32 个底层工具（单项目；多项目 34） |

## 2. 实测：MCP tools/list schema 开销

由真实 JAR 启动两档 MCP 后调用 `tools/list` 实测（`schema_overhead.measured=true`）：

| 档位 | 工具数 | schema JSON 字节 | 估算 tokens（启发式） |
| --- | ---: | ---: | ---: |
| `core+eager` | 6 | 11,220 | 3,218 |
| `full+on-demand`（完整清单） | 32 | 46,702 | 13,636 |

- 完整清单下，core 档 schema 体积约为 full 档的 **1/4.16**（字节口径）。3.4.2 在 core facade 说明中加入显式 `project`/`PROJECT_REQUIRED`、`precheck` 与首查等待契约，因此 core schema 由 10,933 字节增至 **11,220** 字节，估算由 3,131 增至 3,218 token；full 档底层工具清单未变，仍为 46,702 字节。
- `estimateTokens` 来自 `lib/proactive.js`，是粗略启发式而非真实 tokenizer；字节数是精确测量值。
- 对 `full+on-demand`：DSH 按需加载时初始上下文中的 schema 通常更小；上表衡量的是“若加载全部工具定义”的开销。宿主 `load_tools` 加载器自身提示未计入。
- 路由规则（`buildRoutingGuidance()`）估算 **237 tokens**（≤250 预算），section 名为 `dsh-jcodeindex-routing`。1.6.0 写入了改动前 `precheck`、工作区优先与低噪提示约束，仍低于 250 token。

## 3. 人工计划（oracle plan）：10 任务调用次数

> **口径：模拟/人工计划，不是模型实跑轨迹。** 计划由脚本内嵌，代表“已知目标的确定性最小调用”；真实模型会走弯路、重试或混用原生工具。

| 档位 | 计划工具调用数（10 任务合计） | 涉及不同工具数 | 说明 |
| --- | ---: | ---: | --- |
| `core+eager` | 10 | 5 | 每个任务 1 次 facade（`jcode_impact`×2、`jcode_routes`×2、`jcode_beans`×2、`jcode_config`×2、`jcode_audit`×2）；本轮计划未强制插入单独的 precheck 调用 |
| `full+on-demand` | 17 | 15 | 需分别调用 `find_symbol`/`find_references`、`search_config`/`find_config_bindings`/`trace_config_key` 等底层工具；未计宿主 `load_tools` 次数 |

## 4. 模拟回放：度量与提示管线（构造性，不代表真实效果）

脚本用**真实的** `lib/metrics.js` 与 `lib/proactive.js` `createHintTracker`，按固定事件序列回放一个 core 会话和一个 full 会话（每个任务先执行脚本内嵌的原生探针 `grep`/`read`，再执行计划内 jcode 工具调用；有证据的任务中前 3 个追加一次同文件 `read`）：

| 会话（脚本回放） | jcode 工具调用 | 原生 grep / read | hints 展示→转化 | 同文件证据采纳 |
| --- | ---: | --- | ---: | ---: |
| `core+eager` | 10；文本共 1,817 字节 | grep 5 / read 8 | 2 → 2（模拟；1.5.x 固定脚本为 5 → 4） | 4 / 8（构造性） |
| `full+on-demand` | 17（含 full 底层工具）；文本共 646 字节 | grep 5 / read 5 | 0（无 hint 语义） | 0 / 0（不可同口径比较） |

- core 会话的关键实测指标：`jcodeCalls=10`、`jcodeBytes=1817`、`summaryOnlyCalls=0`、`nativeFollowup` grep 4 / read 8、`hintsShown=2`、`hintsConverted=2`、`facadeCalls=10`、`facadeErrors=0`、`facadeNoEvidenceCalls=2`、`adoptionEligible=8`、`adoptionAdopted=4`。这里“实测”指在真实 metrics/tracker 代码上运行固定回放，**不是线上模型行为**；2/2 的模拟转化率不能外推为真实效果，也不表示采用了 1.6.0 新提示后真实转化率有所提高。
- `hintsByType` 记录了两个高置信提示桶：`unknown:jcode_impact:unknown -> {shown:1, converted:1}` 与 `unknown:jcode_config:unknown -> {shown:1, converted:1}`；`byFacade`、`byTrigger`、`byReason` 同步聚合。回放事件不含真实 DSH 的 `exec.tool` 元数据，因此 trigger/reason 为 `unknown`；真实会话的归因与脱敏单测覆盖 grep/read/配置读等形状。旧版把多次探针都提示，1.6.0 的 `classifyHint` 仅对高置信结构信号提示，所以固定脚本中的展示数下降；这不是生产环境的对照实验。
- full 会话：`jcodeCalls=17`、`jcodeBytes=646`、`nativeFollowup` grep 4 / read 5、`hintsShown=0`、`facadeCalls=0`；full 档没有 facade brief 的 hint/evidence 语义，其 0 是定义差异，不可与 core 同口径比较。
- `jcodeBytes` 是估量级文本字节数而非真实 tokenizer 计数；两档模拟返回内容不同，字节数不能推断哪档更省。

## 5. 真实本地度量（可选）

`node scripts/benchmark/run.mjs --metrics-file <path>` 可读取本机 `DSH_HOME\jcodeindex\metrics.json` 聚合成 `real_local_metrics`。本次写报告的命令未读取或上传真实用户遥测，因此结果仍为 `real_local_metrics.measured=false`，**真实提示转化率、采纳率与 1.6.0 上线后的采用率变化均未测**。`metrics.json` 只在本机、有界保留（默认 200 会话）；保留旧字段并向后兼容地增加 `hintsByType`、`byTrigger`/`byFacade`/`byReason` 与 `facadeCalls`/`facadeErrors`/`facadeNoEvidenceCalls`，不保存 `project`、路径、源码、查询或参数。

## 6. 未测项（不编造结论）

- 真实 LLM 在 10 任务上的成功率、返工率、首答质量；
- 真实 tokenizer 下的上下文 token 消耗（仅给出实测 JSON 字节与启发式估算）；
- 端到端延迟、费用、生成耗时（包括首查 3 秒等待对真实任务时延的影响）；
- 真实用户会话的提示转化率、同文件证据采纳率，以及 3.4.2/1.6.0 改动上线后的采用率增量（需真实遥测）；
- `on-demand` 模式宿主加载器的实际注入体积与加载次数；
- full 档的同文件证据采纳/提示转化（full 工具没有 brief evidence 与 hint 语义）。

## 7. 默认值定稿与依据

| 项 | 定稿 | 依据 |
| --- | --- | --- |
| 默认档位/加载 | `core` + `eager` | 实测 6 个 facade schema 字节 11,220，远小于 full 完整清单 46,702（4.16×）；人工计划中 core 每任务 1 次调用覆盖 10 类任务；full 保留为显式覆盖。3.4.2 保持 brief 默认 5 条 / 12 KB。 |
| 路由规则 | `promptGuidance=true` | 文本估算 237 tokens（≤250）；在 core 档+Java 工作区才注入，可关且注销。1.6.0 前移到计划/评审/改动前，同时保留单点 grep/read 边界；无真实数据表明需关闭。 |
| 原生提示 | `proactiveHints=true`，`hintCooldownTurns=3` 为基础冷却；`hintAdaptiveCooldown=true`、`hintCooldownStep=1`、`hintMaxCooldownTurns=0`（表示基础值×4=12 轮） | 仅在受跟踪项目高置信信号上展示，带 `project` 与 `summary_only:true`；忽略未转化时退避，转化或恢复后回到基础值。回放验证分类、项目参数、冷却与分面计数按设计工作；真实效果未测，不据模拟数字宣称采用率提升。 |
| 本地度量 | `metricsEnabled=true`（仅本机、可关、有界） | 只记录计数/工具名/原因/时间/哈希会话键，不含源码、项目名、路径、查询或参数；证据采纳采用 3 轮窗口。新增分面字段向后兼容。 |
| SKILL | 保持 ≤4000 字符 | 门禁与测试强制；1.6.0 更新路由、precheck、显式 project、低噪提示与度量说明后仍为精简版。 |

## 8. 复现命令

```powershell
$env:JAVA_HOME = 'D:\Java\eclipse-jdk-21.0.7.6'
node scripts/benchmark/run.mjs --out docs/benchmark-results.json
node --test test/metrics.test.mjs test/proactive.test.mjs
```
