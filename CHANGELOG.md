# Changelog

## 1.3.0 — 2026-12-25

- **升级内置核心到官方 JCodeIndex 3.3.0**（`vendor/java-code-indexer-3.3.0.jar`）。随包 JAR 为 GitHub Release v3.3.0 的官方 CI 资产（与 Release asset digest 一致）：字节数 `25,704,133`，SHA-256 `f7ea2dc71327dc5b4740bf0f9ebfa8426c5d78e6794be71efc4fc125da50bec9`，`--version` 输出 `java-code-indexer v3.3.0`。这是 core 档 brief 的省 token 与证据安全增强版：索引格式仍为 4、AST 证据版本 `"1"`，工具名/参数与 full 档 32/34 个底层工具保持不变，core 档仍为 6 个 facade；已有格式 4 索引无需迁移。
- **core 档 brief 默认更省**：默认 `limit` 降为 5（上限仍 200），默认字节预算为 12 KB（`12288`，实际取服务端与配置的较小值）；显式 `max_result_bytes` 或 `detail:"full"`/`verbose:true` 仍可取完整平铺字段。`summary_only:true` 返回精简信封 `answer`、`counts`（`total`/`returned`/`has_more`/`summary`/可选 `pagination`）、`verify[]`（最多 2 条 `git grep`/`read` 复核命令）、`next`、`index`、`truncated`，不含 `evidence`/`report` 或列表；`jcode_index` 透传原结果。`verify[]` 只在索引不 fresh、`total==0` 或证据不足时运行，已有证据不重复用原生 `grep`/`read` 读取。
- **证据安全标记**：brief 的 `index` 新增 `fresh` 与 `negative_claim_safe`，非 fresh 或正在刷新的 answer 会附带“零结果与未使用结论不可信”的提醒；fresh 零引用也会提示证据模式/ambiguous/unresolved 限制。`jcode_audit` 仍区分 `dead_code[]`（候选）与 `uncertain[]`（证据不足项，不是候选）。`jcode_config` 的 trace 接受 `config_key`（以及 `key`/`name` 别名），`bindings` 接受 `config_prefix`/`key`。
- **渲染、路由与度量**：`client.js` 的 facade 工具视图识别 3.3.0 的新信封：渲染 `counts` 摘要（`summary_only`）、`verify[]` 命令与 `index.fresh:false` / `index.negative_claim_safe:false` 时的醒目告警；`verbose` 仍取完整平铺字段。主动路由文本与随包技能改为先 `summary_only`/默认 brief 拿 `counts`/`answer`，再按需下钻，避免重复读取 facade 已返回的证据。本地度量新增 `jcodeBytes`、`jcodeBytesByTool`、`summaryOnlyCalls`、`nativeFollowup`（jcode 调用后 3 次工具调用内的原生 `grep`/`read`），仍完全离线、有界、可用 `metricsEnabled:false` 关闭且不保存代码内容或参数。
- **版本、文档与门禁**：`package.json`、`lib/runtime.js` 核心版本 `3.3.0` 与内置 JAR 路径/SHA-256/字节数、`lib/index.js`、`LICENSE`、测试期望同步到 1.3.0 / 3.3.0；原生托管下载与 `NATIVE_VERSION` 保持固定在官方 3.2.0（`NATIVE_RELEASE_BASE`/`NATIVE_USER_AGENT` 独立），不随内置 Java 核心升级而改变。`README.md`（保持 ≤12000 字符）、`README.zh.md`、`skills/jcodeindex/SKILL.md`（≤4000 字符）、`docs/SKILL-REFERENCE.md`（新增二·十一节）、`locale/en.json`、`locale/zh.json`、`scripts/check-package.mjs` 与 benchmark 报告同步更新。默认值经离线实验复核维持 `core+eager`、提示冷却 `hintCooldownTurns=3` 与精简技能；真实模型成功率未测，不编造结论。
- **验证**：插件 `npm test` **128** 项全部通过（`tests 128`、`pass 128`、`fail 0`，exit 0）；`node scripts/check-package.mjs` **152** 项全部通过（exit 0，打包 22 个文件）；`node scripts/benchmark/run.mjs --out docs/benchmark-results.json` 在真实官方 3.3.0 JAR 上 exit 0；`JAVA_HOME=D:\Java\eclipse-jdk-21.0.7.6 node scripts/smoke.mjs` 在 JDK 21.0.7 + 官方 3.3.0 JAR 上 exit 0：握手/health 均为 3.3.0，full 档单项目 32 / 多项目 34 工具，core 档仍为 6 个 facade（含 `summary_only` schema）；默认 brief 返回 `index.fresh:true`、`negative_claim_safe:true` 与 2 条证据，`summary_only:true` 仅返回 `counts{total:2,returned:1,has_more:true}`/`verify[]`（2 条）/`next.cursor`/`index`/`answer`，不含 `evidence`/`report`，原样回传游标第二页 `counts.total=2` 且 `next=null`；`verbose:true` 保留平铺字段；`jcode_config` key 别名、`jcode_audit` 与 `jcode_index` 透传正常；审计 CLI `all/both` 退出 0（`report_schema_version=1`、MD+JSON 可读）、非法类型退出 2、未索引退出 3；stale 入口触发 auto_refresh 且轮询回 fresh 仍通过。

## 1.2.0 — 2026-12-25

- **恢复托管原生运行时下载**：`lib/runtime.js` 的 `NATIVE_TARGETS` 接入官方 JCodeIndex 3.2.0 Release 的三个原生归档并把 `NATIVE_PUBLISHED` 置为 `true`，设置卡片/代码索引面板原有的「下载原生版」按钮与 `downloadNative` 控制动作现在可用（下载、进度、取消、SHA-256 校验、替换、写入 `runtime.json` 的既有流程不变）。目标固定为：`win32-x64` → `java-code-indexer-3.2.0-windows-amd64.zip`（33,175,635 字节，SHA-256 `60ea845c…7af49b`）；`linux-x64` → `java-code-indexer-3.2.0-linux-amd64.tar.gz`（33,436,368 字节，`21764351…9cee1f`）；`darwin-arm64` → `java-code-indexer-3.2.0-darwin-arm64.tar.gz`（33,090,678 字节，`a0d3b44d…b1e767`）。三个归档的大小与 SHA-256 均与官方 `checksums-3.2.0.sha256` 及 GitHub Release digest 一致；Windows 包解压后 `jindexer.exe --version` 实跑输出 `java-code-indexer v3.2.0`，Linux/macOS 包校验了归档条目、哈希及 ELF x86-64 / Mach-O arm64 文件头（本机为 Windows，未实际执行这两个平台的二进制）。未支持的平台（如 `win32-arm64`、`darwin-x64`）会得到明确的“未提供该平台原生版”提示，仍可用 Java 21+ 或 `nativePath`。运行时选择逻辑不变：`auto` 优先 Java 21+，`native` 使用下载后的托管可执行文件；下载请求 `user-agent` 更新为 `dsh-jcodeindex/1.2.0`。
- **测试与门禁**：`test/runtime.test.mjs` 改为断言三个目标的归档名、格式、可执行文件名、大小与 SHA-256 固定值，以及下载/未安装/不支持平台的新提示；`scripts/check-package.mjs` 改为校验三个目标已接入且文档不再声称禁用。`package.json`/README/本说明同步 1.2.0。

## 1.1.0 — 2026-12-25

