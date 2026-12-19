# dsh-jcodeindex

English · [简体中文](README.zh.md)

Bring [JCodeIndex](https://github.com/Lincoln-cn/JCodeIndexer) local Java code indexing into DeepSeek Harness (DSH): one MCP server (`jcodeindex`) plus a bundled usage skill.

JCodeIndex parses Java source locally and builds a SQLite index, so the agent can answer questions like "where is this class/method/field defined", "who calls it", "which handler serves this URL", "what does this Spring bean depend on", "which config keys bind to this prefix", and "which tests relate to this class". Indexing and queries run on your machine.

## What it provides

- **MCP server `jcodeindex`**: ships a prebuilt JCodeIndex 2.1.1 MCP server (`vendor/java-code-indexer-2.1.1.jar`, 25.4 MB) launched over stdio by the plugin. No separate JCodeIndex installation is needed.
- **Usage skill `jcodeindex`**: registered into the global skills layer when the plugin activates. It teaches the model which tools to reach for (symbols, references, call graph, implementations/overrides, type hierarchy, API routes, bean dependencies, config bindings, declared dependencies, related tests, complexity and metrics), how multi-project parameters work, and how to recover from common failures. The tool count depends on the mode: 29 tools are registered in single-project mode; multi-project mode adds `list_projects` and `search_all_projects` for 31 in total.
- **Single project or multi-project**: a single `projectRoot` is passed through directly; a non-empty `projects` list gets a generated workspace config containing only `projects:` and is loaded by JCodeIndex multi-project mode.
- **Preflight checks**: probes the Java major version (21+) and verifies the jar before registering; a missing project root produces a clear warning instead of a silent plugin crash.
- **Visual settings page**: a "Project and index settings" card is embedded in the JCodeIndex detail page of the DSH plugin manager, so common options can be edited as a form. Saving validates through the host and hot-swaps the MCP server without restarting the plugin; both Chinese and English are supported.

## Requirements

| Item | Requirement |
| --- | --- |
| DSH | Desktop 0.3.0-rc.4 or newer (tested on this version; other hosts are unverified) |
| Java | Java 21+ to run the MCP server. If `JAVA_HOME` points at an older JDK, set `javaPath` to the JDK 21 `java` executable |
| OS | Verified on Windows. The code uses `path` / `child_process.spawn` only, but Linux/macOS are untested |

## Install

### Plugin marketplace

Search the marketplace for **JCodeIndex** (package `dsh-jcodeindex`) and install it (visible once the listing is accepted; the marketplace is authoritative for listing status).

### Local folder or source

- DSH Plugins → add a plugin → choose a local folder (for example your clone of `D:\IdeaProjects\dsh-jcodeindex`).
- Source: [Lincoln-cn/dsh-jcodeindex](https://github.com/Lincoln-cn/dsh-jcodeindex). Install it with whatever GitHub-source or Release tarball method your DSH version supports. There is no build step; the folder contains only runtime JS/YAML, docs, the bundled jar and the skill.

After installation the plugin is enabled; the host loads `lib/index.js` and inserts the host-plugin row from `cordis.patch.yml`. No manual edits of the profile config are needed.

## Configuration

Open DSH Settings → Plugins → **JCodeIndex**. Its detail page contains the "Project and index settings" card (saved fields are validated and hot-applied by the host without a plugin restart). The card offers:

- **Index scope**: switch between "Single project" and "Multiple projects"; in multi-project mode add, edit or remove project names and roots row by row.
- **Tool loading**: load on demand (recommended) or load all tools.
- **Advanced settings** (expanded automatically when a non-default advanced value exists): Java 21+ executable, custom JAR path, startup timeout and tool-call timeout (entered in seconds, stored in milliseconds), and extra environment variables (one `KEY=VALUE` per line; blank lines and `#` comments are ignored).
- **Drafts and validation**: edits stay in a draft with inline errors until you click "Save and apply"; "Discard changes" drops them. If the configuration changed elsewhere, the card reports a conflict and offers "Reload latest configuration" instead of overwriting silently. Clearing the project root falls back to the environment variable or fallback config file.

The card reads and writes this plugin's own config row through DSH's official `configForms` service; the form schema is exported by the plugin and validated by the host. The field table and JSON examples below remain useful for manual configuration and the fallback file.

| Field | Type | Default | Meaning |
| --- | --- | --- | --- |
| `projectRoot` | string | `""` | Single project root (absolute, or relative to the DSH process working directory). Index data goes to `<projectRoot>/.jindexer/` |
| `projects` | `[{name, root}]` | `[]` | Multi-project list. **Takes precedence over `projectRoot` when non-empty, even with one entry.** `name` must be unique; `root` is the project root. Each project still keeps its index in its own `<root>/.jindexer/` |
| `javaPath` | string | `""` | Explicit Java executable (must be 21+). When set it is the only candidate: if it fails (including a major version below 21), activation fails immediately with no fallback and environment variables are not tried. When it is empty, `JCODEINDEX_JAVA` is used if set and is also strict (invalid → immediate error, no fallback). Only when both are unset does the plugin try `JAVA_HOME/bin/java`, then `java` on `PATH`; a `JAVA_HOME` candidate older than 21 is skipped so `PATH` is still tried |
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

In multi-project mode most tools accept a `project` argument (defaulting to the first entry, the default project); `health`, `list_projects`, and `search_all_projects` do not route by project. `list_projects` and `search_all_projects` are registered only in multi-project mode and help navigate across projects.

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

If none of the four yields a project root, the plugin stays enabled, registers the skill only, and logs a warning; the MCP server is not started. Add the configuration and save; it starts automatically with no plugin restart.

> DSH profile configuration is an official user override layer: an entry keyed `id: dsh-jcodeindex` with a `config:` block replaces the plugin's whole configuration (patches are not deep-merged), so spell out every field you need. Regular users should use the settings page; the plugin itself never rewrites profile files.

## Usage

Once configured, just ask the assistant:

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
 │    ├─ ctx.mcpManager.register('jcodeindex', {transport:'stdio', command:<java>, args:[...], ...})
 │    │      └─ JCodeIndex McpServer --project-root <…> (stdio JSON-RPC, SQLite index)
 │    └─ ctx.inject(['skills'], scope => scope.skills.register({name:'jcodeindex', description, content}))
 └─ cordis.patch.yml → - insert: [{id: dsh-jcodeindex, name: dsh-jcodeindex}]
```

- **No import of built-in MCP packages**: the plugin only calls the injected `mcpManager` and `skills` services, so it does not depend on resolving `@deepseek-ai/dsh-mcp-client`. `@deepseek-ai/schemastery` is an optional peer loaded with dynamic import; if it is unavailable, `Config` is `undefined` (the host skips form validation) and the plugin still runs.
- **Bundled jar lookup**: `new URL('../vendor/java-code-indexer-2.1.1.jar', import.meta.url)`, independent of process cwd.
- **Multi-project workspace**: `%DSH_HOME%/jcodeindex/workspaces/projects-<fingerprint>/` holds only the generated `.jindexer/config.yaml` (`projects:` list with YAML double-quoted strings). The fingerprint is the first 16 hex characters of the SHA-256 of the normalized `[[name, root], …]`; an unchanged workspace is not rewritten. JCodeIndex still writes each project's index into that project's own `<root>/.jindexer/`.
- **Java probing**: `javaPath` takes precedence. It, or `JCODEINDEX_JAVA` when `javaPath` is empty, is a strict explicit candidate: an invalid value (including a major version below 21) aborts immediately with no fallback. Only when both are unset does the plugin probe `JAVA_HOME/bin/java`, then `java` on `PATH`, skipping a `JAVA_HOME` candidate older than 21 so `PATH` can still be used. If no candidate satisfies 21+, activation fails with every attempted candidate and the reason it was rejected.

## Bundled binary and integrity

Nothing is downloaded at install or run time. `vendor/java-code-indexer-2.1.1.jar` is the shaded fat jar built from upstream [JCodeIndexer](https://github.com/Lincoln-cn/JCodeIndexer) v2.1.1 with `mvn -B -DskipTests package` (25,400,717 bytes) and distributed unmodified.

SHA-256:

```
1D3DC13E35B302198F6A1B21C037D10AAFAE5613BC9BDC3A4DE437E9F47A5BF1
```

To reproduce: build JCodeIndex v2.1.1 with JDK 21 and use `target/java-code-indexer-2.1.1.jar` (rebuilt artifacts may hash differently because of timestamps; functionality is the same). Upstream issues belong in that repository; plugin issues belong here.

## Privacy and data

- The MCP server is a child process of the plugin and exchanges JSON-RPC over stdio only. Neither the plugin nor the MCP server listens on a port or requires a network account.
- The Java child inherits DSH's scrubbed environment plus your `env` map; `env` values are not written to disk by this plugin.
- Index databases and JCodeIndex watcher caches live under each project's `.jindexer/`. The multi-project workspace adds only one generated YAML under `%DSH_HOME%/jcodeindex/workspaces/`. Uninstalling does not delete this user data.
- Do not put secrets into `env`; use DSH credential facilities where a credential is actually required.

## Troubleshooting

| Symptom | What to do |
| --- | --- |
| No `mcp__jcodeindex__*` tools | Make sure the plugin is enabled and read its log: missing project root, or a failed Java/jar check. Fix the setting and save; it is hot-applied automatically |
| Java version rejected | Install JDK 21+ and point `javaPath` at its executable; fixing `JAVA_HOME` also works if DSH can see it |
| Bundled jar not found | Reinstall the plugin, or point `jarPath` at a JCodeIndex 2.1.1 `java-code-indexer-2.1.1.jar` |
| Empty results on first search | Large projects may still be indexing: check `index_status`, wait, or call `reindex`; keep `toolCallTimeoutMs` at 600000 or more at first |
| Tool call timed out | Raise `toolCallTimeoutMs`; `reindex` is synchronous and slow on large projects; avoid piling concurrent queries on a cold index |
| Results stale after edits | The file watcher updates incrementally by default; otherwise call `reindex` or restart the plugin |
| Queries fail or `reindex` reports `SQLITE_CORRUPT_VTAB` / `database disk image is malformed` | The cached index is corrupt (indexes are rebuildable; source files are not touched): disable the plugin, move `<projectRoot>/.jindexer/index.db`, `index.db-shm` and `index.db-wal` to a backup folder, re-enable the plugin and call `reindex` |
| Settings seem ignored | Saving in the settings card hot-applies automatically. If the fallback JSON was edited by hand, enter and save the value in the settings card instead, or restart the plugin/DSH so the fallback is read again |

## Development

```powershell
npm test          # unit tests with a mock ctx, no real JVM needed
npm run smoke     # end-to-end: real Java 21 + jar + index and query a sample Java project
npm pack          # prepack self-check + tarball
```

`lib/index.js` is the Host runtime source file. There is no build step and no required runtime npm dependency (`@deepseek-ai/schemastery` is an optional peer provided by the DSH host).

`client.js` is the browser-side settings card and also has no build step: it is a classic `window.__ModuleLoader__.load` module (id equals the package name) that only calls `require('react')`, registers into the `plugins.bundle.config` slot of the bundle detail page, and uses `ctx.configForms` to subscribe to the form and submit `mutate(ops, expectedRevision)` operations with a revision fence. Its styles use DSH theme tokens only.

## License

Plugin code is [MIT](LICENSE). The bundled JCodeIndex MCP server jar comes from [Lincoln-cn/JCodeIndexer](https://github.com/Lincoln-cn/JCodeIndexer) (MIT), copyright its authors.
