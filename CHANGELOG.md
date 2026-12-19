# Changelog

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
