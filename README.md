# dsh-jcodeindex

English · [简体中文](README.zh.md)

Bring [JCodeIndex](https://github.com/Lincoln-cn/JCodeIndexer) local Java code indexing into DeepSeek Harness (DSH): one MCP server (`jcodeindex`), a bundled usage skill, and workspace, runtime and index-control panels.

JCodeIndex parses Java source locally and builds a SQLite index, so the agent can answer questions like "where is this class/method/field defined", "who calls it", "which handler serves this URL", "what does this Spring bean depend on", "which config keys bind to this prefix", and "which tests relate to this class". Indexing and queries run on your machine and no model is called. **The plugin contacts GitHub Releases only after you explicitly click "Download native build" in the settings card**; it stays offline otherwise.

## What it provides

- **MCP server `jcodeindex`**: talks to DSH over stdio. Ships a prebuilt JCodeIndex 2.1.1 (`vendor/java-code-indexer-2.1.1.jar`, 25.4 MB) that runs on Java 21+; it can also run the official GraalVM native build (`jindexer`, no JDK needed).
- **Usage skill `jcodeindex`**: registered into the global skills layer when the plugin activates. It teaches the model which tools to reach for (symbols, references, call graph, implementations/overrides, type hierarchy, API routes, bean dependencies, config bindings, declared dependencies, related tests, complexity and metrics), how multi-project parameters work, and how to recover from common failures. The tool count depends on the mode: 29 tools are registered in single-project mode; multi-project mode adds `list_projects` and `search_all_projects` for 31 in total.
- **Single project or multi-project**: a single `projectRoot` is passed through directly; a non-empty `projects` list gets a generated workspace config containing only `projects:` and is loaded by JCodeIndex multi-project mode.
- **Workspaces first**: the settings card lists DSH's registered session workspaces; tick one to add it to the index set and build or update its index in the background, without pasting absolute paths. A workspace folder's context menu can also enable indexing, remove it, or reindex in the background. JCodeIndex's own context-menu actions carry the JCodeIndex brand mark, so they stand out from DSH's built-in actions.
- **Runtime fallback**: `runtimeMode` defaults to `auto`: use an available Java 21+ runtime first (`javaPath` / `JCODEINDEX_JAVA` / `JAVA_HOME` / `PATH`), otherwise an installed GraalVM native build. You can force `java` or `native`, and supply `nativePath` for a custom native executable. The card shows which runtime will be used and why others were rejected.
- **Visual settings page**: a "Projects, runtime and indexing" card is embedded in the JCodeIndex detail page of the DSH plugin manager, with workspace ticks, runtime status, tool loading and advanced options. Saving validates through the host and hot-swaps the MCP server without restarting the plugin; newly added or changed projects start indexing in the background automatically, with no manual path copying or second `reindex` call. Both Chinese and English are supported.
- **Standalone "Code Index" panel**: a Code Index entry appears in DSH's left sidebar (pinned by default; unpin with DSH's own controls). It shows each project's real index state, symbol/file counts, on-disk index size, last index time and background job log. Add or remove DSH workspaces, start/rebuild/retry indexing, and refresh from the panel. Jobs keep running when you leave the page, queued work for the same root is reused, and no fake progress percentage is shown. Removing only stops tracking; it never deletes source or `.jindexer` data.

## Requirements

| Item | Requirement |
| --- | --- |
| DSH | Desktop 0.3.0-rc.4 or newer (tested on this version; other hosts are unverified) |
| Java | Java 21+ is needed for the bundled jar. If `JAVA_HOME` points at an older JDK, set `javaPath` to the JDK 21 `java` executable |
| GraalVM native (optional) | The official native build needs no JDK. Supported targets: `win32-x64`, `linux-x64`, `darwin-arm64`; download and verify it from the settings card |
| OS | Verified on Windows. Linux/macOS path logic and native runtime handling are unit-tested but have not been verified in a real DSH Desktop |

## Install

### Plugin marketplace

