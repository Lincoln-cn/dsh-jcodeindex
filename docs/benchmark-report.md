# 实验报告：core+eager vs full+on-demand（10 任务，3.9.1 / 插件 1.14.0 口径）

日期：2027-01-01。本报告对应插件 **1.14.0**（内置 JCodeIndex 3.9.1），沿用 M3 的 10 任务方法，使用随包真实 JAR 与真实 metrics/hint 管线重新测量。脚本与原始 JSON 见 [scripts/benchmark/run.mjs](../scripts/benchmark/run.mjs)、[docs/benchmark-results.json](benchmark-results.json)。

> 结论先行：**没有真实模型/用户评测条件，不编造成功率或真实转化率，也不据此声称采用率已经改善**。3.6.0 保持 6 个 core facade / 32 个单项目 full 工具和索引格式不变，重点修正证据与结论边界：配置 brief 保留命中绑定、精确/父键前缀/子绑定及 `value_reads:0` 的限度；死代码候选给出稳定原因码、三档复核分层与置信度/原因过滤；路由证据带 HTTP 方法、完整路径和真实 handler 方法；零结果直接说明 `negative_claim_safe`，`summary_only.counts` 区分匹配总数和返回项，游标可跨投影切换。3.7.0 新增 `jcode_impact(mode:"paths")` 有界多跳调用链（每跳 `kind`/`confidence`/`file:line`，附 `cycles`/`unresolved` 边界与 `entry_points` 入口汇总），不新增 facade、不改变 6 facade / 32 单项目 full 工具数量与索引格式；core 档 schema 因该 mode 的说明与参数由 13,338 字节增至 13,967 字节，full 档不变，默认档位与下述回放口径不变，所有数字以 3.7.1/1.9.1 随包 JAR 重新测量。3.7.1 / 插件 1.9.1 是缺陷修复版：修正 `jcode_impact paths` 在 `summary_only` 下的 answer/counts 不一致（#35）与 `precheck` 仅传 `symbol_name`/`interface_name`/`class_name` 时返回 JsonNull（#36），不改变工具数量、schema 与下述回放数字。3.8.0 / 插件 1.10.0 原地升级 `jcode_impact mode:"tests"` 为最小测试选择（breaking：移除旧 `related_tests` 字段与旧 tests 参数 `class_name`/`symbol_name`/`symbol_id`/`direction`；新增 `tests[]`/`selector`/`bucket`/`confidence`/`covers[]`/`weak_candidates[]`/`suggested_commands[]`），不新增 facade、full 工具数量与索引格式，core 档 schema 由 13,967 字节增至 15,576 字节（估算 4,007→4,500 token），full 档不变，默认档位与下述回放口径不变，所有数字以 3.8.1/1.11.0 随包 JAR 重新测量。3.8.1 / 插件 1.11.0 修复 #38–#42（`next` 恢复为 `{cursor}` 对象、`summary_only` 文案不再指向未返回字段、`changes_analyzed` 标记 `max_changes` 截断、生命周期（lifecycle）方法强覆盖测试类、`@Nested` 用 `Outer$Inner` 二进制名并沿外层类解析字段），索引格式升至 5；core 档 schema 由 15,576 字节增至 15,883 字节（估算 4,500→4,595 token），`jcode_impact` 单项由 5,356 增至 5,663 字节，full 档不变。3.8.2 / 插件 1.12.0 修复 #43–#46 与插件 #6–#8：控制面 overview 降级快照与只读超时 503 `control_timeout`、`snapshot_kind`/`commit_verified` 与收紧后的 `negative_claim_safe`、增量首查等待与 `stale_reason`/`waited_ms`/`next_retry_after_ms`、参数错误改 JSON-RPC -32602；插件自动索引有界退避重试、提示去重、`@Autowired` 等字段注入不再触发提示，度量 `facadeErrors` 细分为 `facadeParamErrors`/`facadeServerErrors`/`facadeTimeouts`。工具数量、schema 字节与回放口径均不变，仍以 3.8.2 随包 JAR 重测。3.9.0 / 插件 1.13.0 交付 #19（C3）：`jcode_config` 新增 `mode:"chain"`，full 档新增 `trace_config_chain`，一次输出配置条目（`config_entries`）、静态绑定（`bindings`）、有界链路（`chains`）、条件门线索（`conditional_usages`）与证据缺口（`gaps`）；core 档 schema 由 15,883 字节增至 **16,351** 字节（估算 4,595→4,735 token），full 档因新增该工具由 32 个、47,102 字节（13,747 token）增至 **33** 个、**50,428** 字节（14,718 token），两档字节比 **1/3.08**；回放口径、默认档位与人工计划不变。真实模型与用户数据仍未测。下列“实测”只指可直接测量的 MCP schema 与固定脚本回放；“人工计划/模拟回放”均显式标注，不能证明真实任务成功率、采纳率提升或 jairouter 的现场复测结果。

