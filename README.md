# dsh-jcodeindex

[![GitHub release](https://img.shields.io/github/v/release/Lincoln-cn/dsh-jcodeindex)](https://github.com/Lincoln-cn/dsh-jcodeindex/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

[English](README.md) · [简体中文](README.zh.md)

**Java/Spring code intelligence inside DeepSeek Harness (DSH).** Ask about symbols, callers, routes, beans, config or tests; get a code index plus a visual **Code Index** panel.

![Code Index overview in DSH](docs/screenshots/overview.png)

## What you get

- **Navigate code, not just text.** Find definitions and references, callers and callees, implementations and overrides, API routes, bean dependencies and related tests.
- **Cheap by default, deep on demand.** The bundled core starts eagerly in `core` mode with **6 facades**: `jcode_impact`, `jcode_routes`, `jcode_beans`, `jcode_config`, `jcode_audit`, `jcode_index`. They return `answer`, `evidence[]`, `next.cursor`, `report` counts and `index.fresh`/`negative_claim_safe`. Core 3.4.0 briefs page 5 items / 12 KB; use `summary_only:true` for counts/`verify[]` first, check freshness/negative-safety before negative claims, or switch `toolProfile` to `full` for 32/34 raw tools.
- **Understand Spring configuration.** Trace a key from YAML, properties or env files to bindings and readers; audit unused or never-read keys.
- **Audit with evidence.** Dead-code results are *candidates*, not verdicts: unused APIs, test-only callers, read/write asymmetry and framework/reflection usage, with locations and confidence.
- **See what the index is doing.** The **Code Index** panel shows per-project freshness, size, symbol/file counts, phases, logs and WAL storage; rebuild in the background and leave safely.
- **Built for real projects.** Keep one index per project, route single- or multi-project queries, and inspect Maven, Gradle and Ant/Ivy dependencies. Bundled core: **JCodeIndex 3.4.0**; plugin release: **1.4.0**.
- **Local by default.** Parsing, indexing and queries run on your machine. No model or account is needed; only results you ask for reach the assistant.

## Requirements

| | |
| --- | --- |
| **DSH** | Desktop `0.3.0-rc.4` or newer |
| **Java** | Java 21+ (bundled JCodeIndex 3.4.0 core). Set `javaPath` if your default JDK is older. |
| **OS** | Verified on Windows; other DSH desktops are unverified. |

A native GraalVM executable is optional via `nativePath` (Java 21+ recommended). Settings offer **Download native runtime**: SHA-256-pinned official 3.2.0 archives (native stays 3.2.0; bundled core is 3.4.0).

## Install

1. Install **JCodeIndex** from the DSH plugin marketplace if listed, or this repository / the release tarball from [GitHub Releases](https://github.com/Lincoln-cn/dsh-jcodeindex/releases).
2. After an update, press DSH's top-right refresh button if the UI looks stale; conversations are preserved.

## Quick start

1. Open **Code Index** in the DSH sidebar.
2. Click **Add workspace**, or right-click a workspace and choose **Use JCodeIndex index**.
3. Wait for the project to show **Ready**; you can keep using DSH while a rebuild runs in background.
4. Ask the assistant in natural language. For example:

> Trace the callers of `OrderService.createOrder` and highlight anything that breaks if I change its signature.

> Find the HTTP routes in the order module and follow each controller down to its service and repository.

> Audit unused public methods and half-wired components. Separate production from test refs, check framework/reflective usage, and cite file:line evidence.

> Which configuration keys are defined but never bound, or bound but never read?

![Workspace context menu](docs/screenshots/workspace-menu.png)

The bundled `jcodeindex` skill explains when to use each facade; the full 32/34-tool playbook is in [`docs/SKILL-REFERENCE.md`](docs/SKILL-REFERENCE.md).

### Tool profiles: core (default) or full

| `toolProfile` | Tool loading when `toolLoading` is omitted | Tools exposed |
| --- | --- | --- |
| `core` (default) | `eager`: directly callable, no `load_tools` step | 6 facades: `jcode_impact`, `jcode_routes`, `jcode_beans`, `jcode_config`, `jcode_audit`, `jcode_index` |
| `full` | `on-demand`: preload with `mcp__jcodeindex__load_tools`, or explicitly set `toolLoading: "eager"` | all 32 single-project tools, 34 with multi-project routing |

Core facades return a brief: `answer`, `evidence[]` (≤5 `file:line` items), `verify[]`, optional `next.cursor`, `index` (state/head/refreshing/fresh/negative_claim_safe), `truncated` and `report` counts/pagination. `summary_only:true` returns `counts`+`verify`+`answer` without evidence, lists or report; `jcode_index` passes through. Pass `next.cursor` back unchanged; `verbose:true`/`detail:"full"` adds complete flat fields.

### Auto-refresh, proactive help and audit reports (1.0.0)

Core 3.1.0+ enables `auto_refresh` by default: stale or empty indexes refresh in the background; responses carry `index.refreshing` plus optional `index_notice`. On Java/Spring workspaces the plugin warms the index (`autoIndex`), injects a ≤250-token routing rule in core mode (`promptGuidance`), and may append one `[JCodeIndex]` line after native `grep`/`read` touching Java or `application*` config/`pom.xml` (`proactiveHints`, once per `hintCooldownTurns` rounds, default 3).

The **Code Index** panel also offers one-click audits — dead-code, half-wired, config or all — running the bundled CLI in the background, with openable MD/JSON reports under `.jindexer/reports` (`reportsDir`, added to `.gitignore`). Findings are evidence.

### Core-owned refresh (1.4.0)

Since 3.4.0 the core owns refresh policy: automatic repair (panel, warm-up, empty init, new workspaces) only calls `POST /v1/refresh` (optional `{project}`); the core decides incremental vs full, single-flight, cooldown and manual attention. The plugin runs no retry cadence, forces no `/v1/reindex`, and no longer passes `--no-auto-index-on-start`. Explicit **Rebuild index** still forces a full rebuild.

### Local metrics and comparison experiment (1.1.0)

The settings card shows **local adoption metrics** with **Download JSON** (`metricsEnabled`, default on). Code Index stat cards show local tool calls and recalled text bytes. Counts stay offline in `DSH_HOME/jcodeindex/metrics.json` (≤200 sessions). It tracks JCodeIndex calls (core and full), loading mode, hint→facade and evidence→same-file `read` adoption within 3 turns, native `grep`/`read`, and audit activity. Only hashed session keys, tool names, counters and timestamps are kept — never source, paths, queries or arguments. Disabled: no collection or writes.

### Token-saving routing and evidence safety (1.3.0)

Core 3.4.0 briefs default to 5 items / 12 KB. For structural questions call a facade first — default brief or `summary_only:true` (`counts`/`answer`) — then drill down with `limit`/`max_result_bytes`/`detail:"full"`. Do not repeat `grep`/`read` for evidence a facade returned; run `verify[]` only when the index is not `fresh`, `total==0` or evidence is insufficient. Literal or single-file searches stay native. Results expose `index.fresh` and `index.negative_claim_safe`; when either is unsafe (or refreshing), zero results and "unused" conclusions are unreliable. Local metrics add `jcodeBytes`, `jcodeBytesByTool`, `summaryOnlyCalls` and `nativeFollowup` (native `grep`/`read` within 3 calls after a jcode call).

`node scripts/benchmark/run.mjs` compares `core+eager` vs `full+on-demand` offline on 10 fixed tasks: real MCP schema size, a labelled scripted plan, and fixed events replayed through the real metrics/hint pipeline. Real-model success and adoption are **not measured**. Numbers and kept defaults: [docs/benchmark-report.md](docs/benchmark-report.md).

## Configuration

Open **DSH → Plugins → JCodeIndex** to configure projects, runtime, tool loading and advanced options.

![JCodeIndex settings card](docs/screenshots/settings.png)

| Field | Purpose |
| --- | --- |
| `projectRoot` | Single project root. The index is stored in its `.jindexer/` directory. |
| `projects` | List of `{ name, root }` projects for multi-project mode. When non-empty, it takes precedence over `projectRoot`. |
| `runtimeMode` | `auto` (default), `java`, or `native`. Auto prefers Java 21+ and then a compatible native runtime. |
| `javaPath` / `nativePath` | Preferred Java executable or existing native executable, when needed. |
| `toolProfile` | `core` (default): 6 task facades. `full`: all underlying tools. Custom jars must remain `3.4.x`-compatible. |
| `toolLoading` | `on-demand` or `eager`. Leave empty to follow the profile default (`core` → `eager`, `full` → `on-demand`); an explicit value overrides it. |
| `jarPath` | Optional override for the bundled JCodeIndex core. Usually leave empty. |
| `metricsEnabled` | Default `true`: offline, bounded local counters with a settings panel and JSON export; `false` stops all collection and writing. |
| `autoIndex` / `promptGuidance` / `proactiveHints` | Default `true`: background warm-up of Java workspaces, core-profile routing rules, and one-line post-tool hints. `hintCooldownTurns` defaults to 3. |
| `reportsDir` | Report directory relative to the project root; defaults to `.jindexer/reports`. |

The plugin passes `JINDEX_TOOL_PROFILE=core|full` matching `toolProfile`. Advanced settings expose timeouts, paths and extra env vars. Selecting workspaces keeps `projects` in sync with DSH; removing one stops tracking only — source and `.jindexer/` stay untouched.

## Accuracy and privacy

- **Indexes stay local.** Each project writes only to its own `.jindexer/` directory. No source code is uploaded by the indexing backend.
- **Ready means usable.** A project is ready only when its index is fresh and required AST usage evidence is complete. Stale indexes, incomplete evidence and config errors are shown explicitly; rebuild after major refactors or branch switches.
- **No invented progress.** Jobs report the core's real phase, processed/total counts, elapsed time and logs; work continues after you leave the panel and a running job is reused.
- **WAL space is measurable.** The panel shows database, WAL and shared-memory storage. **Merge WAL** checkpoints/truncates releasable frames and returns a reclamation receipt without deleting files or promising a smaller main database.
- **Results are clues, not truth.** `jcode_audit` (underlying `detect_dead_code`) findings need human verification for reflection, generated code, wiring and callbacks; `uncertain[]` items are not dead-code candidates. The playbook covers these limits.

## Troubleshooting

- **No projects yet:** add a workspace from the panel or context menu. The MCP server stays stopped until a project is configured.
- **Project is stale:** the core refresh policy decides automatic repair; click **Rebuild index** to force a full rebuild.
- **Java runtime not found:** install Java 21+ or set `javaPath` in plugin settings, then refresh the panel.
- **Facades or raw tools are missing:** check `toolProfile` and `toolLoading`. Core exposes only the 6 `jcode_*` facades (raw calls return `tool_not_available_in_core_profile`). In `full`, load raw tools via `mcp__jcodeindex__load_tools` or `toolLoading:"eager"`; facades then return `tool_not_available_in_full_profile`. Within `core`, `verbose:true` returns complete flat fields.
- **UI looks outdated after an upgrade:** press DSH's top-right refresh button once.

## Development and links

```bash
npm test                       # unit and contract tests
node scripts/check-package.mjs # package, assets, docs and self-check gates
npm run smoke                  # real MCP smoke test; needs Java 21+ and the bundled jar
```

See [CHANGELOG.md](CHANGELOG.md) for changes and verification records, [skills/jcodeindex/SKILL.md](skills/jcodeindex/SKILL.md) for the slim facade guide, [docs/SKILL-REFERENCE.md](docs/SKILL-REFERENCE.md) for the full playbook and [LICENSE](LICENSE) for licensing.