- **升级内置核心到官方 JCodeIndex 3.2.0**（`vendor/java-code-indexer-3.2.0.jar`）。随包 JAR 使用官方 3.2.0 发布资产（与 GitHub Release 资产 digest 一致）：字节数 `25,702,237`，SHA-256 `c3510e0e51bf2919056ad7efd73879886851dd4313ba2a44e25ffc1fc9f50305`，`--version` 输出 `java-code-indexer v3.2.0`；旧 3.1.0 jar 已移除。索引格式仍为 4、AST 证据版本仍为 `"1"`，既有 3.1.0 索引可复用；工具仍为单项目 32 / 多项目 34（core 档 6 facade），公共输出参数、full 兼容契约与索引迁移逻辑不变。3.2.0 的规则校准随核心生效（详见核心 release notes 与 `plugin-integration-3.2.0.md`）：`framework_usage` 新增 reason `logback_xml_class`/`jackson_annotated_field`/`string_literal_mention`（后者归 `uncertain`）；audit CLI 的 dead-code/all 报告可含 `summary.by_type.framework_usage`、`framework_usage_total` 与 `findings[].type="framework_usage"`（框架/反射正向使用，不是死代码候选，不计入 dead_code 或 high/medium 统计；若只数死代码用 `summary.dead_code.*`）；半接线只把写动词前缀方法归 WRITE、框架注解 owner 整类跳过；配置 unbound 对容器/嵌套 POJO 键前缀放宽、Lombok owner 的 bound_but_unread 跳过。插件报告查看器按原文展示 MD/JSON（不做按类型重新计数），任务摘要的“项发现”为通用口径，`docs/SKILL-REFERENCE.md` 新增校准说明，原有 tool/facade 契约与报告 schema 1 不变。
- **本地离线采用度量（`metricsEnabled` 默认 `true`，可关闭）**：新增 `lib/metrics.js`，在宿主用 `tools/post-execute`/agent 生命周期按 session 记录各 JCodeIndex 工具调用数（core facade 与 full 底层工具都计入）、`eager`/`on-demand` 模式、hint 展示→3 轮内调用对应 facade 的转化、jcode 工具结果（证据文件）→3 轮内同文件原生 `read` 采纳率、受跟踪 Java 目标上原生 `grep`/`read` 调用对比、审计报告生成/打开与审计完成/失败数。只在本机 `DSH_HOME/jcodeindex/metrics.json` 保存有界计数（最多 200 个会话、待匹配窗口上限 200、计数饱和上限）、哈希后的会话键、工具名与时间等元数据；不联网、不上传、不存源码内容、提示词、文件路径、查询或参数。`metricsEnabled:false` 立即停止采集且不写盘；中心提供 `metrics`/`clearMetrics` 控制动作与快照。
- **设置页统计面板与 JSON 导出**：设置卡片新增「本地采用度量 / Local metrics (offline)」仅本机徽标、按模式/工具/原生工具/提示转化/同文件采纳/审计报告分组的统计，显示禁用提示，`metrics.json` 离线快照可一键「导出 JSON / Download JSON」（浏览器本地 blob 下载，无网络请求），支持刷新与清空；中英文 locale、配置表、`toolProfile` 默认 `core`+`eager` 等既有契约保持。
- **10 任务离线对比实验与默认值定稿**：新增可复现脚本 `scripts/benchmark/run.mjs`（`npm run benchmark -- --out docs/benchmark-results.json`）与报告 `docs/benchmark-report.md`/`docs/benchmark-results.json`。真实随包 JAR 启动两档 MCP 实测 `tools/list` schema 开销（core+eager 6 facade 9,614 字节/估算 2,748 tokens；full+on-demand 完整 32 工具清单 46,702 字节/估算 13,636 tokens，按字节 core 约为 full 的 1/4.86；启发式估算，不是 tokenizer 实测）；10 类代表性任务的人工最小调用计划标记为模拟口径（core 10 次/5 工具 vs full 17 次/15 工具）；提示与采纳指标为固定事件回放构造性数据，真实模型成功率、真实 tokenizer、真实用户转化/采纳率和 on-demand 加载体积未测，报告与 JSON 中显式标注 `measured`/未测项。依据现有证据维持默认 `core`+`eager`、`promptGuidance/proactiveHints:true`、提示冷却 3 轮（`hintCooldownTurns=3`）、`metricsEnabled:true`、SKILL ≤4000 字符；无真实数据时不调整默认值。
- **配置、设置页与文档/门禁同步**：`config` schema 新增 `metricsEnabled`（默认 true）；`locale/en.json`、`locale/zh.json` 简介更新说明本地度量与 3.2.0；`README.md`/`README.zh.md` 新增本地度量面板/JSON 导出、隐私边界、benchmark 报告、配置表项与默认值结论并保持精简长度（en ≤12000、zh 约 7000 字符）；`skills/jcodeindex/SKILL.md` 保持 ≤4000 字符并补充本地度量开关/不存源码/默认值依据；`docs/SKILL-REFERENCE.md` 新增「二·十、3.2.0 与插件 1.1.0：可信度、本地度量与默认值」；`LICENSE` 第三方声明更新为 3.2.0；`package.json` 1.1.0，打包 `lib/metrics.js`、`docs/benchmark-report.md`、`docs/benchmark-results.json` 与官方 `vendor/java-code-indexer-3.2.0.jar`；`scripts/check-package.mjs` 更新 JAR 校验、运行时/host/client/locale/SKILL/参考手册/README 版本与 M3 守门（度量、benchmark 真实/模拟口径、默认值与未测声明）；测试新增 `test/metrics.test.mjs` 并扩展 proactive/config/plugin-m2/audit/runtime/control/overview/client 用例（总数见验证）。
- **原生运行时下载状态**：本插件 1.1.0 的托管原生下载保持禁用（`lib/runtime.js` 中 `NATIVE_TARGETS={}`、`NATIVE_PUBLISHED=false`，本轮未改下载代码）。核心 3.2.0 官方 Release 已包含官方 `darwin-arm64` 等原生归档，但这些可执行文件未在本插件中接入与校验，因此不恢复托管下载；运行时继续使用 Java 21+（推荐），或由用户通过 `nativePath` 显式指定兼容的已有可执行文件。中英文 README 已同步说明。
- **验证**（JDK `D:\Java\eclipse-jdk-21.0.7.6` + 官方 3.2.0 JAR（25,702,237 字节、SHA-256 `c3510e0e…f50305`，与 Release 资产一致））：`npm test` **126** 项全部通过（`tests 126`、`pass 126`、`fail 0`，exit 0）；`node scripts/check-package.mjs` **144** 项全部通过（exit 0，22 个打包文件，内置官方 jar 3.2.0）；`node scripts/benchmark/run.mjs --out docs/benchmark-results.json` exit 0：真实 `tools/list` 实测 core+eager 6 个 facade schema 9,614 字节/估算 2,748 tokens，full+on-demand 32 工具 46,702 字节/估算 13,636 tokens（路由规则估算 216 tokens），人工计划调用 core 10 次/5 工具 vs full 17 次/15 工具，真实度量未测（`real_local_metrics.measured=false`）；`JAVA_HOME=D:\Java\eclipse-jdk-21.0.7.6 node scripts/smoke.mjs` exit 0：真实 `java-code-indexer 3.2.0` 进程上 full 单项目 32 工具、多项目 34 工具、默认 core 档 6 个 facade 与分页/verbose/错误形态通过；audit CLI `all/both` 退出 0（回执 `ok`/`report_schema_version=1`/`findings_total=6`，MD+JSON 报告各 1 份可读），未知审计类型退出 2、无索引退出 3（`error=index_unavailable`、`files=[]`、未生成报告/数据库），非法 `JINDEX_TOOL_PROFILE` 被核心拒绝 exit 1；`auto_refresh`（`watch.enabled=false`）修改源文件后 `jcode_impact` 返回 `index.state=stale`、`refreshing=true`、`index_notice.state=stale/indexing=true`，轮询 `jcode_index status` 回到 fresh/AST 完整后再次查询 `find total=3`、`refreshing=false`、`index_notice` 消失。

## 1.0.0 — 2026-12-25