## 1. 方法与环境

- 完全离线、可复现：`node scripts/benchmark/run.mjs --out docs/benchmark-results.json`（JDK 21；不调用 LLM、不存代码内容、不上传数据）。
- 基准核心：随包 `java-code-indexer-3.9.1.jar`（由核心仓库 3.9.1 源码经离线 `mvn -o package` 构建，字节数 **25,851,771**；SHA-256 `d10a2c57c88ca7306776fac894b372f951c0538c153dc72885a271d56d67867c`；与插件 vendor 内 JAR 相同）。
- 10 个代表性任务（内嵌于脚本）：① 符号引用影响面；② 接口实现与重写；③ 路由冲突排查；④ 单条路由处理函数定位；⑤ Bean 依赖注入关系；⑥ 条件装配评估；⑦ 配置键绑定与读取点；⑧ 配置绑定字段核对；⑨ 死代码候选审计；⑩ 半接线组件审计。

| 对比档位 | 启动策略 | 暴露工具 |
| --- | --- | --- |
| `core+eager`（默认） | 默认 `toolProfile=core`，`toolLoading` 由档位推导为 `eager` | 6 个决策型 facade |
| `full+on-demand` | `toolProfile=full`，`toolLoading` 推导为 `on-demand`（或显式配置） | 33 个底层工具（单项目；多项目 35） |

## 2. 实测：MCP tools/list schema 开销

由真实 JAR 启动两档 MCP 后调用 `tools/list` 实测（`schema_overhead.measured=true`）：

| 档位 | 工具数 | schema JSON 字节 | 估算 tokens（启发式） |
| --- | ---: | ---: | ---: |
| `core+eager` | 6 | 16,351 | 4,735 |
| `full+on-demand`（完整清单） | 33 | 50,428 | 14,718 |

- 3.9.0 / 1.13.0 新增 C3 配置行为链：core 档 schema 由 15,883 增至 **16,351** 字节（估算 4,595→4,735 token），增量来自 `jcode_config` 新增 `mode:"chain"` 及其 `direction`/`depth` 参数与输出口径说明；full 档新增底层 `trace_config_chain` 后由 32 个、47,102 字节（13,747 token）增至 **33** 个、**50,428** 字节（14,718 token）；`jcode_impact` 仍为 5,663 字节。3.8.1 在 3.8.0 tests 契约之上补充说明：core 15,576→**15,883**（4,500→4,595 token），`jcode_impact` 5,356→**5,663**；3.8.2 未改动工具 schema，仍 15,883 / 47,102。
- 完整清单下，core 档 schema 体积约为 full 档的 **1/3.08**（字节口径，full 为 core 的 3.08 倍）。3.9.0/1.13.0：core schema 由 15,883 字节增至 **16,351** 字节（估算 4,595→4,735 token），full 档由 32 个、47,102 字节（13,747 token）增至 **33** 个、**50,428** 字节（14,718 token）；新增说明集中在 `jcode_config` 与 `trace_config_chain`。3.8.1 在 3.8.0 tests 契约之上补充 `changes_analyzed`、生命周期与 `@Nested` 口径及 `next` 对象形状（core 15,576→15,883；`jcode_impact` 5,356→5,663）；3.8.2 未改动工具 schema（15,883 / 47,102）。
- 3.9.1 / 1.14.0：核心为每个 facade 的 brief `evidence[]` 新增逐条 `verify` 命令（工具定义与 schema 字节未变），core 档仍为 **16,351** 字节 / 4,735 tokens、full 档 **50,428** / 14,718、`jcode_impact` 5,663 字节、1/3.08 不变；插件度量 v2 在回放 totals 中新增 `facadeNoEvidenceByFacade`、`adoptionIntervals`、`hintConversionInterval`、`summaryDrilldownRate`、`versions`、`facadeErrorRate` 等分面，回放 `jcodeBytes`（core 1,817 / full 646）、提示与原生跟随计数不变；核心 3.9.1 全量测试 793 通过。
- `estimateTokens` 来自 `lib/proactive.js`，是粗略启发式而非真实 tokenizer；字节数是精确测量值。
- 对 `full+on-demand`：DSH 按需加载时初始上下文中的 schema 通常更小；上表衡量的是“若加载全部工具定义”的开销。宿主 `load_tools` 加载器自身提示未计入。
- 路由规则（`buildRoutingGuidance()`）估算 **208 tokens**（≤250 预算），section 名为 `dsh-jcodeindex-routing`。1.7.0 写入当前工作区真实 `project`、`changes`/`precheck` 入口与低噪提示约束，1.8.0 保留同一路由规则且仍低于 250 token；1.9.0 新增 paths 指引后路由规则仍未改动，1.9.1 同样未改动；3.8.0/1.10.0 与 3.8.1/1.11.0 的 tests 模式指引未改动路由规则，仍为 208 tokens；3.8.2/1.12.0 同样未改动；3.9.0/1.13.0 的 chain 指引也未改动路由规则，仍为 208 tokens。

