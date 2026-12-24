# M3 离线基准实验

比较插件默认的 `core+eager` 与 `full+on-demand` 两档工具策略；不联网、不调用任何模型。

```powershell
# 插件仓库根目录；需要 Java 21+（或设置 JAVA_HOME）
$env:JAVA_HOME = 'D:\Java\eclipse-jdk-21.0.7.6'
node scripts/benchmark/run.mjs --out docs/benchmark-results.json

# 可选：读取本机真实本地度量快照（默认不读取/不上传）
node scripts/benchmark/run.mjs --metrics-file "$env:USERPROFILE\.dsh\jcodeindex\metrics.json"
```

- **实测**：用随包 JAR 启动两档 MCP 并调用 `tools/list`，统计工具数、schema JSON 字节数与 `estimateTokens` 启发式估算；运行 `lib/metrics.js` 回放固定事件验证统计口径（`jcode` 调用含 full 档工具、hint 转化、同文件采纳）。
- **人工计划**：10 个任务的 `core`/`full` 最小调用次数来自脚本内嵌的 oracle plan，不是模型实跑轨迹。
- **未测**：真实模型成功率、真实 tokenizer 消耗、端到端延迟/成本、真实用户采纳与提示转化、on-demand 加载器自身开销。详见 [`docs/benchmark-report.md`](../../docs/benchmark-report.md)。