- **升级内置核心到官方 JCodeIndex 3.1.0**（`vendor/java-code-indexer-3.1.0.jar`）。随包 JAR 来自官方 Release workflow（run 51643601956）的 fat-jar artifact，与 [v3.1.0 官方 GitHub Release](https://github.com/Lincoln-cn/JCodeIndexer/releases/tag/v3.1.0) 的 `java-code-indexer-3.1.0.jar` 资产一致：**25,694,387 字节**，SHA-256 `e9313491a5312161d264edd46f6367c41b47d803fdd7d408b15c4ce230d76921`，`java -jar ... --version` 输出 `java-code-indexer v3.1.0`。本机 `mvn` 产物的字节与官方 CI 构建不同，vendor 与门禁以官方资产为准。
- **核心 3.1.0 新契约：自动刷新与索引提示**。`auto_refresh` 默认 `true`：full 档查询工具与 core 档 5 个业务 facade 在索引 `empty`/`stale`/`legacy` 时后台单飞刷新，本次响应 `index.refreshing:true` 并可带顶层 `index_notice`（`state/indexing/message`），表示结果可能基于旧索引、并非失败；`refreshing:false` 不代表 fresh。`jcode_index` status/reindex 不触发自动刷新。工具 schema/输出字段、工具数（core 6 facade；full 单项目 32 / 多项目 34）、索引格式 4 均保持不变。
- **插件适配自动刷新**：core facade 解析层与结果卡片读取 `index.refreshing`、`index_notice`，展示“刷新中/索引已过期/索引为空”等可见提示，避免把后台刷新中的空结果当最终结论；技能、完整参考、README、locale 与设置占位同步说明。
- **主动引导（proactive routing）**：对 Java/Spring 工作区（`pom.xml`、`build.gradle(.kts)`、`build.xml`、`ivy.xml`、`settings.gradle(.kts)` 或源码中的 `.java`；限深扫描并跳过构建/依赖目录），`agent/created` 时在 `core` 档向该 agent 的 system prompt 注入 ≤250 tokens 的简短路由规则（仅 Java 任务生效、工具名+触发场景、“单点查找用 grep/read”、游标/旧索引约束）。设置 `promptGuidance:false` 可关闭；agent 销毁、设置热更新或插件卸载时正确注销 section；非 Java 工作区、`full` 档不注入。
- **自动索引预热与状态注入**：`autoIndex`（默认 `true`）在 Java/Spring 工作区首次出现于会话时后台确保索引存在/更新，完成后通过 `agent.inject` 注入一行状态（已就绪提交行，或“后台重建中，结构查询暂不完整”，失败时给出原因）；未跟踪或已配置项目可安全预热，缺失/损坏索引走受管恢复；不自动预热非 Java 工作区或 `autoIndex:false`。
- **原生工具后置提示（post-execute hints）**：拦截 DSH `tools/post-execute` 观察原生 `grep`/`read`：命中 `.java`、`application*.yml|yaml|properties` 或 `pom.xml` 且形态为全仓引用/实现/路由/配置/审计时，在 `additionalContexts` 追加一条单行 `[JCodeIndex]` 提示（指明应调用的 `mcp__jcodeindex__jcode_*` facade 及参数；不替换/改写原工具结果，下游错误/结果原样传递）。每个 agent 以工具步骤为一“轮”，同一轮只提示一次，`hintCooldownTurns`（默认 3，1–50）轮内最多 1 条；嵌套调用、错误结果、非 Java 工作区不发提示；`proactiveHints:false` 可关闭。记录展示→后续调用转化指标（`hintsShown/hintsConverted/facadeCalls/byFacade`）并通过控制面 overview/status 暴露。
- **一键审计与报告**：Code Index 面板新增审计菜单/按钮（死代码审计 `dead-code`、半接线组件 `half-wired`、配置审计 `config`、全部 `all`），后台运行随包核心 3.1.0 的 `audit` CLI（`--project-root`、`--data-dir <root>/.jindexer`、`--format md|json|both`、`--out`），显示进度/耗时与错误；完成后列出 `reportsDir`（默认 `.jindexer/reports`）下生成的 MD/JSON 报告，可在面板弹窗打开原文。自动为 `.git` 仓库把报告目录加入 `.gitignore`（已忽略或已有规则不重复）；报告路径/文件名校验防穿越；CLI 退出码 0 成功、2 参数/配置错误、3 索引不可用（提示先建索引，不生成报告）、1 其他运行错误均如实呈现；成功解析末行 JSON 回执（`report_schema_version:1`、`files`、`findings_total`），stale 索引的 `limits` 提示作为 warning 展示、不当失败。审计任务支持取消/超时及插件 dispose 清理。
- **新配置**：`autoIndex:true`、`proactiveHints:true`、`promptGuidance:true`、`reportsDir:".jindexer/reports"`、`hintCooldownTurns:3`；设置卡片新增“主动协助”分组（三个开关与审计报告目录校验）并通过热更新应用到 MCP/agent 钩子；中英文 locale、`README.md`、`README.zh.md`、`skills/jcodeindex/SKILL.md`（≤4000 字符）、`docs/SKILL-REFERENCE.md`（新增 3.1.0 与插件 1.0.0 小节）同步。
- **工程与校验门禁**：新增 `lib/proactive.js`（路由文本、Java 工作区判定、报告/提示助手与 hint 统计）、`test/proactive.test.mjs`、`test/audit.test.mjs`、`test/plugin-m2.test.mjs`；`scripts/check-package.mjs` 更新官方 JAR 3.1.0 大小/SHA-256、运行时/User-Agent/描述版本、M2 文档/token/打包/门禁；`scripts/smoke.mjs` 更新版本并补充真实核心 3.1.0 自动刷新/审计 CLI 验证。
- **验证**（2026-12-25，JDK 21.0.7）：`npm test` **118** 项全部通过（`tests 118`、`pass 118`、`fail 0`，退出码 0，覆盖新增主动引导/审计/插件钩子测试）；`node scripts/check-package.mjs` **126** 项全部通过（退出码 0，打包 19 个文件、内置官方 3.1.0 JAR）；`JAVA_HOME=D:\Java\eclipse-jdk-21.0.7.6 node scripts/smoke.mjs` 真实进程 smoke 全部通过（退出码 0，日志 50 行，末尾为 `smoke 全部通过（full 档单/多项目 + 默认 core 档 facade，真实 JCodeIndex 3.1.0 进程）`）：握手 `serverInfo.version=3.1.0`；full 档单项目 32 / 多项目 34 工具，默认 core 档 6 个 facade 且 eager（`JINDEX_TOOL_PROFILE=core`）；`jcode_index` 空索引 → reindex succeeded → fresh/格式 4/AST 完整；`jcode_impact` 游标翻页、verbose 兼容、`jcode_config` key 别名、`fields`/非法档位错误形态均符合预期；新增 audit CLI 真实校验：`all`/`both` 退出 0，末行 JSON 回执 `ok:true,exit_code:0,report_schema_version:1,findings_total:6`，MD+JSON 各 1 份可读，未知审计类型退出 2 且 stderr 带 `[audit] 参数错误`，无索引项目退出 3 且回执 `error:"index_unavailable",files:[]`、不生成报告/索引库；新增 auto_refresh 真实校验（夹具写 `.jindexer/config.yaml` 关闭 watcher）：改写源文件后 `jcode_impact` 返回 `index.state=stale,index.refreshing=true,index_notice.state=stale/indexing=true` 且提示非空（本次结果仍基于旧索引），轮询 `jcode_index status` 到 `fresh`/AST 完整/非 refreshing 后再次查询 `jcode_impact` 得 `index.refreshing=false`、无 `index_notice`、`find` 引用总数由 2 更新为 3。

## 0.9.0 — 2026-12-25

- **升级内置核心到 JCodeIndex 3.0.1**（`vendor/java-code-indexer-3.0.1.jar`）。随包 JAR 与 [v3.0.1 官方 GitHub Release](https://github.com/Lincoln-cn/JCodeIndexer/releases/tag/v3.0.1) 的 `java-code-indexer-3.0.1.jar` 资产逐字节一致：**25,663,589 字节**，SHA-256 `29ee1c569c06f0e69bfdad9816da8aa3c66082f6673f5a5256adff1c61408a1b`，`java -jar ... --version` 输出 `java-code-indexer v3.0.1`。（本机 `target` 构建 25,663,627 字节 / SHA-256 `b3b36dfb…a57c` 与发布资产字节不同，是打包时间戳导致的非可复现差异；随包与门禁以官方 Release 资产为准。）
- **核心 3.0.0 的新工具档位 `tool_profile`**：`core` 档只暴露 6 个任务 facade `jcode_impact` / `jcode_routes` / `jcode_beans` / `jcode_config` / `jcode_audit` / `jcode_index`，返回紧凑 brief 信封（`answer`、`evidence[]`、`next.cursor`、`index`、`truncated`、`report`）；`verbose:true`/`detail:"full"` 时在信封外附带完整底层平铺字段。`full` 档保留单项目 32 / 多项目 34 个底层工具；索引格式仍为 4、AST 证据版本 `"1"`。游标是不透明字符串，只能把 `next.cursor` 原样回传给同一 facade 与相同查询参数。
- **插件默认轻量启动与配置**：设置新增 `toolProfile`（`core` 默认 / `full`），按档位向 MCP 子进程显式注入 `JINDEX_TOOL_PROFILE=core|full`；`toolLoading` 未显式配置时按档位推导（`core` → `eager`，启动即直接加载 6 个 facade，不需要 `load_tools`；`full` → `on-demand`）。显式保存的 `toolLoading` 继续生效；需要全部底层工具时把 `toolProfile` 切到 `full`。单/多项目启动计划统一携带解析后的启动 env。
- **工具结果渲染/解析层**：`client.js` 为 6 个 `mcp__jcodeindex__jcode_*` 工具注册 `tool.call.toolview` 自定义视图，解析 brief 信封并展示 `answer`、带文件/行号/符号类型的 `evidence`、`next.cursor` 续页提示、索引状态与 `report` 摘要；`verbose`/`detail:"full"` 时保留原始 full 结果回退；对顶层 JSON-RPC `error.message` 显示可读错误与提示（如 `tool_not_available_in_core_profile` / `tool_not_available_in_full_profile` / `invalid_fields` / cursor 不匹配）。纯解析函数同时暴露给测试。
- **技能瘦身**：`skills/jcodeindex/SKILL.md` 从约 31 KB 精简为 **2,794 字符 / 4,209 字节**（门禁 ≤ 4000 字符），聚焦何时使用、6 个 facade 的决策流程、三个最小示例、brief 输出与 `next.cursor` 翻页；完整工具/字段/排错手册移至 `docs/SKILL-REFERENCE.md`（32,388 字符）并随 npm 包发布（`package.json#files`）。
- **核心 3.0.1 行为修复已在插件侧验证并写入文档**：`jcode_config` 接受 `key` 别名（`trace → config_key`、`bindings → config_prefix`）；非法 `JINDEX_TOOL_PROFILE` 不再静默回落 `full`，核心以可读错误退出（code 1，`配置文件无效 (JINDEX_TOOL_PROFILE): tool_profile 只能是 full 或 core…`）；brief 末页 `next:null`/`truncated:false` 时 `answer` 不再提示“用 next.cursor 继续”（如“找到 2 条引用。”）。
- **文档、locale 与门禁**：中英文 README、`locale/zh.json`、`locale/en.json` 描述、`LICENSE`、运行时版本/User-Agent/内置 JAR 路径与测试期望同步到插件 0.9.0 / 核心 3.0.1；中英 locale 描述保持 ≤600 字符；`scripts/check-package.mjs` 更新官方 JAR 字节数/SHA-256、0.9.0 默认 `core`+`eager`/full 覆盖/env 注入、`toolview` 与解析层、SKILL ≤4000 字符及 `docs/SKILL-REFERENCE.md` 打包/内容守门。
- **验证**：插件 `npm test` **98** 项全部通过（`tests 98`、`pass 98`、`fail 0`，约 3.3 s）；`node scripts/check-package.mjs` **116** 项全部通过；`node scripts/smoke.mjs`（JDK 21.0.7 + 随包官方 3.0.1 JAR，真实进程）退出码 0：握手 `serverInfo.version = 3.0.1`；`full` 档单项目 32 / 多项目 34 工具且既有依赖/配置/AST/工作区断言全部通过；默认 `core` 档 `tools/list` 恰为 6 个 facade（无 `load_tools` 步骤），`jcode_index` 从 empty 经 `reindex` → `succeeded` → `fresh`/format 4/AST 完整；`jcode_impact` 以 `next.cursor` 翻页 line 6→7，末页 `answer="找到 2 条引用。"`；`verbose:true` 同时返回信封与 `references`/`total`/`evidence_mode`；`jcode_config` 的 `key` 别名使 trace 命中 `application.yml:2`、bindings 正常；非法 `fields` → `-32603 invalid_fields`、core 档调 `find_symbol` → `-32602 tool_not_available_in_core_profile`、非法 `JINDEX_TOOL_PROFILE` → exit code 1 且 stderr 文案正确。

## 0.8.0 — 2026-12-20

- **升级内置核心到 JCodeIndex 2.9.0**（`vendor/java-code-indexer-2.9.0.jar`）。随包 JAR 与 [v2.9.0 官方 GitHub Release](https://github.com/Lincoln-cn/JCodeIndexer/releases/tag/v2.9.0) 的官方发布资产一致：25,650,396 字节，SHA-256 `820ddb0a6f0147fbd8bacf69c3aa370b302541ad184f8036a64f158d300a5279`，`--version` 输出 `java-code-indexer v2.9.0`。
- **纯修复版，契约不变**：MCP 工具仍为单项目 32 个、多项目 34 个；经 OutputShaper 整形的列表工具仍为 26 个；无新工具、无新公共输出字段；索引格式仍为 4、AST 证据版本 `"1"`。已有格式 4 索引无需强制重建（核心首次打开旧库会自动迁移 `dependencies.type` 的 CHECK 约束，使 `IVY` 合法，迁移幂等）；新增的 `build.xml`/`ivy.xml` 依赖只有重新索引后才出现。
- **新增 Ant/Ivy 静态依赖解析**：`find_dependencies` 的 `dep_type` 取值扩展为 `"POM"` / `"GRADLE"` / `"IVY"`，索引 `ivy.xml` 与 `build.xml` 内联的 Ivy `<dependency org/name/rev|revConstraint|version/conf/classifier>`（不执行 Ant；`fileset`/`pathelement`/`file` 不计入；不自动发现 Ant 多模块）；`scope` 按 `conf` 启发式映射（含 `test`→`test`、`provided`/`system`→`provided`、`runtime`→`runtime`、其余→`compile`）；`ivy.xml` 缺 `org` 回退 `<info organisation>`。根存在 `build.xml`/`ivy.xml` 或索引中已有 IVY 依赖时，`find_dependencies` 响应新增 `notice` 说明静态解析限制；旧库迁移后依赖 `type` 可为 `"IVY"`。
- **配置解析修复**：YAML `config_entries[].line` 精确指向各嵌套叶子键自身行号（同名叶子不再串行）；`.properties` 支持 `=`/`:`/空白分隔、`#`/`!` 注释、奇数反斜杠续行（行号取逻辑行起始行）、`\uXXXX` 转义与 UTF-8 BOM；`.env` 剥离小写 `export ` 前缀，未加引号值保留 `#frag`/`#fff`、仅在前面有空白的 `#` 才开始行内注释，引号内 `#` 保留，空值为 `""`。
- **技能与文档**：`skills/jcodeindex/SKILL.md` 更新至 2.9.0（契约计数、`dep_type:"IVY"`、`notice`、默认 `include_patterns` 增加 `**/build.xml`/`**/ivy.xml`、配置解析修复与排错）；`README.md`、`README.zh.md`、`locale/en.json`、`locale/zh.json` 与设置占位、`LICENSE` 第三方声明同步到 0.8.0 / 2.9.0 并补充行为说明。
- **版本与校验门禁**：`package.json`、运行时默认下载地址/User-Agent、内置 JAR 路径与 SHA-256/字节数、技能必含 token、`scripts/check-package.mjs` 2.9.0 行为文档守门与官方资产校验均更新到 0.8.0 / 2.9.0；`scripts/smoke.mjs` 新增 Ant/Ivy 与配置解析真实断言。
- **验证**：插件 `npm test` **92** 项全部通过（`tests 92`、`pass 92`、`fail 0`，退出码 0）；`node scripts/check-package.mjs` **107** 项全部通过（退出码 0，`dsh-jcodeindex@0.8.0`，打包 14 个文件，内置 jar 2.9.0）；`node scripts/smoke.mjs` 在真实 Java 21.0.7 + 随包 JCodeIndex 2.9.0 JAR 上单/多项目全部通过（退出码 0，约 34 秒）：握手 `serverInfo.version = 2.9.0`，工具数单项目 32 / 多项目 34，索引格式 4 fresh，单项目 reindex processed=11 文件、symbols=7；`find_dependencies` `query:"*"` total=12（POM 2 + GRADLE 5 + IVY 5），`dep_type:"IVY"` total=5 且 conf 映射 compile/test/runtime/provided 正确、缺 org 回退 `info.organisation`、`revConstraint` 与 classifier 正确、`notice` 说明 Ant 静态解析限制（`total=0` 时也提示未解析到匹配依赖）；2.9.0 配置解析断言：YAML 同名叶子 `first.name` 行 2 / `second.name` 行 4，`.properties` BOM+反斜杠续行得 `hello world`（逻辑起始行 2）、`\uXXXX` 得 `你好`，`.env` 的 `export` 前缀、`#frag`/`#fff`、引号内 `#` 与空值均按契约解析；非法 `dep_type` 文案为 `POM、GRADLE 或 IVY` 并由顶层 JSON-RPC error 呈现。

## 0.7.7 — 2026-12-20

- **升级内置核心到 JCodeIndex 2.8.0**（`vendor/java-code-indexer-2.8.0.jar`）。随包 JAR 与 [v2.8.0 官方 GitHub Release](https://github.com/Lincoln-cn/JCodeIndexer/releases/tag/v2.8.0) 的官方发布资产一致：25,642,458 字节，SHA-256 `09b0fddd92e87044c46816817142a9ff7f78df66457beebed5bd97801f0ef659`，`--version` 输出 `java-code-indexer v2.8.0`。说明：本地 `target/java-code-indexer-2.8.0.jar` 是同源构建（25,642,497 字节，SHA-256 `53f423044d3b98cc8ec7d36387d03aca4be76903c09032262e6eff0b6187d7f3`），GitHub Release 工作流的 fix multi-release JAR 步骤会重新打包，最终官方资产为上述 25,642,458 字节版本，本插件以官方发布资产为准。
- **纯修复版，契约不变**：工具仍为单项目 32 个、多项目 34 个；经 OutputShaper 整形的列表工具仍为 26 个；索引格式 4、AST 证据版本 `"1"`、MCP 工具 schema/响应字段/配置项与索引迁移逻辑均无变化。已有 2.7.0 的格式 4 索引无需重建。
- **`find_dependencies` 只列 Maven 项目自身直接依赖**：不再包含 `dependencyManagement`、POM `<build><plugins>` 的插件依赖、`<profiles>` 依赖或 `<exclusions>` 排除项。Gradle 修复旧式命名参数（`implementation group: 'g', name: 'a', version: 'v'`）、真实作用域映射（`runtimeOnly`→`runtime`、`compileOnly`→`provided`、`testImplementation`/`testRuntimeOnly`→`test` 等）与 `gradle.properties` 点号变量解析。
- **`search_config` / `find_dependencies` 真实分页**：接受 `limit`/`offset`，`total` 为真正的 `COUNT(*)`，有更多时返回 `next_offset`；`query` 中 `%`/`_`/`\` 按字面量匹配（`find_dependencies` 的 `query:"*"` 仍为全部）。注意 `search_config` 的 `content` 是整份文件原文：同一文件任一命中都会返回该文件的全部条目，按 `key` 定位更精确。
- **非法参数与严格布尔**：非法 `limit`/`offset`、`dep_type` 等现在返回 MCP 顶层 JSON-RPC `error` 对象（客户端直接呈现可读的 `error.message`），不再是 `result.isError`；YAML 未加引号整数 `1`/`0` 在布尔位被严格拒绝（`config_error`）；旧版平铺配置别名可与同一小节共存。
- **技能与文档**：`skills/jcodeindex/SKILL.md` 更新至 2.8.0，新增「二·七、2.8.0 修复后的查询、分页与错误语义」并同步 `search_config`/`find_dependencies` 速查与排错；`README.md`、`README.zh.md`（新增 2.8.0 行为修复、排错表与内置资产校验）、`locale/en.json`、`locale/zh.json`、设置占位、LICENSE 与 `package.json` 同步到 0.7.7 / 2.8.0。
- **版本与校验门禁**：`package.json`、运行时默认下载地址/User-Agent、内置 JAR 路径与 SHA-256/字节数、技能必含 token、测试期望均更新；`scripts/check-package.mjs` 新增 2.8.0 行为文档守门与官方资产校验。
- **验证**：插件 `npm test` **92** 项全部通过（`tests 92`、`pass 92`、`fail 0`）；`node scripts/check-package.mjs` **104** 项全部通过；`node scripts/smoke.mjs` 在真实 Java 21.0.7 + 随包 JCodeIndex 2.8.0 JAR 上单/多项目全部通过（约 28 秒）：握手 `serverInfo.version = 2.8.0`，工具数单项目 32 / 多项目 34，索引格式 4 fresh；真实夹具 `find_dependencies` `query:"*"` total=7（POM 2 + GRADLE 5，命名参数与 `gradle.properties` 点号变量解析正确，`runtimeOnly→runtime`、`compileOnly→provided`、`testImplementation→test`），`limit:2` 时 `total=7`、`next_offset=2` 续页；`search_config` `query:"server"` total=2、`limit:1` 两页 `returned=1+1`、`next_offset=1` 且 `content` 为整份原文；`%`/`_`/反斜杠按字面量无命中；非法 `dep_type` 与 `limit:0` 返回顶层 JSON-RPC error 且 `error.message` 可读。

## 0.7.6 — 2026-12-20

- **升级内置核心到 JCodeIndex 2.7.0**（`vendor/java-code-indexer-2.7.0.jar`）。随包 JAR 与 [v2.7.0 官方 GitHub Release](https://github.com/Lincoln-cn/JCodeIndexer/releases/tag/v2.7.0) 的 `java-code-indexer-2.7.0.jar` 资产一致：25,630,669 字节，SHA-256 `8ea7fd6367b527313e9f7f888e0b009cf1163646ef06ff7ed358461afb4f390b`，`--version` 输出 `java-code-indexer v2.7.0`。插件侧仍用 Java 21+ 运行内置 JAR；上游 2.7.0 原生归档未接入托管下载（保持禁用）。
- **工具从 33 增至 34（单项目 32、多项目 34）**：核心新增 `audit_config_tree` 全量配置树审计（未绑定配置键 `unbound_config_keys[]` 与已绑定但未被读取的字段 `bound_but_unread_fields[]`），插件按需加载直接透传核心工具清单，无需修改注册代码；2.7.0 还由核心自动向列表工具注入公共输出参数（OutputShaper 整形工具 25→26）。设置卡片、技能与 README 的工具数同步为 32/34。
- **`detect_dead_code` 新契约**：`framework_usage[]` 与 `read_write_asymmetry[]` 始终返回（没有 `include_framework_usage`/`include_read_write_asymmetry` 参数，仅 `uncertain[]` 受 `include_uncertain` 控制）；新增 `export:true` 导出完整报告、`summary.framework_usage_total`/`framework_usage_by_reason`/`read_write_asymmetry_total`、逐候选 `confidence_reason`/`verify_commands` 与 `evidence.prod_refs`/`test_refs`/`last_test`。插件不解析/重写这些工具结果（核心原样返回），技能、README 与包自检守门同步说明与验证这些字段；`framework_usage` 是正向使用归类不是死代码候选，`read_write_asymmetry`/配置树审计是静态启发式候选，均不得当作“确定未使用”。2.6.3 的 `usage_status`/`usage_evidence_complete` 证据门槛与顶层 `warning` 语义保持不变。
- **工作区新鲜度与提交信息**：控制面项目总览（`index_status`/`health` 同源）归一化并展示 2.7.0 新增的 `index_worktree_digest`、`current_worktree_digest`、`indexed_worktree_dirty_files`、`current_worktree_dirty_files`；面板新鲜度提示新增 `state:"stale"` + `detection:"worktree_changed"` 的中英文说明，展示建索引时与当前的脏文件计数差异；就绪信息区展示普通查询结果与状态附带的 `index_commit_line`（`health` 中位于 `project_stats[]`/`index_notice`）。`health.project_stats[]` 与 `list_projects` 的 `ast_usage_*` 仍为三项子集，插件只在字段存在时展示，不伪造。
- **默认索引范围说明**：技能与中英文 README 说明 2.7.0 的 `index_non_java_sources` 默认 `false`（默认不索引 Kotlin/Scala/Shell），`respect_gitignore:true` 时默认排除 `**/innerdoc/**`、`**/tmp/**`、`**/temp/**`、`**/.tmp/**`；已有格式 4 索引可原地使用（索引格式仍为 4、无新表/迁移），建议完整 `reindex` 一次以写入新的 `worktree_dirty_*` 元数据并清理被新默认范围排除的文件。
- **技能与文档**：`skills/jcodeindex/SKILL.md` 更新到 2.7.0（32/34 工具、`audit_config_tree`、`framework_usage[]`/`read_write_asymmetry[]`、`export`、`confidence_reason`/`verify_commands`/`prod_refs`/`test_refs`/`last_test`、`index_commit_line` 与工作区摘要、默认范围），保留 0.7.5 的证据驱动专项审计流程并按实际字段重写其工具边界；中英文 README、语言元数据、设置占位与自适应校验同步。
- **版本与校验**：包版本、运行时默认下载地址/User-Agent、内置 JAR 路径与 SHA-256/字节数、技能必含 token、测试期望均更新到 0.7.6 / 2.7.0；新增工作区摘要与 `worktree_changed` 面板派生测试。
- **验证**：插件 `npm test` **92** 项全部通过（`fail 0`）；`node scripts/check-package.mjs` **101** 项全部通过；`node scripts/smoke.mjs` 在真实 Java 21.0.7 + 随包 2.7.0 JAR 上单/多项目全部通过：握手版本 2.7.0，单项目 32 / 多项目 34 个工具，索引格式 4 fresh；验证了 `audit_config_tree` 未绑定配置键（fixture 2 个键，`server.port` medium 置信 + 两条 `git grep` 核对命令）、`detect_dead_code` 的 `framework_usage[]`/`read_write_asymmetry[]`/`confidence_reason`/`verify_commands`/`prod_refs`/`test_refs`、`export:true` 报告文件（3107 字节，回执 `bytes` 与磁盘大小一致、`lists` 四键计数）、`index_commit_line`，以及 git fixture 上的工作区观测端到端：干净时建索引摘要与当前摘要一致（`e3b0c44298fc1c14`、脏文件 0）；修改已跟踪的 `Calculator.java` 后 `index_status` 报 `state:"stale"` + `detection:"worktree_changed"`（建索引摘要 `e3b0c44298fc1c14` vs 当前 `057b9c05886ac965`、脏文件 1 个），`health.project_stats[]` 同为 stale 且 `ready_projects:0`/`stale_projects:1`；恢复文件并 `reindex` 后重新 `fresh`。核心侧报告 `mvn test` 86 个测试类、642 项通过（由核心侧验证，本插件发布流程未重跑核心测试）；核心 README 记为完整索引 1967 文件约 113.4 秒（相对 2.6.3 约 21 倍提速）、无变更增量约 4.6 秒，属上游实测数字，本插件流程未复测。

## 0.7.5 — 2026-12-20

- **更新随包 `jcodeindex` 技能：新增证据驱动的专项审计流程**。基于 JCodeIndex 2.6.4 的真实审计反馈，补充“索引闸门 → 候选分层 → 读写不对称 → 四类反查”的方法：先确认 `health` / `index_status` 的新鲜度、AST 证据完整性和待重试文件，证据不完整时不把零引用写成缺陷；`detect_dead_code` 候选先看 medium，再用 `include_uncertain=true` 优先审查 `used_only_by_tests`，对注解字符串、文本提及和歧义证据逐条核实；除零调用外主动寻找读取路径活跃但写入/记录/缓存入口零调用的半接线组件；每条结论交叉核对生产引用、框架/反射/SPI 入口、真实消费方与历史 issue（含只修一半的遗留）。同时写明工具边界：路由存在不代表权限放行，配置追踪覆盖不到未绑定 YAML 键或零读取 getter，接口实现分析可能漏掉代理/工厂产物；并说明 `summary.usage_evidence_complete` 与 `index_status.ast_usage_complete` 的区别。技能仍保留常规查询的轻量路径与按需加载约束，不增加第二个技能。
- **插件能力与核心不变**：这是技能与文档更新；MCP 工具名与单/多项目 31/33 工具数、设置卡片、代码索引面板、控制协议和索引语义均无改动，随包核心仍为 JCodeIndex 2.6.4（`vendor/java-code-indexer-2.6.4.jar`，校验值同 0.7.4）。给引擎方的改进建议（框架/反射误报单独分类、读写不对称报告、候选附带生产/测试引用数、未绑定 YAML 键检测、更稳健的工作区脏文件摘要等）记录为后续核心方向，不在本版伪装成已提供的能力。
- **版本与校验同步**：包版本、运行时下载 User-Agent、冒烟客户端标识、对应测试期望与包自检规则更新到 0.7.5；自检新增技能中审计流程关键词的守门检查。
- **验证**：插件 `npm test` **91** 项全部通过（`fail 0`）；`node scripts/check-package.mjs` **98** 项全部通过；自检守门新增对专项审计关键词、0.7.5 版本与中英文 README 审计说明的检查。插件运行代码与随包核心版本未变，本次未重新发布或重跑核心测试。

## 0.7.4 — 2026-12-20

- **升级内置核心到 JCodeIndex 2.6.4**（`vendor/java-code-indexer-2.6.4.jar`）。随包 JAR 是 [v2.6.4 官方 GitHub Release](https://github.com/Lincoln-cn/JCodeIndexer/releases/tag/v2.6.4) 的原始资产：**25,605,929** 字节，SHA-256 `b8f0982ce6ad72fc621987e79469d29d06042ffc7ae314f57e4f8e5a7f21f602`，与官方 `checksums-2.6.4.sha256` 一致；`--version` 输出 `java-code-indexer v2.6.4`。
- **纯性能升级，契约不变**：2.6.4 为符号名精确查找增加 `idx_symbols_name` 辅助索引，逐文件缓存引用映射并批量写入引用/调用。大型项目全量索引实测约 21 倍提速（上游报告：1967 文件从 >40 分钟降至 113.4 秒）。不新增、删除或重命名任何 MCP 工具、字段、设置项或 HTTP 端点，不修改响应语义；单项目仍为 31 个工具、多项目仍为 33 个。索引格式仍为 4、AST 证据版本仍为 `"1"`；**已有 2.6.3 的格式 4 索引无需重建**，首次用 2.6.4 打开时核心自动补建辅助索引，已有查询和死代码证据语义保持可用。原生托管下载保持禁用，继续使用内置 Java 21+ 核心或已有的兼容 `nativePath`。
- **版本与文档同步**：包版本、内置 JAR 路径/校验、运行时默认下载地址、语言元数据、设置占位、技能指南、中英文 README、LICENSE、包自检与测试中的预期核心版本均更新到 0.7.4 / 2.6.4；2.6.3 的输出整形、AST 证据、告警/重试语义作为兼容契约保留并继续验证。未改动宿主控制协议、面板交互或数据目录布局。
- **验证**：插件 `npm test` **91** 项通过、`node scripts/check-package.mjs` **97** 项全部通过；`npm run smoke` 在真实 Java 21.0.7 + 随包 2.6.4 JAR 上单/多项目全部通过（握手版本 2.6.4、31/33 工具、格式 4 fresh、compact/full、分页、引用 exact 证据与死代码证据门槛）。核心侧报告 `mvn -o -q test` 84 个测试类、633 项通过；本插件发布流程未重跑核心测试。

## 0.7.2 — 2026-12-20

- **升级内置核心到 JCodeIndex 2.6.3**（`vendor/java-code-indexer-2.6.3.jar`，25,605,358 字节；SHA-256 `6D588E4132CED6B888C1CE7480DC9DE8AF0B6D5A76D33A8394D1F572132F090A`，`--version` 输出 `java-code-indexer v2.6.3`）。该 jar 由核心 v2.6.3 源码（提交 `5a8f4fd`，tag `v2.6.3`）在本地构建；与上游 v2.6.3 GitHub Release 的同名资产（25,605,318 字节；SHA-256 `8485BF5D66D07EC52BA361EC6C3DA31A6BA486C5A869375631C9E644A9736B0D`）逐条目比对：同为 7,571 个条目，全部 `.class` 的 CRC 一致（差异数为 0）；仅 9 个文本资源（`logback.xml`、`pom.xml`、`pom.properties`、5 份 native-image JSON 与 `version.properties`）因本地为 CRLF 而 release 为 LF 相差 40 字节，换行规范化后逐字节相同，功能等价但并非字节一致。0.7.1 是未发布的 2.6.2 适配草稿（修复部分 Spring 项目重建时的外键哨兵与 YAML 空配置值比较问题），已并入本版本、不再单独发布；0.7.0 随包 2.6.1 在部分项目完整重建失败的问题由 2.6.3 一并包含修复。MCP 启动参数 `--no-auto-index-on-start`、单/多项目 31/33 个工具名、索引格式 4、compact/full 与统一分页/字段裁剪/体积预算语义保持不变。上游 v2.6.3 Release 已上传原生归档，但本版仍未接入并验证其可执行文件与校验值，托管原生下载继续禁用；设置/文档/测试文案据实更新（仍可手工使用 Java 21+ 或已有的 2.2.0+ `nativePath`，完整新证据需 2.6.3）。
- **reindex 任务诊断**：核心 `job` 新增 `warnings`（非 Java 解析器告警等）、`errors`（2.6.3 起包含 Java 解析错误 `<相对路径>: <错误>`）与 `ast_usage_pending_files`（AST 用法提取失败、下次增量索引会定向重试的 Java 文件相对路径）。`status:"succeeded"` 但带告警、解析错误或待重试文件不是任务失败：面板保持成功徽标，新增「完成但有告警 / 仍有 N 个 Java 文件的 AST 用法待重试」提示与可折叠的解析告警、Java 解析错误、待重试文件明细。Host `normalizeCoreJob` 透传 `warnings`、`errors` 并新增 `astUsagePendingFiles`。
- **AST 用法证据状态**：`index_status`（以及同源控制面总览 `/v1/overview` 的项目项）新增 `ast_usage_version`、`ast_usage_expected_version`（当前期望 `"1"`）、`ast_usage_complete`、`ast_usage_pending_files`（数量，未知为 `null`）与 `ast_usage_pending_sample`（待重试文件样例）。按真实 2.6.3 jar 核对：`health.project_stats[]` 与 `list_projects` 的项目条目只附带 `ast_usage_version`、`ast_usage_complete`、`ast_usage_pending_files` 三项子集（`health` 的条目也不含 `job`），完整五项以 `index_status` 为准。面板与新鲜度判定新增 `state:"stale"` 且 `detection:"ast_usage_missing"`（版本缺失或不匹配）或 `"ast_usage_incomplete"`（有 Java 文件 AST 用法提取失败）两种「AST 证据不完整」展示；这类项目不计入「已就绪」与就绪符号/文件总数，卡片列出期望/实际版本、待重试文件数与样例，并明确提示在带完整 AST 证据的 `reindex` 成功前，空引用结果与死代码结论不可信。`/v1/overview` 规范化透传全部五项字段；旧核心缺字段时保持 `undefined`，不误判为完整。
- **detect_dead_code 证据门槛**：`summary` 新增 `usage_status`（`complete` / `indexing` / `ast_usage_missing` / `ast_usage_version_mismatch` / `ast_usage_pending_files`）、`usage_evidence_complete`、`ast_usage_version`、`ast_usage_expected_version`、`ast_usage_pending_files`。不完整时核心返回空 `dead_code[]`，原候选降级到 `uncertain[]`（`reason:"usage_index_incomplete"`、`confidence:"low"`），响应顶层带 `warning`。Host 工具渲染与描述在 `warning` 存在或 `usage_evidence_complete:false` 时转述告警、提示证据不完整，不给出“没有死代码 / 确定未使用”结论；`uncertain` 独立呈现且不计入候选总数，`usage_index_incomplete` 项不作为死代码候选。
- **技能、文档与语言元数据**：`skills/jcodeindex/SKILL.md`、`README.md`、`README.zh.md` 补充 2.6.3 的 AST 证据状态、任务告警/待重试明细、`uncertain/usage_index_incomplete` 语义、旧库（2.6.0–2.6.2）无失败清单建议完整重建及真实 jar 校验信息；`locale/en.json`、`locale/zh.json` 与 `lib/runtime.js`、`scripts/check-package.mjs` 文案同步为“官方原生下载本版未接入验证、已禁用”。
- **验证**：插件 `npm test` **91** 项通过（0 失败），`node scripts/check-package.mjs` **97** 项全部通过；`npm run smoke`（`JAVA_HOME=D:\Java\eclipse-jdk-21.0.7.6`、`JCODEINDEX_JAVA=…\bin\java.exe`，真实 JCodeIndex 2.6.3 进程）单/多项目全部通过：单项目 31 工具、多项目 33 工具；`reindex` 的 `job` 带 `warnings`/`errors`/`ast_usage_pending_files`；索引格式 4 fresh（单项目 4 文件/7 符号）；`index_status` 的 `ast_usage_version="1"`、`ast_usage_complete:true`、`ast_usage_pending_files:0`，多项目 `list_projects` 也验证三项子集；`find_references` exact/exact 与 `basis=this_or_owner_type`、compact `hint_codes=see_notice`、分页 next 0→1→2、`detect_dead_code` 3 个候选、`usages_indexed=3`、`usage_status=complete`、`usage_evidence_complete=true`、默认折叠 `uncertain`。核心 2.6.3 报告记录其 `mvn test` 629 项通过（由核心侧验证，本插件发布流程未重跑核心测试）。

## 0.7.0 — 2026-12-19

- 随包核心升级到 JCodeIndex **2.6.1**（`vendor/java-code-indexer-2.6.1.jar`，25,599,597 字节；SHA-256 `62666C3E7142A58466AAB074A3F0C36E97AA9A13432811CA4D452D774860C973`）。MCP 启动继续使用 `--no-auto-index-on-start`，单项目 31 / 多项目 33 个工具，工具名不变。官方 2.6.1 原生资产未提供校验数据前，内置 Java 21+ 仍为完整可用路径，在线下载保持禁用说明。
- 2.6.1 修复真实 DSH 升级时发现的 AST 回填缺口：2.6.0 的索引器会把旧库格式标记升为 4，却因源码哈希未变跳过全部文件，`symbol_usages` 仍为空。2.6.1 新增独立的 `ast_usage_version`：格式或用法版本未升级、以及 2.6.0 已写格式 4 但缺少回填标记的旧库，本轮完整索引会强制重解析所有文件；无解析错误才确认回填，之后恢复增量跳过。核心回归测试从 3 个 Java 文件/无真实用法场景扩充到真实回填与伪新鲜库修复，全量 614 项通过。
- 重写随包 `jcodeindex` 使用技能以对接 2.6.1 契约：默认 `detail:"compact"` 会截断较长 `context/content`、带 `context_truncated` 与 `hint_codes`，需要完整证据时用 `detail:"full"`；列表型工具支持 `offset/limit/detail/fields/max_result_bytes` 与统一分页，多列表工具按 `pagination.<list>.next_offset` 分别续页；`search_code` 保持自己的匹配与分页语义。README 中英文、语言元数据与设置占位文案同步到 2.6.1。
- 新增引用证据使用规范：`find_references` 先看 `evidence_mode`（新 AST 证据 `symbol_usages`，旧回退 `code_references`）与逐条 `resolution`（仅 `exact` 可作为正向证据，`ambiguous` 只能表述为可能相关）；`basis` 按不透明字符串处理，带 `+subtype_dispatch` 为类型层次启发式。区分同名重载时优先用 `symbol_id`。
- 重写死代码候选规范：`dead_code[]` 只是降噪后的待复核候选；`uncertain[]` 默认不返回，需要 `include_uncertain:true`，并按 `uncertain_by_reason` 区分歧义引用、仅测试引用、注解/文本提及、仅自引用等低置信原因；同时核对 `summary.usages_indexed/unresolved_usages/external_usages`，不得把候选或零引用表述为确认未使用或建议删除。
- 索引格式由 3 升到 4：新核心会为旧库建表结构，但 AST `symbol_usages` 只由完整 `reindex` 回填；旧格式/旧回退不能被当成新证据。升级后请在「代码索引」面板逐个项目点「重建索引」，旧项目会先显示 `stale/legacy` 直至重建完成。控制面协议、实时面板、存储/WAL 维护和现有插件配置字段保持兼容；核心根级 `max_result_bytes` 保持核心默认值（32768），本版本未在插件设置卡片暴露该高级项。
- 验证与已知问题：更新 smoke 以覆盖真实 2.6.1 jar 的经整形工具列表、默认 compact 截断与 `detail:"full"`、`fields`、统一分页及 `pagination` 字段、异步 `reindex`、正式产物版本检查。实际结果：核心 `mvn test` 614 项通过；插件 `npm test` 90 项通过、包检查 97 项通过；`npm run smoke` 在单/多项目上 31/33 工具、`evidence_mode=symbol_usages` 的 exact 引用（`basis=this_or_owner_type`）、`hint_codes=see_notice`、`fields` 裁剪、分页 `0→1→2`、默认折叠 `uncertain`、展开后 `usages_indexed=3` 与 3 个待复核候选全部通过。DSH 实机中 `jcodeindex` 项目的完整重建和 AST 回填成功；另一个真实 Spring 项目（`jairouter`）的完整重建因无法归属的关联被写入非法外键而失败，因此本版本不适用于该场景的升级，请使用 0.7.1。此前把这处结果写成两个项目均成功是错误的，特此更正。

## 0.6.0 — 2026-12-19

- 随包核心升级到 JCodeIndex **2.5.0**（`vendor/java-code-indexer-2.5.0.jar`，25,530,881 字节；SHA-256 `E1375737DD3A65CB3801F5669618ABDA57B2425CF76D295B077BDF2D4D88F8FC`）。MCP 启动继续使用 `--no-auto-index-on-start` 并传 `--project-root`，单项目 31 / 多项目 33 个工具，本次未增删工具。
- 接入 2.5.0 新鲜度与范围指纹：Host 透传 `state/detection/message/notice`、`scope_fingerprint/current_scope_fingerprint`、`index_format_version` 等字段。面板区分最新 `fresh`、`stale` 的具体原因（`legacy` 旧格式、`scope_changed` 范围变化、`git_head`/`mtime` 等）以及 `unknown/config_error`；`config_error` 提示先修正范围配置而非盲重建。只有核心确认新鲜可读项目的统计计入就绪计数。
- 面板新增存储与 WAL 维护视图：核心实测主库、WAL、SHM、物理总占用与空闲页估算；空闲项目可点「合并 WAL」，经 Host 调用核心 `POST /v1/maintenance`，共享核心项目锁，忙/维护中禁用，409 给出稍后重试提示，认证/应用错误不回退 CLI。展示 `maintenance.state` 与最近回执（保留/部分/失败、自动/手动触发、实际回收、耗时、日志帧数、消息）。全量重建后核心自动 TRUNCATE checkpoint，结果单独播报，部分/失败不掩盖索引成功；旧核心无该字段时优雅隐藏。WAL 清理不删数据库、不缩小主库。
- 面板修复续：索引中或 WAL 合并期间每 1.5 秒轮询；刚提交任务或核心启动/短暂超时后自动恢复并用实时数据替换告警，空闲稳定时按需刷新。改为核心 2.5.0 后首次启动，已有旧格式/过期索引会如实显示 `stale`，需在面板重建一次以获得范围指纹与自动 WAL 收尾。
- 测试：新增核心 2.5.0 回环客户端（维护请求、400/401/409/503、忙错误判定）与后端规范化/新鲜度/维护路由测试，更新 UI 帮助函数/文案/契约测试；`npm test` 共 **90** 项通过，`npm run smoke` 在真实 Java 21.0.7 + 2.5.0 jar 上验证单/多项目、异步重建与查询。中英文 README、SKILL、语言元数据、LICENSE、包自检同步到 0.6.0；兼容的最低自定义核心仍为 2.2.0，官方 2.5.0 原生资产未发布前不提供在线下载。

## 0.5.2 — 2026-12-19

- 修复内置 `jcodeindex` 使用技能在 DSH 中加载失败：运行时注册现在保留正文 `content` 并同时提供必需的 `source: "runtime"`；单元测试的模拟技能注册也校验这两个字段，防止再次漏传。
- 随包技能补充真实项目使用护栏：`detect_dead_code` 仅作候选生成（可能含备份副本及框架/生成代码访问者，零引用不能证明可删）；`find_conditional_beans` 无明确 overrides 时不单独调用；`get_call_graph` 要核对 `match_mode`/覆盖；`search_code` 限定源码目录并用小 limit/分页节省上下文。中英文 README 增加降噪与本地 `.jindexer/config.yaml` 范围配置建议；核心算法、jar 与工具 schema 未改动。

## 0.5.1 — 2026-12-19

- 修复「代码索引」侧栏页面无法纵向滚动的问题：根容器现在占满 DSH main 槽位高度并自行纵向滚动（`height: 100%; min-height: 0; overflow-y: auto`），跟踪项目较多或展开日志后仍可滚动查看完整的项目列表与底部信息。
- 新增客户端 CSS 契约测试与包自检，防止主面板再次丢失独立滚动容器；测试与包内文件清单保持不变。

## 0.5.0 — 2026-12-19

- 集成 JCodeIndex 2.2.0 控制面：随包内置 Java 21+ 核心，提供 31 个单项目 / 33 个多项目工具（新增 `find_conditional_beans`、`trace_config_key`）。`reindex` 改为异步提交，按 `index_status(job_id)` 的真实任务状态轮询。
- 「代码索引」面板改由核心报告的新鲜度驱动：`ready` 仅包含核心确认新鲜可用的索引；`stale`（过期）、`unavailable`/`unknown` 单独展示，不混入就绪计数与符号/文件总量。旧格式索引明确提示完整重建。
- 后台索引统一为核心内的单一调度器：`lib/core-client.js` 从数据目录 `control.json` 读取本机回环端口与随机令牌，经 Bearer 鉴权提交/查询任务，令牌不缓存、不写错误/日志。新加入或变更的工作区经核心自动索引，空索引经核心初始化，已有非空索引不会因插件重载被重复全量重建；旧版无控制面的核心才显式 CLI 降级，认证/应用错误不回退，避免双进程并发。
- 后台任务展示核心给出的真实阶段、已处理数/总数（若有）、已用时、消息与日志，不伪造百分比。核心不可达/不兼容时面板明确显示服务不可用与降级说明。修复面板首次加载早于核心写出控制文件时的启动竞态：索引运行中每 1.5 秒刷新，控制面未就绪/请求失败每 2 秒自动重试，旧核心回退每 2.5 秒刷新任务状态；核心就绪后面板自动恢复，不再停在「服务不可用」。
- 运行时版本门槛提升到 2.2.0：新增原生版本兼容校验；由于上游尚未发布 2.2.0 官方 GraalVM 资产，下载按钮明确禁用，不下载或冒充 2.1.1；Java 21+ 内置核心完整可用。
- 新增 `test/core-client.test.mjs`（真实回环 HTTP、令牌轮换、鉴权错误、超时与降级边界）并更新控制面/面板测试；`npm test` 共 85 项通过，`npm run smoke` 在真实 Java 21 + 2.2.0 jar 上验证异步重建与 MCP 查询。中英文 README、SKILL、包自检同步。

## 0.4.0 — 2026-12-19

- 新增独立的左侧栏「代码索引」控制面板：默认固定在导航栏，可用 DSH 自带功能取消固定；打开后以卡片展示每个项目的索引状态、符号数、文件数、索引占用、上次索引时间与后台任务日志。
- 面板内可直接添加/移除 DSH 工作区、开始或重建单项目索引、重试失败任务、刷新状态；移除只取消插件跟踪，不删除源码或磁盘上的 `.jindexer` 索引。运行中的任务在离开面板后继续，同根任务复用；不显示伪造百分比，只展示真实阶段、已用时与输出。
- Host 新增同源 `overview` 动作：通过只读 SQLite 查询汇总真实索引统计，不修改数据库；运行时缺失时仍返回项目和可读错误，面板禁用索引操作并提供「打开设置」入口。
- 新增中英文界面、面板图标与空态/异常态；`dsh.client.inject` 增加 `@deepseek-ai/dsh-client-ui-layout` 以支持跳转到插件设置。新增 `test/overview.test.mjs` 与客户端派生逻辑测试；测试合计 80 项。

## 0.3.2 — 2026-12-19

- 修复在设置卡片勾选工作区、通过右键菜单启用索引或新增/更改索引项目后，只触发 MCP 热切换却没有建立索引的问题。Host 端现在会在项目配置热应用后比较项目根目录：启动或重载时已有的项目不重复重建；新出现或根目录发生变化的项目自动提交后台 `--index` 任务，已有相同根的运行中任务会复用，不会重复启动进程。
- 已移除后再次加入的项目会重新自动索引；启动失败会在 `addWorkspace` 响应中返回 `indexStarted: false` 和原因，并在客户端显示提示，配置仍保留。没有可用运行时或 MCP 启动失败时不会伪造成功的后台任务。
- 设置卡片新增项目时的成功提示会区分“已启用并开始后台索引”和“已启用但自动索引启动失败”，右键菜单启用操作同样给出明确反馈。
- 新增自动化测试覆盖：新增/重复/第二个项目、无运行时、已有根不重复、仅工具预算变化不重建、移除再添加、worker 退出码与输出汇总；测试合计 75 项。

## 0.3.1 — 2026-12-19

- 工作区目录右键菜单里的 JCodeIndex 操作项（启用索引 / 重新索引 / 移除索引）现在带 JCodeIndex 品牌图标，在 DSH 原生菜单中更容易识别。图标通过官方 `contextMenu.icon` keyed 插槽注册，复用随包品牌图标（内嵌 SVG），离线可用，不引入任何外部依赖或新端口。
- 新增测试覆盖右键菜单图标注册、图标渲染与中英文菜单项；`check-package.mjs` 增加对应自检项。

## 0.3.0 — 2026-12-19

- 新增「工作区」配置：设置卡片列出 DSH 已注册工作区，可一键勾选启用/停用索引，自动保存为项目的 `projects`（无需手填路径）；在工作区目录右键菜单中可直接「允许 JCodeIndex 索引」或后台重新索引。
- 新增运行时选择 `runtimeMode: auto | java | native` 与可选的 `nativePath`：默认优先 Java 21+（内置 2.1.1 jar），找不到合适 Java 时尝试 GraalVM 原生版；也可显式指定只使用 Java 或原生版。原生启动为 `<jindexer> --project-root …`，无需 JDK。
- 设置卡片显示 Java 与 GraalVM 原生运行时探测结果；没有 JDK 21 时，用户可在卡片中确认下载官方 JCodeIndexer v2.1.1 原生包（GitHub Releases，大小与 SHA-256 固定校验，仅支持 `win32-x64` / `linux-x64` / `darwin-arm64`），下载进度可取消，校验通过后原子安装到 `%DSH_HOME%/jcodeindex/runtimes/`，并自动切换为 `native`。
- 新增同源本地控制接口 `/api/jcodeindex/rpc`（复用 DSH Web 服务器，不新开端口）供设置卡片读取/保存配置、列工作区、查询运行时与运行时状态、下载原生版、后台索引任务和计算索引状态；插件卸载/禁用时自动注销路由。设置表单继续走 DSH 官方 `configForms` 并支持配置热切换 MCP 服务。
- 新增 `lib/runtime.js`（原生资产固定表、运行时探测、ZIP/TAR.GZ 安全解压、带校验/取消的下载管理器）与 `test/runtime.test.mjs`、`test/control.test.mjs`；修复下载管理器 promise 完成时机、Windows 覆盖旧二进制及取消/超时状态处理。单元测试增至 70 项。
- 插件 `dsh.client.inject` 增加 `@deepseek-ai/dsh-client-ui-context-menu`，技能与文档补充工作区、运行时与原生版下载说明。

## 0.2.1 — 2026-12-19

- 修复设置卡片不显示：全部配置字段标记为 Cordis volatile，并配置 `settings.configure({ auto: false })`，使 DSH 的设置服务能向 `configForms` 发布本插件的表单。设置卡片现已在真实 DSH Desktop 中显示并可保存。
- 配置保存后无需重载插件：Host 监听 `loader/volatile-update`，解包 volatile 引用并用新的配置热切换 MCP 服务（先注销旧注册，再按需注册新进程）；无效配置只停用 MCP 并给出警告，不使已注册的技能失效。
- 单元测试增至 47 项（新增 volatile 引用读取、配置热切换、无效配置回退等用例）。
- 更新文档/客户端提示：从「保存后重启插件」改为准确的「保存后校验并热应用配置」。

## 0.2.0 — 2026-12-19

- 新增插件详情页内嵌的「项目与索引设置」卡片（`client.js`，经 DSH 官方 `configForms` 与 `plugins.bundle.config` 插槽注册）：支持单项目/多项目切换、多项目行的增删、按需加载/全部加载选择。
- 高级设置可编辑 `javaPath`、`jarPath`、启动超时、工具调用超时（按秒输入，自动换算毫秒）和额外环境变量（每行一条 `KEY=VALUE`，支持 `#` 注释）。
- 草稿编辑：保存前逐项校验并在字段旁给出中文/English 错误提示；「保存并应用」「还原修改」「重新载入最新配置」；携带加载时的 revision 提交，外部更新时提示冲突而不会静默覆盖。
- 卸载/更新插件时自动注销配置卡片；`configForms` 不可用或插件尚未启用时安静降级，不影响 Host 端 MCP 与技能。
- 新增 `test/client.test.mjs`（客户端逻辑、字典、降级与提交流程），`check-package.mjs` 增加客户端入口/清单/约束检查；单元测试从 27 项增加到 45 项。

## 0.1.1 — 2026-12-19

- 插件描述补充准确的配置入口（DSH 设置 → 插件 → JCodeIndex）、使用与触发方式，以及未配置项目时的限制。
- 修正 Java 探测的说明与设置页 schema 描述：`javaPath` 与 `JCODEINDEX_JAVA` 是严格的首选候选，不合格立即报错、不回退；只有两者都留空时才尝试 `JAVA_HOME/bin/java` 与 `PATH`。
- 技能速查标注 `list_projects` 与 `search_all_projects` 仅在多项目模式注册，并补充多项目索引损坏时逐个项目恢复的说明。

## 0.1.0 — 2026-12-19

- 首个版本。
- 通过 DSH Host 插件 API（`ctx.mcpManager.register`）把 JCodeIndex 2.1.1 MCP 服务器注册为 `jcodeindex`，随包附带构建好的 shaded jar。
- 通过 `ctx.skills.register` 自动注册 `jcodeindex` 使用技能，覆盖 31 个工具的分组速查与排错。
- 支持单项目（`projectRoot`）和多项目（`projects`）；多项目时为启动器生成只含 `projects:` 列表的 workspace 配置。
- 支持 Java 21+ 自动探测（`javaPath` 优先；留空时若设置了 `JCODEINDEX_JAVA` 则只用它；两者都留空时尝试 `JAVA_HOME/bin/java` → `PATH`），启动前探测版本并校验主版本。
- 支持回退配置文件 `$DSH_HOME/jcodeindex/config.json` 与 `JCODEINDEX_PROJECT_ROOT`，无需手改 profile 配置。
- 支持 `toolLoading: on-demand | eager`、启动/调用超时与子进程附加环境变量。
- 文档补充旧索引缓存损坏（`SQLITE_CORRUPT_VTAB`）时的备份与重建步骤。