## 3. 人工计划（oracle plan）：10 任务调用次数

> **口径：模拟/人工计划，不是模型实跑轨迹。** 计划由脚本内嵌，代表“已知目标的确定性最小调用”；真实模型会走弯路、重试或混用原生工具。

| 档位 | 计划工具调用数（10 任务合计） | 涉及不同工具数 | 说明 |
| --- | ---: | ---: | --- |
| `core+eager` | 10 | 5 | 每个任务 1 次 facade（`jcode_impact`×2、`jcode_routes`×2、`jcode_beans`×2、`jcode_config`×2、`jcode_audit`×2）；人工最小计划未强制插入单独的 precheck 或 changes 调用 |
| `full+on-demand` | 17 | 15 | 需分别调用 `find_symbol`/`find_references`、`search_config`/`find_config_bindings`/`trace_config_key` 等底层工具；未计宿主 `load_tools` 次数 |

## 4. 模拟回放：度量与提示管线（构造性，不代表真实效果）

脚本用**真实的** `lib/metrics.js` 与 `lib/proactive.js` `createHintTracker`，按固定事件序列回放一个 core 会话和一个 full 会话（每个任务先执行脚本内嵌的原生探针 `grep`/`read`，再执行计划内 jcode 工具调用；有证据的任务中前 3 个追加一次同文件 `read`）：

| 会话（脚本回放） | jcode 工具调用 | 原生 grep / read | hints 展示→转化 | 同文件证据采纳 |
| --- | ---: | --- | ---: | ---: |
| `core+eager` | 10；文本共 1,817 字节 | grep 5 / read 8 | 2 → 2（模拟；1.5.x 固定脚本为 5 → 4） | 4 / 8（构造性） |
| `full+on-demand` | 17（含 full 底层工具）；文本共 646 字节 | grep 5 / read 5 | 0（无 hint 语义） | 0 / 0（不可同口径比较） |

- core 会话的关键实测指标：`jcodeCalls=10`、`jcodeBytes=1817`、`summaryOnlyCalls=0`、`nativeFollowup` grep 4 / read 8、`hintsShown=2`、`hintsConverted=2`、`facadeCalls=10`、`facadeErrors=0`（3.8.2 起另有 `facadeParamErrors=0`、`facadeServerErrors=0`、`facadeTimeouts=0` 三个细分）、`facadeNoEvidenceCalls=2`、`adoptionEligible=8`、`adoptionAdopted=4`。这里“实测”指在真实 metrics/tracker 代码上运行固定回放，**不是线上模型行为**；2/2 的模拟转化率不能外推为真实效果，也不表示采用了 1.7.0 新提示后真实转化率有所提高。
- `hintsByType` 记录了两个高置信提示桶：`unknown:jcode_impact:unknown -> {shown:1, converted:1}` 与 `unknown:jcode_config:unknown -> {shown:1, converted:1}`；`byFacade`、`byTrigger`、`byReason` 同步聚合。回放事件不含真实 DSH 的 `exec.tool` 元数据，因此 trigger/reason 为 `unknown`；真实会话的归因与脱敏单测覆盖 grep/read/配置读等形状。旧版把多次探针都提示，1.6.0 的 `classifyHint` 仅对高置信结构信号提示，所以固定脚本中的展示数下降；这不是生产环境的对照实验。
- full 会话：`jcodeCalls=17`、`jcodeBytes=646`、`nativeFollowup` grep 4 / read 5、`hintsShown=0`、`facadeCalls=0`；full 档没有 facade brief 的 hint/evidence 语义，其 0 是定义差异，不可与 core 同口径比较。
- `jcodeBytes` 是估量级文本字节数而非真实 tokenizer 计数；两档模拟返回内容不同，字节数不能推断哪档更省。

## 5. 真实本地度量（可选）