Search the marketplace for **JCodeIndex** (package `dsh-jcodeindex`) and install it (visible once the listing is accepted; the marketplace is authoritative for listing status).

### Local folder or source

- DSH Plugins → add a plugin → choose a local folder (for example your clone of `D:\IdeaProjects\dsh-jcodeindex`).
- Source: [Lincoln-cn/dsh-jcodeindex](https://github.com/Lincoln-cn/dsh-jcodeindex). Install it with whatever GitHub-source or Release tarball method your DSH version supports. There is no build step; the folder contains only runtime JS/YAML, docs, the bundled jar and the skill.

After installation the plugin is enabled; the host loads `lib/index.js` and inserts the host-plugin row from `cordis.patch.yml`. No manual edits of the profile config are needed.

## Configuration

Open DSH Plugins → **JCodeIndex**. Its detail page contains the "Projects, runtime and indexing" card (saved fields are validated and hot-applied by the host without a plugin restart). The card offers:

- **Workspace ticks** (easiest): the card lists DSH's registered workspaces with their folders. Ticking one adds it to this plugin's `projects`, hot-swaps the MCP server, and **starts an incremental background index build/update for that project**; enabling indexing from the folder context menu uses the same path. Projects already present at startup or reload are not rebuilt from scratch; only newly seen projects or projects whose root changed are queued. A running job for the same root is reused. Unticking or removing only withdraws the plugin configuration and never deletes source files or the existing `.jindexer`; adding the project again queues indexing again. This never edits DSH's own workspace list. If a folder is not a DSH workspace, use "Single project" with `projectRoot` or right-click the folder under Workspaces → "Allow JCodeIndex to index".
- **Index scope**: switch between "Single project" and "Multiple projects"; in multi-project mode add, edit or remove project names and roots row by row. A non-empty `projects` takes precedence over `projectRoot`.
- **Runtime**: shows probe results for Java 21+ and the GraalVM native build. `runtimeMode` can be Automatic (default), Java only, or GraalVM native only. Optional `javaPath` and `nativePath` fields are available. Without a JDK 21 click "Download native build" and confirm (about 31 MB, SHA-256 verified, cancellable); the card switches to `native` after install. "Check again" refreshes the probes.
- **Tool loading**: load on demand (recommended) or load all tools.
- **Advanced settings** (expanded automatically when non-default advanced values or runtime overrides exist): `runtimeMode`, `nativePath`, `javaPath`, custom `jarPath`, startup and tool-call timeouts (entered in seconds, stored in milliseconds), and extra environment variables (one `KEY=VALUE` per line; blank lines and `#` comments are ignored).
- **Drafts and validation**: edits stay in a draft with inline errors until you click "Save and apply"; "Discard changes" drops them. If the configuration changed elsewhere, the card reports a conflict and offers "Reload latest configuration" instead of overwriting silently. Clearing the project root or unticking all workspaces falls back to the environment variable or fallback config file.

> Recommended first run: open "DSH workspace directories" in the card → tick your project. The plugin starts indexing it in the background automatically; for a large project wait a little and check `index_status`; you do not need to paste a path or call `reindex` separately. If it says "No usable runtime", click "Check again" → if Java 21 is installed, accept it or set `javaPath`; otherwise click "Download native build" and confirm. Once the plugin is running and `mcp__jcodeindex__*` tools appear, ask the assistant to use JCodeIndex.

The card reads and writes this plugin's own config row through DSH's official `configForms` service; the form schema is exported by the plugin and validated by the host. The field table and JSON examples below remain useful for manual configuration and the fallback file.

| Field | Type | Default | Meaning |
| --- | --- | --- | --- |
| `projectRoot` | string | `""` | Single project root (absolute, or relative to the DSH process working directory). Index data goes to `<projectRoot>/.jindexer/` |
| `projects` | `[{name, root}]` | `[]` | Multi-project list. **Takes precedence over `projectRoot` when non-empty, even with one entry.** `name` must be unique; `root` is the project root. Each project still keeps its index in its own `<root>/.jindexer/` |
| `runtimeMode` | `"auto" \| "java" \| "native"` | `"auto"` | `auto`: pick an available Java 21+ first, otherwise use an installed/configured GraalVM native build; `java`: Java only; `native`: native only (Java is never probed) |
| `nativePath` | string | `""` | Path to a GraalVM native `jindexer` executable. Empty means the plugin-managed official build under `%DSH_HOME%/jcodeindex/runtimes/v2.1.1/<platform>-<arch>/` |
| `javaPath` | string | `""` | Explicit Java executable (must be 21+). When set it is the only Java candidate: if it fails (including a major version below 21), the Java runtime is unavailable and environment variables are not tried. When empty, `JCODEINDEX_JAVA` is used if set and is also strict; only when both are unset does the plugin try `JAVA_HOME/bin/java`, then `java` on `PATH`, skipping a `JAVA_HOME` candidate older than 21. Only used when Java is selected (`runtimeMode` is `java`, or `auto` picks Java) |
| `jarPath` | string | `""` | Override the bundled JCodeIndex MCP server jar. Leave empty to use the shipped 2.1.1 build |
| `toolLoading` | `"on-demand" \| "eager"` | `"on-demand"` | `on-demand`: tools must first be loaded through `mcp__jcodeindex__load_tools` (keeps context small). `eager`: all MCP tools are visible from the start |
| `startupTimeoutMs` | number | `60000` | MCP server startup timeout (1000–300000) |
| `toolCallTimeoutMs` | number | `600000` | Per-call timeout (1000–3600000). The 10-minute default leaves room for the first index of a large project |
| `env` | `Record<string,string>` | `{}` | Extra environment variables for the Java child process, merged on top of DSH's scrubbed environment. For example `{"INDEXER_THREADS":"6","INDEXER_LOG_LEVEL":"DEBUG"}` |

### Single project

```json
{
  "projectRoot": "D:/work/my-java-project"
}
```

### Multi-project

```json
{
  "projects": [
    { "name": "gateway", "root": "D:/work/gateway" },
    { "name": "order-service", "root": "D:/work/order-service" }
  ],
  "toolLoading": "eager",
  "toolCallTimeoutMs": 900000
}
```

In multi-project mode most tools accept a `project` argument (defaulting to the first entry, the default project); `health`, `list_projects`, and `search_all_projects` do not route by project. `list_projects` and `search_all_projects` are registered only in multi-project mode and help navigate across projects. Ticking a DSH workspace in the card writes its project entry to `projects` through the host config editor, so the same rules apply.

### Resolution order and fallback config file

Project source resolution:

1. Plugin `projects` (non-empty) → multi-project mode.
2. Plugin `projectRoot` → single-project mode.
3. Environment variable `JCODEINDEX_PROJECT_ROOT` → single-project mode.
4. Fallback file `%DSH_HOME%/jcodeindex/config.json` (`DSH_HOME` defaults to `%USERPROFILE%\.dsh`) → accepts `projectRoot` or `projects`, validated exactly like plugin config.

```json
{
  "projectRoot": "D:/work/my-java-project"
}
```

If none of the four yields a project root, the plugin stays enabled, registers the skill only, and logs a warning; the MCP server is not started. Tick a workspace or add configuration and save; it starts automatically, begins background indexing, and needs no plugin restart.

> DSH profile configuration is an official user override layer: an entry keyed `id: dsh-jcodeindex` with a `config:` block replaces the plugin's whole configuration (patches are not deep-merged), so spell out every field you need. Regular users should use the settings page; the plugin itself never rewrites profile files.

## Usage

Once configured (or after right-clicking a folder under Workspaces → "Use JCodeIndex to index" / "Reindex", which hot-applies and starts background indexing), just ask the assistant:

- "Use JCodeIndex to trace `OrderService`: who calls it, and what does it call?"
- "Which handler serves `/api/orders/{id}` in this Spring project?"
- "Which config properties bind to `PaymentProperties`?"
- "Which tests relate to `OrderController`, and what is the impact surface before I change it?"

The bundled skill tells the model to start with `index_status` / `health`, call `reindex` only when needed, then locate code with `search_symbols` / `find_symbol` / `find_references` / `get_call_graph` and confirm by reading the source.

- With `toolLoading: "on-demand"`, the first step is `mcp__jcodeindex__load_tools` whose `tools` argument is an array of **raw tool names** (no `mcp__jcodeindex__` prefix). Loaded tools become available on the next turn.
- With `eager`, tools appear directly as `mcp__jcodeindex__<raw name>`.

The full skill, including a grouped quick reference for all 31 tools (29 in single-project mode plus 2 multi-project-only) and troubleshooting, lives in [`skills/jcodeindex/SKILL.md`](skills/jcodeindex/SKILL.md).

## Architecture

```
DSH Host
 ├─ lib/index.js (host plugin: name=dsh-jcodeindex, inject=['mcpManager'])
 │    ├─ ctx.mcpManager.register('jcodeindex', {transport:'stdio', command:<java|jindexer>, args:[...], ...})
 │    │      ├─ Java: java -jar <jar> --project-root <…> (stdio JSON-RPC, SQLite index)
 │    │      └─ Native: jindexer --project-root <…>
 │    ├─ ctx.inject(['skills'], scope => scope.skills.register({name:'jcodeindex', description, content}))
 │    ├─ ctx.inject(['webServer'], scope => scope.webServer.register('/api/jcodeindex/rpc' …))
 │    └─ ctx.on('loader/volatile-update', …) → validate and hot-switch the MCP registration
 ├─ lib/runtime.js (runtime probes, managed native download/verify/extract)
 ├─ client.js → DSH plugin settings card + workspace folder context menu
 └─ cordis.patch.yml → - insert: [{id: dsh-jcodeindex, name: dsh-jcodeindex}]
```

- **No import of built-in MCP packages**: the plugin only calls the injected `mcpManager` and `skills` services, so it does not depend on resolving `@deepseek-ai/dsh-mcp-client`. `@deepseek-ai/schemastery` is an optional peer loaded with dynamic import; if it is unavailable, `Config` is `undefined` (the host skips form validation) and the plugin still runs.
- **Bundled jar lookup**: `new URL('../vendor/java-code-indexer-2.1.1.jar', import.meta.url)`, independent of process cwd. Java mode prefers `jarPath` when set and otherwise uses the bundled jar; native mode does not need a jar.
- **Multi-project workspace**: `%DSH_HOME%/jcodeindex/workspaces/projects-<fingerprint>/` holds only the generated `.jindexer/config.yaml` (`projects:` list with YAML double-quoted strings). The fingerprint is the first 16 hex characters of the SHA-256 of the normalized `[[name, root], …]`; an unchanged workspace is not rewritten. JCodeIndex still writes each project's index into that project's own `<root>/.jindexer/`.
- **Workspace control plane**: the host optionally injects `workspaceRegistry` and `webServer`, and exposes JSON operations at the same-origin route `/api/jcodeindex/rpc` (status, configuration, workspace tick/untick, runtime probes, native download, background index jobs). It reuses DSH's existing listening port and **opens no port of its own**; the page calls `fetch('/api/jcodeindex/rpc', {credentials:'same-origin'})`. `workspaceRegistry` is read-only: ticking only writes this plugin's `projects`, never DSH's workspace database. The folder context menu offers enable indexing / remove / reindex. After a project configuration save or hot switch, the control plane remembers indexed roots and submits a background incremental `--index` job only for roots it has not seen or whose root changed; startup/reload does not trigger a full rebuild. Unticking removes the plugin's index configuration but does not delete source files or existing `.jindexer` data.
- **Runtime probing**: for `runtimeMode=auto` the plugin resolves Java first (`javaPath`; else `JCODEINDEX_JAVA`; only when both are empty, `JAVA_HOME/bin/java` then `PATH`; Java major version must be 21+), and if that is unavailable uses native (`nativePath` first, then a verified managed `jindexer`). `runtimeMode=java` / `native` tries only that runtime. With no usable candidate the plugin stays enabled and reports every rejected candidate and reason.
- **Settings and hot switching**: config fields are Cordis volatile; the card reads/writes through DSH's official `configForms` with revision conflict protection. The host listens for `loader/volatile-update`, re-resolves runtime/projects and only replaces the running MCP server when the launch-relevant configuration changed (unregister old, register new as needed). Saving needs no plugin restart.

## Bundled binary and integrity

The default Java runtime uses the bundled `vendor/java-code-indexer-2.1.1.jar`, the shaded fat jar built from upstream [JCodeIndexer](https://github.com/Lincoln-cn/JCodeIndexer) v2.1.1 with `mvn -B -DskipTests package` (25,400,717 bytes), distributed unmodified. **Only after you click "Download native build" in the settings card** does the plugin fetch the official GraalVM native builds below (no JDK; extracted to `%DSH_HOME%/jcodeindex/runtimes/v2.1.1/<platform>-<arch>/`):

| Target | Official Release asset | Size (bytes) | SHA-256 |
| --- | --- | --- | --- |
| `win32-x64` | `java-code-indexer-2.1.1-windows-amd64.zip` | 31,769,375 | `68ca1c636d891af8450369876cc65e15f64fb41e02210f962c463b06ac08885d` |
| `linux-x64` | `java-code-indexer-2.1.1-linux-amd64.tar.gz` | 32,020,931 | `5090dc02836e904be872c27d5e1ab406d430c1ec3802753a47b7713408f81c51` |
| `darwin-arm64` | `java-code-indexer-2.1.1-darwin-arm64.tar.gz` | 31,699,906 | `ba2b59b8501dfd2c8606ac8ee9946007e4521c335c31646790a0945a05288cfd` |

The download is verified by exact byte size and SHA-256 before only the named `jindexer.exe` / `jindexer` is extracted; installed metadata is written to `runtime.json` in that directory. You may skip the managed download by setting `runtimeMode: "native"` and pointing `nativePath` at your own trusted official executable (verify its version yourself). Release URL base: `https://github.com/Lincoln-cn/JCodeIndexer/releases/download/v2.1.1/`.

SHA-256:

```
1D3DC13E35B302198F6A1B21C037D10AAFAE5613BC9BDC3A4DE437E9F47A5BF1
```

To reproduce: build JCodeIndex v2.1.1 with JDK 21 and use `target/java-code-indexer-2.1.1.jar` (rebuilt artifacts may hash differently because of timestamps; functionality is the same). Upstream issues belong in that repository; plugin issues belong here.

## Privacy and data

- The MCP server is a child process of the plugin and exchanges JSON-RPC over stdio only. Neither the plugin nor the MCP server opens a port of its own or requires a network account. The settings card uses DSH's existing web server at `/api/jcodeindex/rpc` (same origin); access is bounded by DSH's own login/origin protection rather than a new public port.
- Only "Download native build" uses the network: it fetches the pinned official JCodeIndexer GitHub Release asset into a temporary file, checks size and SHA-256, then extracts/installs it. Failure or cancellation leaves existing runtimes untouched.
- The Java child inherits DSH's scrubbed environment plus your `env` map; `env` values are not written to disk by this plugin.
- Index databases and JCodeIndex watcher caches live under each project's `.jindexer/`. The multi-project workspace adds only one generated YAML under `%DSH_HOME%/jcodeindex/workspaces/`; managed native builds live under `%DSH_HOME%/jcodeindex/runtimes/v2.1.1/<platform>-<arch>/`. Disabling or uninstalling the plugin does not delete indexes, generated YAML or downloaded native builds.
- Do not put secrets into `env`; use DSH credential facilities where a credential is actually required.

## Troubleshooting

| Symptom | What to do |
| --- | --- |
| No `mcp__jcodeindex__*` tools | Make sure the plugin is enabled, then open its "Projects, runtime and indexing" card: is a workspace ticked and is a runtime available? If it says "No usable runtime", follow the Java/native hints below. Saving hot-applies |
| Java version rejected / Java 21+ not found | Install JDK 21+ and point `javaPath` at its executable (or fix `JAVA_HOME` if DSH can see it). Alternatively use `runtimeMode: "native"` with an existing `nativePath` or managed build, or keep Automatic and use the native build. Without a JDK, click "Download native build" in the card |
| Native download or checksum failed | Check that `github.com/Lincoln-cn/JCodeIndexer/releases` is reachable; a failed/cancelled download leaves your Java setup and any previous native build intact. Retry, or download from the same Release yourself, verify the SHA-256 above, and set `nativePath` |
| Native runtime says the platform is unsupported | Official builds exist only for `win32-x64`, `linux-x64`, `darwin-arm64`; use a Java 21+ runtime elsewhere |
| Bundled jar not found | Reinstall the plugin, or point `jarPath` at a JCodeIndex 2.1.1 `java-code-indexer-2.1.1.jar` |
| Empty results on first search | Ticking or adding a workspace already starts background indexing automatically. A large first build may still be running: check `index_status`, wait, and retry. If automatic indexing reported a startup failure (for example, no runtime at that moment), fix the runtime and call `reindex` manually; keep `toolCallTimeoutMs` at 600000 or more at first |
| Tool call timed out | Raise `toolCallTimeoutMs`; `reindex` is synchronous and slow on large projects; avoid piling concurrent queries on a cold index |
| Results stale after edits | The file watcher updates incrementally by default; otherwise call `reindex` or restart the plugin |
| Queries fail or `reindex` reports `SQLITE_CORRUPT_VTAB` / `database disk image is malformed` | The cached index is corrupt (indexes are rebuildable; source files are not touched): disable the plugin, move `<projectRoot>/.jindexer/index.db`, `index.db-shm` and `index.db-wal` to a backup folder, re-enable the plugin and call `reindex` |
| Settings seem ignored | Saving in the settings card hot-applies automatically; workspace ticks and the folder context menu commit immediately. If the fallback JSON was edited by hand, enter and save the value in the settings card instead, or restart the plugin/DSH so the fallback is read again |
| Card says "The local control API is unavailable" | The host route `/api/jcodeindex/rpc` was not registered or the page is stale: refresh DSH first. If it persists, check the DSH version and whether the host side of the plugin loaded, inspect DSH logs, then re-enable the plugin |

## Development

```powershell
npm test          # 75 tests: config/plugin/client + runtime download and local control plane; no real JVM or real download
npm run smoke     # end-to-end: real Java 21 + jar + index and query a sample Java project
npm pack          # prepack self-check + tarball
```

`lib/index.js` is the Host runtime source file (workspace/runtime/settings control center) and `lib/runtime.js` handles runtime probes and native archive download/verification. There is no build step and no required runtime npm dependency (`@deepseek-ai/schemastery` is an optional peer provided by the DSH host). After a project configuration hot-applies, the control center compares project roots with the set recorded at startup: existing unchanged roots are not rebuilt, newly seen or changed roots get a background `--index` job, and a running job for the same root is deduplicated.

`client.js` is the browser-side settings card with no build step: it is a classic `window.__ModuleLoader__.load` module (id equals the package name) that only calls `require('react')`, registers into the `plugins.bundle.config` slot of the bundle detail page, and uses `ctx.configForms` to subscribe and submit `mutate(ops, expectedRevision)` operations with a revision fence. It also registers workspace-folder context-menu items through `contextMenus.register` (allow JCodeIndex to index / remove from indexing / reindex) and talks to the host control route with same-origin `fetch('/api/jcodeindex/rpc')`. Its styles use DSH theme tokens only.

## License

Plugin code is [MIT](LICENSE). The bundled JCodeIndex MCP server jar comes from [Lincoln-cn/JCodeIndexer](https://github.com/Lincoln-cn/JCodeIndexer) (MIT), copyright its authors. GraalVM native builds on GitHub Releases are not redistributed in the npm/plugin package; downloaded copies remain subject to the upstream MIT license and licenses of bundled third parties.
