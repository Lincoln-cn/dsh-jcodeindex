# 实验报告：core+eager vs full+on-demand（10 任务，3.4.1 brief 口径）

日期：2026-12-25（2026-12-26 以 3.4.1 复测，数值不变）。本报告对应插件 1.5.1（内置 JCodeIndex 3.4.1），沿用 M3 的 10 任务方法并基于 3.4.1 的 brief 输出重新测量。脚本与原始 JSON 见 [scripts/benchmark/run.mjs](../scripts/benchmark/run.mjs)、[docs/benchmark-results.json](benchmark-results.json)。

> 结论先行：**没有真实模型/用户评测条件，不编造成功率或真实转化率，也不据此改变默认行为**。核心 3.3.0 起默认 brief 为 5 条 / 12 KB、暴露 `index.fresh` / `negative_claim_safe` 并支持 `summary_only:true` 与 `verify[]`，3.4.0 引入 `/v1/refresh` 控制面、3.4.1 修复并发 SQLite 忙锁与刷新收尾状态一致性，二者均沿用同一 brief 与工具 schema 契约；本轮无真实数据表明需要调整 `core+eager`、提示冷却 3 轮（`hintCooldownTurns=3`）或 SKILL ≤4000 字符。下列“实测”只指标为可直接测量的 MCP schema 与回放统计管线；“人工计划/模拟回放”均显式标注。

## 1. 方法与环境

- 完全离线、可复现：`node scripts/benchmark/run.mjs --out docs/benchmark-results.json`（JDK 21；可设 `JAVA_HOME`，不调用 LLM、不存代码内容、不上传任何数据）。
- 基准核心：随包官方 `java-code-indexer-3.4.1.jar`（GitHub Release v3.4.1 官方 CI 资产，字节数 25,713,936；SHA-256 `e27e83531cbf9b3816b18f79780d3c7e8040035cdada190771066eb431788a46`，完整路径见 [benchmark-results.json](benchmark-results.json) 的 `environment.jar`；与产物包内 JAR 相同）。
- 10 个代表性任务（内嵌于脚本）：① 符号引用影响面；② 接口实现与重写；③ 路由冲突排查；④ 单条路由处理函数定位；⑤ Bean 依赖注入关系；⑥ 条件装配评估；⑦ 配置键绑定与读取点；⑧ 配置绑定字段核对；⑨ 死代码候选审计；⑩ 半接线组件审计。

| 对比档位 | 启动策略 | 暴露工具 |
| --- | --- | --- |
| `core+eager`（默认） | 插件默认 `toolProfile=core`，`toolLoading` 由档位推导为 `eager` | 6 个决策型 facade |
| `full+on-demand` | `toolProfile=full`，`toolLoading` 推导为 `on-demand`（或显式配置） | 32 个底层工具（单项目；多项目 34） |

## 2. 实测：MCP tools/list schema 开销

由真实 JAR 启动两档 MCP 后调用 `tools/list` 实测（`schema_overhead.measured=true`）：

| 档位 | 工具数 | schema JSON 字节 | 估算 tokens（启发式） |
| --- | ---: | ---: | ---: |
| `core+eager` | 6 | 10,933 | 3,131 |
| `full+on-demand`（完整清单） | 32 | 46,702 | 13,636 |

- 完整清单下，core 档 schema 体积约为 full 档的 **1/4.27**（字节口径；绝对值因 3.3.0 起的 brief 字段与 `summary_only`/`verify` 等说明略增，3.4.0/3.4.1 未再变化，full 档底层工具清单与 3.2.0 相同，因此差距仍超过 4 倍）。
- `estimateTokens` 来自 `lib/proactive.js`，是粗略启发式而非真实 tokenizer；字节数是精确测量值。
- 对 `full+on-demand`：DSH 按需加载时初始上下文中的 schema 通常更小；上表衡量的是“若加载全部工具定义”的开销，也是 eager/full 该关心的上限。宿主 `load_tools` 加载器自身提示未计入。
- 路由规则（`buildRoutingGuidance()`）估算 249 tokens，满足插件 ≤250 tokens 的自守门禁；脚本同时记录其 section 名 `dsh-jcodeindex-routing`。

## 3. 人工计划（oracle plan）：10 任务调用次数

> **口径：模拟/人工计划，不是模型实跑轨迹。** 计划由脚本内嵌，代表“已知目标的确定性最小调用”；真实模型会走弯路、重试或混用原生工具。

| 档位 | 计划工具调用数（10 任务合计） | 涉及不同工具数 | 说明 |
| --- | ---: | ---: | --- |
| `core+eager` | 10 | 5 | 每个任务 1 次 facade（`jcode_impact`×2、`jcode_routes`×2、`jcode_beans`×2、`jcode_config`×2、`jcode_audit`×2） |
| `full+on-demand` | 17 | 15 | 需分别调用 `find_symbol`/`find_references`、`search_config`/`find_config_bindings`/`trace_config_key` 等底层工具；未计宿主 `load_tools` 次数 |

## 4. 模拟回放：度量与提示管线（构造性，不代表真实效果）

