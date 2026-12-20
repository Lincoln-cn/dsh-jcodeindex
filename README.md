# dsh-jcodeindex

English · [简体中文](README.zh.md)

Bring [JCodeIndex](https://github.com/Lincoln-cn/JCodeIndexer) local Java indexing into DeepSeek Harness (DSH): a bundled core exposed as the `jcodeindex` MCP server, a usage skill, a settings card and a standalone **Code Index** panel.

Parsing, indexing and queries stay on your machine. No model is called and no account is needed. **Normal use is offline.**

## What 0.7.5 provides

- **Evidence-driven audit playbook in the bundled skill (0.7.5)**: the `jcodeindex` skill now teaches a practical audit workflow for the existing 2.6.4 tools — gate conclusions on fresh indexes and complete AST usage evidence; triage `detect_dead_code` candidates from medium to uncertain to `used_only_by_tests`; look for read/write asymmetry rather than only zero calls; and verify production references, framework/reflective entry points, real consumers and prior issue handling before reporting. The plugin runtime, MCP tool list and bundled 2.6.4 core are unchanged.

- **Bundled JCodeIndex 2.6.4 core**: `vendor/java-code-indexer-2.6.4.jar`, running on Java 21+. The MCP process owns the **single** index scheduler. It starts with `--no-auto-index-on-start` so the plugin never races it with another process; MCP `reindex` and the panel share one background job table. Tool names and counts are unchanged: 31 tools in single-project mode and 33 with multi-project routing. 2.6.4 is a pure performance release: an exact symbol-name index, per-file reference caches and batched reference writes make a full index about 21x faster on a large project, without changing tools, fields, configuration, HTTP endpoints or index format (still 4). The full 2.6.3 contract remains: compact/full shaping, unified pagination, AST-backed usage evidence and calibrated dead-code candidates; `reindex` jobs report `warnings`, `errors` (including Java parse errors) and `ast_usage_pending_files`; project status exposes `ast_usage_complete`; and `detect_dead_code` downgrades every candidate to `uncertain` while evidence is incomplete. Upgrading from 2.6.3 to 2.6.4 needs **no reindex**; existing format-4 databases get the new lookup index built on first startup.
- **Model-ready output and evidence**: the core provides `detail:"compact"` truncation by default, `hint_codes`, `context_truncated` and `detail:"full"` complete values. List tools support `offset/limit/fields/max_result_bytes`; multi-list tools expose per-list `pagination.<list>.next_offset`. `find_references` adds `evidence_mode:symbol_usages`, `resolution:exact|ambiguous` and `basis` (`+subtype_dispatch` is heuristic). `detect_dead_code` separates calibrated `dead_code[]` candidates from default-collapsed `uncertain[]` (`include_uncertain:true`) and reports unresolved/external usage counts. The bundled skill is rewritten for these semantics.
- **Freshness and scope fingerprints**: the core reports `state` / `detection` for `fresh`, `stale` (`mtime`, `git_head`, `scope_changed` when include/exclude scope differs, `legacy` old format, `corrupt`, etc.) and `unknown` (for example `config_error`). Only fresh, readable indexes count toward ready projects and symbol/file totals. Cards explain the core's reason and compare build-time/current scope fingerprints. Rebuild legacy indexes once; for `config_error`, fix the scope configuration first — if the restored scope equals the indexed scope, no rebuild is needed. 2.6.3 adds `stale` detections `ast_usage_missing` and `ast_usage_incomplete`: when AST usage evidence is absent, version-mismatched or incomplete, cards show **AST evidence incomplete**, such projects are not counted as ready, and empty references or dead-code conclusions from them must not be trusted.
- **Storage details and WAL maintenance**: cards show the core's measured main DB, `-wal`, `-shm`, physical total and free-page estimate. A non-zero pending WAL is normal after incremental writes. Every full rebuild automatically runs a `TRUNCATE` checkpoint at the end and returns actually reclaimed bytes, status, duration and log frame counts. For an idle project you can also click **Merge WAL** to run the same core maintenance. It never deletes files or shrinks the main database; releasing free pages requires the core's deeper compaction (VACUUM).
- **Standalone left-sidebar Code Index panel**: pinned by default (unpin with DSH's native controls). Shows runtime state, freshness, storage, real phases and logs; adds/removes DSH workspaces, rebuilds in the background and merges WAL. The page owns its vertical scroller, so every project card and the footer stay reachable even with many projects or an expanded log. While indexing or checkpointing it polls real progress/maintenance every 1.5 s; a starting service or transient timeout recovers automatically instead of presenting historical disk figures as fresh live data.
- **Real progress and honest degradation**: no invented percentage. The core's phase, counts, elapsed time, messages and output are shown as reported. An unreachable control plane produces a specific warning and only clearly-labelled historical statistics. Auth/application errors (including `409 project_busy`) never fall back to a parallel CLI writer; only a legacy core lacking a compatible control plane allows explicit fallback. Jobs continue after leaving the page and an existing job for the project is reused.
- **Retains the complete plugin**: the bundled `jcodeindex` skill body with DSH's required `source: "runtime"`, result-confidence/context-saving guidance, branded workspace context menus, settings card, multi-project support, automatic indexing for new roots, bilingual UI and hot-applied settings. Removing only stops tracking; source and `.jindexer` files are never deleted.

## Requirements

| Item | Requirement |
| --- | --- |
| DSH | Desktop 0.3.0-rc.4 or newer (tested there) |
| Java | Java 21+ for the bundled 2.6.4 jar. Set `javaPath` if `JAVA_HOME` points to an older JDK |
| GraalVM native (optional) | A **2.2.0+** native `jindexer` can be supplied through `nativePath` (the complete new evidence contract requires 2.6.3+). Upstream has published native archives in the v2.6.4 Release, but **this plugin release has not integrated or verified them**, so managed online download is shown as unavailable and no older binary is relabelled. Java 21+ is fully supported |
| OS | Verified on Windows; path/runtime logic is unit-tested elsewhere but other DSH desktops are unverified |

## Install / update

- **Marketplace**: search for **JCodeIndex** (`dsh-jcodeindex`); listing and rollout status are authoritative.
- **Local/source**: [Lincoln-cn/dsh-jcodeindex](https://github.com/Lincoln-cn/dsh-jcodeindex), via local plugin folder or a GitHub Release tarball.

After a host reload, if the browser still shows the old UI, press DSH's top-right refresh button (or `Ctrl+R`) to reload client modules. Running conversations are preserved.

## Configuration

DSH → Plugins → **JCodeIndex**. The "Projects, runtime and indexing" card offers:

- **Projects/workspaces**: tick registered DSH workspaces to write this plugin's `projects`; newly seen or changed roots are scheduled through the core. Existing non-empty indexes are not fully rebuilt merely on reload. Unticking only stops tracking.
- **Runtime**: `runtimeMode = auto | java | native`; Java 21+ probing and compatible native status. `nativePath` must execute successfully and report version ≥ 2.2.0.
- **Tool loading**: on-demand (recommended) or eager. The bundled core exposes 31 tools in single-project mode and 33 with multi-project routing (tool names unchanged).
- **Advanced**: `javaPath`, `nativePath`, `jarPath`, timeouts and `env`, with draft validation and revision-conflict protection.

| Field | Type | Default | Meaning |
| --- | --- | --- | --- |
| `projectRoot` | string | `""` | Single project root; index lives in its `.jindexer/` |
| `projects` | `[{name,root}]` | `[]` | Multi-project list; non-empty wins over `projectRoot`. Each project keeps its own index in `<root>/.jindexer/` |
| `runtimeMode` | `"auto" \| "java" \| "native"` | `"auto"` | Auto tries Java 21+, then a compatible native; `java`/`native` restrict the choice |
| `javaPath` | string | `""` | Preferred Java executable, strict when set. If empty: `JCODEINDEX_JAVA`, then `JAVA_HOME`, then `PATH` |
| `nativePath` | string | `""` | Existing JCodeIndex 2.2.0+ native executable. Older builds without a control plane are rejected |
| `jarPath` | string | `""` | Override the bundled jar. The default is the shipped 2.6.4 core; custom cores must implement the compatible control plane (minimum 2.2.0; storage details, scope fingerprints and WAL maintenance require 2.5.0+, while new evidence and index format 4 require 2.6.3+) |
| `toolLoading` | `"on-demand" \| "eager"` | `"on-demand"` | Load through `mcp__jcodeindex__load_tools` or expose everything at startup |
| `startupTimeoutMs` | number | `60000` | MCP startup timeout (1000–300000) |
| `toolCallTimeoutMs` | number | `600000` | Per-call MCP timeout (1000–3600000) |
| `env` | `Record<string,string>` | `{}` | Extra environment for the core process, not persisted by the plugin |

Project resolution: `projects` → `projectRoot` → `JCODEINDEX_PROJECT_ROOT` → `%DSH_HOME%/jcodeindex/config.json`. With none, the skill is registered and MCP stays stopped until a workspace is added.

## Usage

Ask the assistant to trace an `OrderService` call chain, find which config keys bind to `PaymentProperties`, or assess callers before editing a bean. Tools use the `mcp__jcodeindex__` prefix; with on-demand loading first call `mcp__jcodeindex__load_tools({tools:[raw names...]})`. The full guide is in [`skills/jcodeindex/SKILL.md`](skills/jcodeindex/SKILL.md).

### 2.6.x contract highlights

- **`reindex` is asynchronous**: it returns `status:"accepted"` and `job.job_id`. Poll `index_status({job_id})` and inspect nested `job.status`: `queued → running → succeeded | failed`. Do not treat accepted as finished or submit duplicates; the existing project job is reused. A finished job also reports `warnings` (for example non-Java parser notices), `errors` (2.6.3 includes Java parse errors as `<path>: <error>`) and `ast_usage_pending_files` (Java files whose AST usage extraction must be retried). A `succeeded` job with warnings, parse errors or pending files is **not a failed job**; the panel keeps the success state and shows the details. Non-empty `ast_usage_pending_files` still means AST evidence is incomplete.
- Inspect `index_status.state/detection/indexing` first. Ordinary query results may carry `index_notice`; treat them as potentially incomplete and never treat an empty result as proof of no references/calls. Even `fresh` is structural evidence, not runtime truth: confirm in source and at runtime.
- **The current index format is 4**: for `state=stale`, `detection=legacy` means `index_format_version` is missing or below 4 (a format-3 index from an older core before its first rebuild). It needs one full rebuild; an incremental index does not backfill the new AST `symbol_usages` evidence. The plugin starts with `--no-auto-index-on-start`, so it never silently rebuilds every project after an upgrade; click Rebuild per project in the panel. `scope_changed` means the effective include/exclude scope differs from the build-time fingerprint; `git_head`, `mtime`, `git_commit_and_mtime` etc. mean source changed. Fix `.jindexer/config.yaml` first for `unknown/config_error`. The core's reasons are authoritative.
- **AST usage evidence can itself be stale or incomplete (2.6.3)**: `index_status` (and each `/v1/overview` project) now carries `ast_usage_version`, `ast_usage_expected_version` (currently `"1"`), `ast_usage_complete`, `ast_usage_pending_files` (count, `null` when unknown) and `ast_usage_pending_sample` (sample paths); the `health.project_stats[]` and `list_projects` entries carry the subset `ast_usage_version`, `ast_usage_complete` and `ast_usage_pending_files`. `state:"stale"` with `detection:"ast_usage_missing"` means the version is missing or mismatched; `detection:"ast_usage_incomplete"` means the last index had Java files whose AST usage extraction failed, and the list is retried by later incremental indexes. While `ast_usage_complete` is false, reference results and dead-code conclusions are untrustworthy and empty references prove nothing. Read `errors`, fix parse problems and `reindex`; a full rebuild is the safe fallback. Indexes written by 2.6.0–2.6.2 that had failed files lack a failure list, so the first index over them cannot discover those files: rebuild such old repositories once.
- **Unified shaping and pagination**: list tools default to `detail:"compact"`; long `context`/`content` values (about 160 characters) may be truncated with `context_truncated:true`/`hint_codes`. Request `detail:"full"` only when complete evidence matters, and use `fields` for projection. Unified pagination exposes `offset/limit/total/returned/has_more/next_offset/stop_reason`; multi-list tools (call graph, dead code, config trace, file info, type hierarchy) require each list's own `pagination.<list>.next_offset`. `search_code` keeps its own match/pagination response and is not shaped like other tools. The core's root-level `max_result_bytes` (1024–524288, default 32768) can be set in a project's `.jindexer/config.yaml`; the plugin settings card does not expose that advanced knob.
- **Read the reference evidence model**: `find_references` with `evidence_mode=symbol_usages` is AST-backed; `code_references` is the old-index fallback. In new evidence, only `resolution:"exact"` is positive evidence that this site references the symbol; `ambiguous` means possibly related and must be confirmed in source. Treat `basis` as an opaque compatibility string; a `+subtype_dispatch` suffix marks a heuristic subtype-dispatch candidate inferred from the type hierarchy, not a certain runtime binding. `symbol_name` can merge overloads; use `find_symbol` to get `symbol_id` when precision matters.
- **Dead code means calibrated candidates only**: `detect_dead_code` returns `dead_code[]` candidates, not a deletion verdict. `uncertain[]` is collapsed by default and requires `include_uncertain:true`; inspect `uncertain_by_reason` for low-confidence categories such as `ambiguous_usage`, `used_only_by_tests`, `annotation_string_mention`, `text_mention_only`, `self_reference_only` (use the actual response as authority). Check `summary.usages_indexed` before trusting the new model; non-zero `unresolved_usages` or `external_usages` especially forbid claiming “confirmed unused”. Rebuild old-format indexes first. **2.6.3 adds evidence gates**: `summary.usage_status` is one of `complete`, `indexing`, `ast_usage_missing`, `ast_usage_version_mismatch`, `ast_usage_pending_files`; `summary.usage_evidence_complete` is true only for `complete`, and `summary.ast_usage_version` / `ast_usage_expected_version` / `ast_usage_pending_files` explain why. When evidence is incomplete the core returns an empty `dead_code[]`, moves every former candidate to `uncertain[]` with `reason:"usage_index_incomplete"` (not expanded by default), and adds a top-level `warning`. Never present those `uncertain` items as dead-code candidates or claim “confirmed unused”; fix the index first. The plugin shows the warning, hides the “no dead code found” claim and renders `uncertain` separately from candidates.
- New read-only fields on `index_status`, each `/v1/overview` project and `health.project_stats[]`: `storage` (`dbBytes/walBytes/shmBytes/totalBytes/pageSize/pageCount/freelistPages/freeBytesEstimate`), `maintenance` (`state: idle|checkpointing` and `last` receipt), `scope_fingerprint/current_scope_fingerprint`, `index_format_version`, and (2.6.3) the `ast_usage_*` evidence fields above — full set on `index_status` / `/v1/overview`, the three-field subset on `health.project_stats[]` and `list_projects`. The plugin never writes SQLite.
- A successful full rebuild automatically runs a `TRUNCATE` WAL checkpoint and returns `job.maintenance` / writes `index_status.maintenance.last` with `status=done|partial|failed`, `before/after`, `reclaimedBytes`, `logFrames/checkpointedFrames/durationMs/finishedAt/message`, `trigger=auto_reindex|manual`. `partial` means another connection held the WAL; the index is still usable and cleanup may be retried later. Incremental writes no longer block on TRUNCATE, so a non-zero WAL is expected.
- Manual cleanup uses the core's `POST /v1/maintenance` with `{action:"checkpoint_truncate", project?}` (project optional in single mode). It shares the core's project lock: indexing or maintenance returns busy, and the plugin never starts a parallel CLI writer. It only checkpoints/truncates releasable WAL; it does not shrink the main DB or delete files. Releasing free pages requires core-side VACUUM.
- New `find_conditional_beans` evaluates `@ConditionalOnProperty` against `config_overrides`; unspecified properties are `unknown`, and Bean/missing/class/profile conditions are not guessed. New `trace_config_key` traces literal config definitions to `@ConfigurationProperties`, field-level `@Value` and environment reads.
- `find_config_bindings` now covers those binding/read forms. `get_call_graph` reports `match_mode` and `coverage.complete=false` with a notice for name-based approximations. `search_code` supports regex, include/exclude, offset/limit and production/test breakdown, and is explicitly an index scan rather than runtime truth.

## Using it on real repositories

- **Check freshness before drawing conclusions**: start with `index_status` (`state`, `detection`, `indexing`, source revision when reported). Structural hits are navigation hints, not runtime truth; read the relevant source and cross-check with text search. An empty reference/call result does not prove absence.
- **Treat `detect_dead_code` as a candidate generator only**: 2.6.3 performs core-side filtering, but `dead_code[]` can still contain symbols used by Spring lifecycle, scheduled/event/route entry points, Jackson/serialization, `@ConfigurationProperties` setters, reflection, or Lombok/record-generated accessors; request `include_uncertain:true` to see the separately reported low-confidence reasons. Zero hits, candidates and uncertain entries never justify deletion. First confirm a fresh format-4 index with `ast_usage_complete:true`, read `summary.usage_status`/`usage_evidence_complete` and `usages_indexed/unresolved_usages/external_usages`, then narrow to real source and review every entry. If `usage_evidence_complete` is false (or a top-level `warning` is present), treat `uncertain` entries with reason `usage_index_incomplete` as missing evidence, not as candidates; repair the index and re-run. Load this and other heavy audit tools only for a dedicated task.
- **Give `find_conditional_beans` explicit hypotheses**: without `config_overrides` most results are `unknown` and the response can be large. Load it only when overrides are known, then verify against real configuration and wiring source.
- **Read call-graph coverage**: inspect `match_mode` and `coverage.complete`; name-based approximations can miss polymorphism, reflection and callbacks. Do not call them a complete call chain.
- **Keep searches quiet and complete**: inspect `search_code` paths for docs/scripts/stale backups, then restrict with `include`/`exclude`. Other list tools default to compact; use `detail:"full"` only for complete context/evidence, `fields` for projection, and `limit/offset` plus per-list `pagination.<list>.next_offset` to continue. For Java/Spring work start with `index_status → find_symbol/get_file_info → find_references → search_code`; load 4–8 relevant tools per task.
- **Narrow the index**: for repositories with stale documentation or duplicate source snapshots, configure `include_patterns`/`exclude_patterns` in the project's own `.jindexer/config.yaml` (for example exclude `**/innerdoc/**` or `**/docs/**` only after confirming they are not needed). This is local JCodeIndex core configuration; the plugin does not create or edit it automatically. Rebuild from the panel and compare file counts and reference quality. See the bundled [SKILL.md](skills/jcodeindex/SKILL.md) for the full guide.

## Code Index panel

- Header: refresh, add workspace, open settings. While indexing or while the core checkpoints WAL it refreshes phases, counters, maintenance and elapsed time every 1.5 s. A starting service, a just-submitted job not yet visible or a transient request failure is retried automatically and replaced by live data when it recovers; legacy fallback refreshes job status every 2.5 s; when idle and stable it updates on refresh or after an action.
- Summary: tracked, ready, indexing, stale, unavailable/unknown, ready-only symbols/files, total pending WAL, free-page estimate and physical size (`index.db` + WAL + SHM). Only core-confirmed fresh, readable indexes contribute to ready symbol/file totals; disk size still sums real files.
- Cards: root, state, symbols/files/references/chunks, last indexed, scope/legacy/config-error reason, real phases/counts. New storage details show main DB, WAL, SHM, physical total and free-page estimate. A **Space maintenance** section appears when the core supplies `maintenance`: state, **Merge WAL**, latest receipt with status badge, trigger, actually reclaimed bytes, finish time, duration, log frames inspected, busy flag and message. Older cores without it hide the section cleanly.
- AST evidence (2.6.3): a project with `ast_usage_complete:false` (stale detections `ast_usage_missing` / `ast_usage_incomplete`) is shown as **AST evidence incomplete** instead of ready, with expected/actual `ast_usage_version`, the pending file count and a sample in the card; the hint says empty references and dead-code conclusions cannot be trusted until a reindex with complete AST evidence succeeds. Symbol/reference totals for such a project are not counted as ready.
- Job diagnostics (2.6.3): a succeeded job that carries `warnings`, `errors` or `ast_usage_pending_files` keeps its success badge and adds a warning line such as “completed with warnings / N AST files to retry”, plus a collapsible details block listing warnings, Java parse errors and pending files. Warnings never flip a job to failed; failed jobs additionally show the error.
- Actions: start/rebuild (asynchronous), retry, remove (confirmation explains tracking only), Merge WAL while the project is idle. Controls are disabled with reasons when no core or compatible runtime is available. A reachable legacy CLI fallback is labelled as degraded. Completed runs also surface their automatic WAL receipt; a `partial`/`failed` cleanup never hides that indexing itself succeeded.
- Add dialog lists only untracked DSH workspaces and reports the scheduling result. On first launch after upgrading, existing `stale`/`legacy` indexes need one click on Rebuild to obtain scope fingerprints and automatic WAL cleanup.

## Architecture and privacy

```
DSH Host
 ├─ lib/index.js       Host: MCP/skills, same-origin /api/jcodeindex/rpc, hot settings
 ├─ lib/core-client.js reads <dataDir>/control.json and uses loopback HTTP + Bearer auth
 ├─ lib/runtime.js     Java 21+ probing; 2.2.0+ native compatibility (managed 2.6.4 download disabled in this release)
 ├─ client.js          settings card + full-page left-sidebar Code Index panel + context menu
 └─ vendor/java-code-indexer-2.6.4.jar
        └─ MCP stdio + 127.0.0.1 ephemeral control port + one index job table
```

- The bundled jar is the [official JCodeIndex v2.6.4 GitHub Release](https://github.com/Lincoln-cn/JCodeIndexer/releases/tag/v2.6.4) asset `java-code-indexer-2.6.4.jar`: 25,605,929 bytes; SHA-256 `b8f0982ce6ad72fc621987e79469d29d06042ffc7ae314f57e4f8e5a7f21f602`; `--version` prints `java-code-indexer v2.6.4`. Its hash matches the release's `checksums-2.6.4.sha256`. It keeps the 2.6.3 MCP tools, AST usage evidence status, scope fingerprints, storage/WAL telemetry, `/v1/maintenance` and output-shaping/evidence semantics; only internal lookup/write performance changed. The index format remains 4, so 2.6.3 indexes work in place without rebuilding.
- On startup the core writes `control.json` in its top-level data directory (loopback port, random token, pid, version). The plugin re-reads it on every request, never caches credentials and never includes the token in errors/logs. Only `127.0.0.1` and protocol version 1 are accepted. A 2.1.1 core has no such file, so it is reported as unavailable/degraded and never triggers a parallel scheduler.
- For multi-project mode the control file lives under the generated workspace `.jindexer/`; each project still stores its database in `<root>/.jindexer/`. SQLite reads are read-only.
- The DSH page calls same-origin `/api/jcodeindex/rpc`; the host calls the core over loopback. Only an explicit native download would use the network; **this release keeps managed download disabled because the upstream 2.6.4 native executables have not been integrated and verified by the plugin, so no download is offered**. The plugin accepts existing 2.2.0+ native programs; full freshness/storage/WAL support recommends 2.5.0+, while format-4 AST evidence and the new dead-code semantics require 2.6.3+; 2.1.1 natives lack the control plane and are rejected. Disabling/uninstalling does not delete indexes or workspaces. Never put secrets in `env`.

## Troubleshooting

| Symptom | What to do |
| --- | --- |
| Red "service unavailable" | Core may still be starting: refresh shortly. If persistent, inspect DSH logs, MCP registration and `javaPath`/`jarPath`. Authentication errors do not trigger CLI fallback; reload the page or plugin |
| Old card / no Code Index entry | Press DSH's top-right refresh to reload client modules; an updated host does not update already loaded browser JS |
| `stale` | Press Rebuild; it is asynchronous. Watch real phase/log, then statistics refresh automatically. After upgrading from core 2.5.0 or older to 2.6.3, format-3 indexes report `legacy` and require one full rebuild to populate AST usage evidence; for `scope_changed` rebuild as advised by the core; for `config_error` fix the `.jindexer/config.yaml` scope first |
| `stale` with `detection:"ast_usage_missing"` | AST usage evidence version is missing or mismatched: press Rebuild (or let the core's scheduled reindex backfill it). References and dead-code results are untrustworthy until `ast_usage_complete` is true |
| `stale` with `detection:"ast_usage_incomplete"` | Some Java files failed AST usage extraction (`ast_usage_pending_files`/`ast_usage_pending_sample`). Read `errors` (includes Java parse errors), fix the source/parse problem, then Rebuild; incremental indexes also retry only those files. Upgrade from 2.6.0–2.6.2 cannot list earlier failed files: rebuild once |
| `reindex` succeeded, but warnings or pending AST files are shown | The job did not fail. Read the collapsible warnings/errors details; warnings are non-Java parser notices. Non-empty `ast_usage_pending_files` means evidence is still incomplete — fix the reported parse errors and retry |
| `detect_dead_code` shows “usage evidence incomplete” / a `warning`, or `usage_status` is not `complete` | Do not report those `uncertain` items (`reason:"usage_index_incomplete"`) as unused or deletable candidates. Check `index_status` (`ast_usage_complete`, `detection`, `errors`), repair and reindex, then re-run |
| `unavailable` / `unknown` | Freshness cannot be confirmed; do not count it as ready. Inspect the service/running job and rebuild if necessary |
| Non-zero pending WAL | Normal after incremental indexing, not corruption. Click Merge WAL or let the next full rebuild finish it automatically. A `partial`/busy result can be retried later; shrinking the main DB requires deeper core compaction |
| Native download disabled | This plugin release has not integrated/verified the upstream 2.6.4 native archives, so managed download is disabled. Use Java 21+, or provide your own working 2.2.0+ `jindexer` in `nativePath` (new evidence requires 2.6.3+). 2.1.1 native binaries are incompatible |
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
