# Changelog

## 0.1.0 — 2026-12-19

- 首个版本。
- 通过 DSH Host 插件 API（`ctx.mcpManager.register`）把 JCodeIndex 2.1.1 MCP 服务器注册为 `jcodeindex`，随包附带构建好的 shaded jar。
- 通过 `ctx.skills.register` 自动注册 `jcodeindex` 使用技能，覆盖 31 个工具的分组速查与排错。
- 支持单项目（`projectRoot`）和多项目（`projects`）；多项目时为启动器生成只含 `projects:` 列表的 workspace 配置。
- 支持 Java 21+ 自动探测（`javaPath` → `env.JCODEINDEX_JAVA` → `env.JAVA_HOME` → `PATH`），启动前探测版本。
- 支持回退配置文件 `$DSH_HOME/jcodeindex/config.json` 与 `JCODEINDEX_PROJECT_ROOT`，无需手改 profile 配置。
- 支持 `toolLoading: on-demand | eager`、启动/调用超时与子进程附加环境变量。
- 文档补充旧索引缓存损坏（`SQLITE_CORRUPT_VTAB`）时的备份与重建步骤。
