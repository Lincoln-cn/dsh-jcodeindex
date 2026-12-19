# dsh-jcodeindex

English · [简体中文](README.zh.md)

Bring [JCodeIndex](https://github.com/Lincoln-cn/JCodeIndexer) local Java indexing into DeepSeek Harness (DSH): a bundled core exposed as the `jcodeindex` MCP server, a usage skill, a settings card and a standalone **Code Index** panel.

Parsing, indexing and queries stay on your machine. No model is called and no account is needed. **Normal use is offline.**

## What 0.5.2 provides

- **Bundled JCodeIndex 2.2.0 core**: `vendor/java-code-indexer-2.2.0.jar`, running on Java 21+. The 2.2.0 MCP process owns the **single** index scheduler instead of spawning a second indexing process beside itself.
- **The bundled usage skill loads again**: runtime registration now supplies both the skill body and DSH's required `source: "runtime"` field, fixing `source must be a string` on newer DSH. The guide now also explains confidence limits and context-saving usage for real repositories.
- **Standalone left-sidebar Code Index panel**: pinned by default (unpin with DSH's native controls). It shows runtime state, real freshness, disk usage, index counts, real job phases, elapsed time and logs. Refresh, add/remove DSH workspaces, start/rebuild/retry indexing and inspect the latest run from one page. The page owns its vertical scroll area, so all projects, expanded logs and the footer stay reachable with the mouse wheel even when the list is long.
- **Real freshness, never stale-as-ready**: the core reports `fresh`/fresh, `stale`, `empty`, `unknown` and failure states. Only fresh, usable indexes count toward ready projects and symbol/file totals. Stale, unavailable and unknown projects remain visibly separate.
- **Real progress**: no invented percentage. The panel displays the core's phase (queued/scanning/parsing/writing), real counts when supplied, elapsed time, messages and captured output. Jobs continue after leaving the page; a job for the same project is reused, not duplicated.
- **One core scheduler**: the plugin submits and reads jobs through an authenticated loopback control plane. MCP `reindex` and the panel share one job table. Startup does not rebuild non-empty existing indexes; only empty stores are initialized through the core. Only a legacy core without a control plane falls back to an explicit CLI reindex, and auth/application errors never start a second process.
- **Honest degradation**: missing/incompatible/unreachable control planes produce an unavailable view with explanatory text; an on-disk database is not presented as fresh without the live core.
- **Retains 0.4 capabilities**: branded workspace context-menu actions, embedded settings card, DSH workspace pickers, multi-project support, automatic indexing for newly configured roots and bilingual UI. Removing only cancels tracking; source and `.jindexer` files are never deleted.

## Requirements

| Item | Requirement |
| --- | --- |
| DSH | Desktop 0.3.0-rc.4 or newer (tested there) |
| Java | Java 21+ for the bundled 2.2.0 jar. Set `javaPath` if `JAVA_HOME` points to an older JDK |
| GraalVM native (optional) | A **2.2.0+** native `jindexer` can be supplied through `nativePath`. **Upstream had not published official 2.2.0 native assets when this plugin release was prepared**, so online download is shown as unavailable; the plugin will not download 2.1.1 and present it as 2.2.0. Java 21+ is fully supported |
| OS | Verified on Windows; path/runtime logic is unit-tested elsewhere but other DSH desktops are unverified |

## Install / update

- **Marketplace**: search for **JCodeIndex** (`dsh-jcodeindex`); listing and rollout status are authoritative.
- **Local/source**: [Lincoln-cn/dsh-jcodeindex](https://github.com/Lincoln-cn/dsh-jcodeindex), via local plugin folder or a GitHub Release tarball.

After a host reload, if the browser still shows the old UI, press DSH's top-right refresh button (or `Ctrl+R`) to reload client modules. Running conversations are preserved.

## Configuration

DSH → Plugins → **JCodeIndex**. The "Projects, runtime and indexing" card offers:

- **Projects/workspaces**: tick registered DSH workspaces to write this plugin's `projects`; newly seen or changed roots are scheduled through the core. Existing non-empty indexes are not fully rebuilt merely on reload. Unticking only stops tracking.
- **Runtime**: `runtimeMode = auto | java | native`; Java 21+ probing and compatible native status. `nativePath` must execute successfully and report version ≥ 2.2.0.
- **Tool loading**: on-demand (recommended) or eager. 2.2.0 exposes 31 tools in single-project mode and 33 with multi-project routing.
- **Advanced**: `javaPath`, `nativePath`, `jarPath`, timeouts and `env`, with draft validation and revision-conflict protection.

| Field | Type | Default | Meaning |
| --- | --- | --- | --- |
| `projectRoot` | string | `""` | Single project root; index lives in its `.jindexer/` |
| `projects` | `[{name,root}]` | `[]` | Multi-project list; non-empty wins over `projectRoot`. Each project keeps its own index in `<root>/.jindexer/` |
| `runtimeMode` | `"auto" \| "java" \| "native"` | `"auto"` | Auto tries Java 21+, then a compatible native; `java`/`native` restrict the choice |
| `javaPath` | string | `""` | Preferred Java executable, strict when set. If empty: `JCODEINDEX_JAVA`, then `JAVA_HOME`, then `PATH` |
| `nativePath` | string | `""` | Existing JCodeIndex 2.2.0+ native executable. Older builds without a control plane are rejected |
| `jarPath` | string | `""` | Override the bundled jar. The default is the shipped 2.2.0 core; custom cores must implement the compatible control plane |
| `toolLoading` | `"on-demand" \| "eager"` | `"on-demand"` | Load through `mcp__jcodeindex__load_tools` or expose everything at startup |
| `startupTimeoutMs` | number | `60000` | MCP startup timeout (1000–300000) |
| `toolCallTimeoutMs` | number | `600000` | Per-call MCP timeout (1000–3600000) |
| `env` | `Record<string,string>` | `{}` | Extra environment for the core process, not persisted by the plugin |

Project resolution: `projects` → `projectRoot` → `JCODEINDEX_PROJECT_ROOT` → `%DSH_HOME%/jcodeindex/config.json`. With none, the skill is registered and MCP stays stopped until a workspace is added.

## Usage

Ask the assistant to trace an `OrderService` call chain, find which config keys bind to `PaymentProperties`, or assess callers before editing a bean. Tools use the `mcp__jcodeindex__` prefix; with on-demand loading first call `mcp__jcodeindex__load_tools({tools:[raw names...]})`. The full guide is in [`skills/jcodeindex/SKILL.md`](skills/jcodeindex/SKILL.md).

### 2.2.0 contract highlights

- **`reindex` is asynchronous**: it returns `status:"accepted"` and `job.job_id`. Poll `index_status({job_id})` and inspect nested `job.status`: `queued → running → succeeded | failed`. Do not treat accepted as finished or submit duplicates; the existing project job is reused.
- Inspect `index_status.state/detection/indexing` first. Ordinary query results may carry `index_notice` when the index is stale, legacy or building. Treat such results as potentially incomplete, never as proof of "no references/calls" on an empty result.
- A `legacy` index needs one full rebuild. `stale` means source changed since the last index and can be rebuilt.
- New `find_conditional_beans` evaluates `@ConditionalOnProperty` against `config_overrides`; unspecified properties are `unknown`, and Bean/missing/class/profile conditions are not guessed. New `trace_config_key` traces literal config definitions to `@ConfigurationProperties`, field-level `@Value` and environment reads.
- `find_config_bindings` now covers those binding/read forms. `get_call_graph` reports `match_mode` and `coverage.complete=false` with a notice for name-based approximations. `search_code` supports regex, include/exclude, offset/limit and production/test breakdown, and is explicitly an index scan rather than runtime truth.

## Using it on real repositories

- **Check freshness before drawing conclusions**: start with `index_status` (`state`, `detection`, `indexing`, source revision when reported). Structural hits are navigation hints, not runtime truth; read the relevant source and cross-check with text search. An empty reference/call result does not prove absence.
- **Treat `detect_dead_code` as a candidate generator only**: it may list non-Java/generated files, duplicate backups and symbols used through Spring lifecycle, scheduled/event/route entry points, Jackson/serialization, `@ConfigurationProperties` setters, reflection, or Lombok/record-generated accessors. Zero references never justify deletion; narrow to real source and review every candidate. Load it and other heavy audits only for a dedicated task.
- **Give `find_conditional_beans` explicit hypotheses**: without `config_overrides` most results are `unknown` and the response can be large. Load it only when overrides are known, then verify against real configuration and wiring source.
- **Read call-graph coverage**: inspect `match_mode` and `coverage.complete`; name-based approximations can miss polymorphism, reflection and callbacks. Do not call them a complete call chain.
- **Keep searches quiet**: inspect `search_code` paths for docs/scripts/stale backups, then restrict with `include`/`exclude`. For Java/Spring work start with `index_status → find_symbol/get_file_info → find_references → search_code`; load 4–8 relevant tools per task and use small limits/pagination.
- **Narrow the index**: for repositories with stale documentation or duplicate source snapshots, configure `include_patterns`/`exclude_patterns` in the project's own `.jindexer/config.yaml` (for example exclude `**/innerdoc/**` or `**/docs/**` only after confirming they are not needed). This is local JCodeIndex core configuration; the plugin does not create or edit it automatically. Rebuild from the panel and compare file counts and reference quality. See the bundled [SKILL.md](skills/jcodeindex/SKILL.md) for the full guide.

## Code Index panel

- Header: refresh, add workspace, open settings. During an index it refreshes phases, counters and elapsed time every 1.5 s. While the control service is starting or a request fails it retries every 2 s; legacy fallback refreshes job status every 2.5 s; when idle it updates on refresh or after an action.
- Summary: tracked, ready, indexing, stale, unavailable/unknown, ready-only symbol/file totals and on-disk size (`index.db` plus WAL/SHM).
- Cards: root, state, symbols/files/references/chunks, index size, last indexed, freshness reason, real phase/counts and per-run log. Stale/unavailable/unknown have distinct warnings and colors.
- Actions: start/rebuild (submitted asynchronously), retry, remove (confirmation explains tracking only). Controls are disabled with reasons when no core or compatible runtime is available. A reachable legacy CLI fallback is labelled as degraded.
- Add dialog lists only untracked DSH workspaces and reports the scheduling result.

## Architecture and privacy

```
DSH Host
 ├─ lib/index.js       Host: MCP/skills, same-origin /api/jcodeindex/rpc, hot settings
 ├─ lib/core-client.js reads <dataDir>/control.json and uses loopback HTTP + Bearer auth
 ├─ lib/runtime.js     Java 21+ probing; 2.2.0+ native compatibility (download disabled until assets exist)
 ├─ client.js          settings card + full-page left-sidebar Code Index panel + context menu
 └─ vendor/java-code-indexer-2.2.0.jar
        └─ MCP stdio + 127.0.0.1 ephemeral control port + one index job table
```

- The bundled jar is a locally built 2.2.0 shaded artifact (25,472,147 bytes; SHA-256 `7E1296E9233077CDA6E27497A1C68C1818DEFCDD5A8A767CAC53B038349815D9`). It follows the local JCodeIndex 2.2.0 plugin integration contract; this plugin does not claim byte identity with an as-yet unpublished official binary.
- On startup the core writes `control.json` in its top-level data directory (loopback port, random token, pid, version). The plugin re-reads it on every request, never caches credentials and never includes the token in errors/logs. Only `127.0.0.1` and protocol version 1 are accepted. A 2.1.1 core has no such file, so it is reported as unavailable/degraded and never triggers a parallel scheduler.
- For multi-project mode the control file lives under the generated workspace `.jindexer/`; each project still stores its database in `<root>/.jindexer/`. SQLite reads are read-only.
- The DSH page calls same-origin `/api/jcodeindex/rpc`; the host calls the core over loopback. Only an explicit native download uses the network, and **2.2.0 official native assets were unpublished at release time, so no download is offered**. Disabling/uninstalling does not delete indexes or workspaces. Never put secrets in `env`.

## Troubleshooting

| Symptom | What to do |
| --- | --- |
| Red "service unavailable" | Core may still be starting: refresh shortly. If persistent, inspect DSH logs, MCP registration and `javaPath`/`jarPath`. Authentication errors do not trigger CLI fallback; reload the page or plugin |
| Old card / no Code Index entry | Press DSH's top-right refresh to reload client modules; an updated host does not update already loaded browser JS |
| `stale` | Press Rebuild; it is asynchronous. Watch real phase/log, after which stats refresh automatically |
| `unavailable` / `unknown` | Freshness cannot be confirmed; do not count it as ready. Inspect the service/running job and rebuild if necessary |
| Native download disabled | Official 2.2.0 GraalVM builds are unpublished. Use Java 21+, or provide your own working 2.2.0+ `jindexer` in `nativePath`. 2.1.1 native binaries are incompatible |
| Java rejected | Install JDK 21+, point `javaPath` at it or fix `JAVA_HOME` |
| No MCP tools | Verify a tracked workspace and available runtime; saving or ticking hot-applies MCP |
| `reindex` accepted but not done yet | Normal: poll `index_status.job.status` or watch the panel; do not resubmit |
| Results carry `index_notice` or are empty | Check freshness first; rebuild legacy/stale indexes. An empty result cannot prove absence |
| `SQLITE_CORRUPT_VTAB` / malformed database | Stop/disable the plugin, back up and move the project's `.jindexer` DB/WAL/SHM files, re-enable and rebuild |
| Settings appear ignored | Confirm save and refresh; check core logs for auth/runtime errors. The plugin never hand-edits the profile |

## Development

```powershell
npm test          # pure Node: config, runtime, loopback client, host control API and UI helpers
npm run smoke     # real Java 21 + bundled jar: index sample, async reindex polling, MCP queries
npm pack          # prepack self-check + tarball
```

`client.js` is a classic `window.__ModuleLoader__` module requiring only `react`, using DSH theme tokens, with no browser build step. The settings card submits revision-fenced DSH `configForms` mutations. The standalone page registers keyed `sidebar.panellist` and `main` slots; context-menu items use the branded `contextMenu.icon`.

## License

Plugin code is [MIT](LICENSE). The bundled JCodeIndex jar comes from [Lincoln-cn/JCodeIndexer](https://github.com/Lincoln-cn/JCodeIndexer) (MIT). Report upstream and plugin issues in their respective repositories.