脚本用**真实的** `lib/metrics.js` 与 `lib/proactive.js` `createHintTracker`，按固定事件序列回放一个 core 会话和一个 full 会话（每个任务先执行脚本内嵌的“原生探针 grep/read”，再执行计划内 jcode 工具调用；core 有证据的任务中前 3 个追加一次同文件 `read`）：

| 会话（脚本回放） | jcode 工具调用 | 原生 grep / read | hints 展示→转化 | 同文件证据采纳 |
| --- | ---: | --- | ---: | ---: |
| `core+eager` | 10；文本共 1,817 字节 | grep 5 / read 8 | 5 → 4（模拟 80%） | 4 / 8（模拟 50%） |
| `full+on-demand` | 17（含 full 底层工具）；文本共 646 字节 | grep 5 / read 5 | 0（无 hint 语义） | 0 / 0（不可同口径比较） |

自 3.3.0 起回放记录：core 会话 `summaryOnlyCalls=0`（脚本仍走默认 brief）、`nativeFollowup` 为 grep 4 / read 8；full 会话为 `nativeFollowup` grep 4 / read 5；3.4.1 在真实官方 JAR 上复测，全部数值与 3.3.0 一致（`nativeFollowup` 等由固定脚本回放决定，不取自新核心的实时输出）。`jcodeBytes` 是估量级文本字节数而非真实 tokenizer 计数；由于两档的模拟调用计划与返回内容不同，字节数不能用来推断哪档更省，也不代表真实会话 token 成本。

- hints 由真实 tracker 的冷却/窗口逻辑产生（默认冷却 3 轮）；是否转化取决于紧随的 facade 调用是否匹配（例如 Bean 依赖任务的原生探针给出 `jcode_impact` 提示，但下一步调用的是 `jcode_beans`，故不计转化）。**回放数据是构造出来的，不能当作真实采纳率/转化率结论。**
- 同文件采纳的 4 次包含 3 次脚本显式同文件 read，以及 1 次后续任务的探针 read 恰好落在证据采纳窗口内（展示真实统计器的口径）。
- full 档调用计入 `jcodeCalls`/`jcodeByTool`（本轮修复：full 底层工具与 facade 同样按 jcode 工具计数；不参与只有 facade 才有的提示转化/证据采纳，因此 full 的 0/0 是定义差异而非“效果差”）。

## 5. 真实本地度量（可选）

`node scripts/benchmark/run.mjs --metrics-file <path>` 可读取本机 `DSH_HOME\jcodeindex\metrics.json` 聚合真实会话的 `totals`（jcode 调用、模式、提示转化、采纳、原生工具对比、审计报告计数，以及 3.3.0 起记录的 `jcodeBytes`/`jcodeBytesByTool`/`summaryOnlyCalls`/`nativeFollowup`）。默认不读取；本轮报告生成时未取得可用的真实用户遥测样本，因此 `real_local_metrics.measured=false`，**真实提示转化率/采纳率标记为未测**，不编造真实效果。插件设置页的“本地采用度量”面板与 **导出 JSON** 可直接导出该快照；数据只在本机、有界保留（默认 200 会话），不含代码内容/路径。

## 6. 未测项（不编造结论）

- 真实 LLM 在 10 任务上的成功率、返工率、首答质量；
- 真实 tokenizer 下的上下文 token 消耗（仅给出实测 JSON 字节与启发式估算）；
- 端到端延迟、费用、生成耗时；
- 真实用户会话的提示转化率与同文件证据采纳率（需真实遥测）；full 档底层工具没有 brief 证据/hint，采纳与转化无法与 facade 同口径对比；
- `on-demand` 模式宿主加载器的实际注入体积与加载次数。

## 7. 默认值定稿与依据

| 项 | 定稿 | 依据 |
| --- | --- | --- |
| 默认档位/加载 | `core` + `eager` | 实测 6 个 facade schema 字节 10,933，远小于 full 完整清单 46,702（4.27×）；人工计划中 core 每任务 1 次调用覆盖 10 类任务；full 保留为显式覆盖。无真实模型数据证明 on-demand 更优，维持 core 默认。3.4.1 保持 brief 默认 5 条 / 12 KB。 |
| 主动路由提示 | `promptGuidance=true` | 文本估算 249 tokens（≤250）；在 core 档+Java 工作区才注入，可关且注销；3.4.1 沿用 brief 路由优先 `summary_only`/默认 brief、已有证据不重读，无真实数据表明需关。 |
| 原生工具后置 hint | `proactiveHints=true`，每 3 轮最多 1 条（`hintCooldownTurns=3`），转化/采纳窗口各 3 轮 | 回放验证 cooldown 与窗口逻辑按设计工作；缺少真实转化率证据，不改默认频率。 |
| 本地度量 | `metricsEnabled=true`（仅本机、可关、有界） | 采集为元数据计数/哈希键/时间，无代码内容，不联网；关闭后不记录不写盘。只有积累真实本地数据后才可能调整默认值。 |
| SKILL | 保持 ≤4000 字符 | 门禁与测试强制；新增路由/度量说明后仍满足上限，无证据需扩长。 |

## 8. 复现命令

```powershell
$env:JAVA_HOME = 'D:\Java\eclipse-jdk-21.0.7.6'
node scripts/benchmark/run.mjs --out docs/benchmark-results.json
node --test test/metrics.test.mjs test/proactive.test.mjs
```