`node scripts/benchmark/run.mjs --metrics-file <path>` 可读取本机 `DSH_HOME\jcodeindex\metrics.json` 聚合成 `real_local_metrics`。本次写报告的命令未读取或上传真实用户遥测，因此结果仍为 `real_local_metrics.measured=false`，**真实提示转化率、采纳率与 3.8.1/1.11.0、3.8.2/1.12.0、3.9.0/1.13.0 上线后的采用率变化均未测**。`metrics.json` 只在本机、有界保留（默认 200 会话）；保留旧字段并继续记录 `hintsByType`、`byTrigger`/`byFacade`/`byReason` 与 `facadeCalls`/`facadeErrors`/`facadeNoEvidenceCalls`，不保存 `project`、路径、源码、查询或参数。1.10.0 与 1.11.0 不新增采集字段，也不修改度量默认值；1.12.0 在 `facadeErrors` 基础上新增 `facadeParamErrors`/`facadeServerErrors`/`facadeTimeouts` 三个细分计数（仍不保存源码、项目名、路径、查询或参数），默认值不变。

## 6. 未测项（不编造结论）

- 真实 LLM 在 10 任务上的成功率、返工率、首答质量；
- 真实 tokenizer 下的上下文 token 消耗（仅给出实测 JSON 字节与启发式估算）；
- 端到端延迟、费用、生成耗时（包括首查 3 秒等待对真实任务时延的影响）；
- 真实用户会话的提示转化率、同文件证据采纳率，以及 3.7.0/1.9.0、3.7.1/1.9.1、3.8.0/1.10.0、3.8.1/1.11.0、3.8.2/1.12.0 改动上线后的采用率增量（需真实遥测）；jairouter 开发 agent 的现场复测也尚未执行；
- `on-demand` 模式宿主加载器的实际注入体积与加载次数；
- full 档的同文件证据采纳/提示转化（full 工具没有 brief evidence 与 hint 语义）。

## 7. 默认值定稿与依据

| 项 | 定稿 | 依据 |
| --- | --- | --- |
| 默认档位/加载 | `core` + `eager` | 实测 6 个 facade schema 字节 15,883，仍明显小于 full 完整清单 47,102（2.97×）；人工计划中 core 每任务 1 次调用覆盖 10 类任务；full 保留为显式覆盖。3.8.1 的 schema 增量来自 `jcode_impact` 的 3.8.1 契约补充（`changes_analyzed`、生命周期/`@Nested` 口径、`next` 对象），仍保持 brief 默认 5 条 / 12 KB，无实测理由改变默认档位；3.8.2/1.12.0 的修复不触及 MCP schema（15,883 / 47,102）；3.9.0/1.13.0 新增配置行为链后 core 为 16,351 字节、full 为 50,428 字节（3.08×），仍远小于 full 完整清单，无实测理由改变默认档位。 |
| 路由规则 | `promptGuidance=true` | 文本估算 208 tokens（≤250）；在 core 档+Java 工作区才注入，可关且注销。1.7.0 起带当前工作区真实 `project` 并前移到计划/评审/改动前，同时保留单点 grep/read 边界；1.8.0/1.9.0/1.9.1/1.10.0/1.11.0/1.12.0/1.13.0 保留，无真实数据表明需关闭。 |
| 原生提示 | `proactiveHints=true`，`hintCooldownTurns=3` 为基础冷却；`hintAdaptiveCooldown=true`、`hintCooldownStep=1`、`hintMaxCooldownTurns=0`（表示基础值×4=12 轮） | 仅在受跟踪项目高置信信号上展示，带 `project` 与 `summary_only:true`；忽略未转化时退避，转化或恢复后回到基础值。回放验证分类、项目参数、冷却与分面计数按设计工作；真实效果未测，不据模拟数字宣称采用率提升。 |
| 本地度量 | `metricsEnabled=true`（仅本机、可关、有界） | 只记录计数/工具名/原因/时间/哈希会话键，不含源码、项目名、路径、查询或参数；证据采纳采用 3 轮窗口；分面字段向后兼容。 |
| SKILL | 保持 ≤4000 字符 | 门禁与测试强制；1.9.0 增补 `paths` 指引、1.9.1 更新版本口径与修复说明、1.10.0 增补 tests 最小测试选择指引、1.11.0 增补 3.8.1 修复口径并精简后仍为紧凑版（3,995 字符）；1.12.0 增补 3.8.2 的 overview 降级/超时、快照来源、等待提示、-32602 与提示/度量变化并继续精简至 3,967 字符（≤4000）；1.13.0 增补配置行为链指引并精简至 3,997 字符（≤4000）。 |

## 8. 复现命令

```powershell
$env:JAVA_HOME = 'D:\Java\eclipse-jdk-21.0.7.6'
node scripts/benchmark/run.mjs --out docs/benchmark-results.json
node --test test/metrics.test.mjs test/proactive.test.mjs
```
