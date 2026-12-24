# dsh-jcodeindex

[![GitHub release](https://img.shields.io/github/v/release/Lincoln-cn/dsh-jcodeindex)](https://github.com/Lincoln-cn/dsh-jcodeindex/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

[English](README.md) · [简体中文](README.zh.md)

**Java/Spring code intelligence inside DeepSeek Harness (DSH).** Ask about symbols, callers, routes, beans, configuration or tests. `dsh-jcodeindex` gives the assistant evidence from a local index of your codebase and a visual **Code Index** panel to manage it.

![Code Index overview in DSH](docs/screenshots/overview.png)

*Real DSH window during a background rebuild. Session and workspace identifiers are mosaicked in documentation screenshots.*

## What you get

- **Navigate code, not just text.** Find definitions and references, trace callers and callees, inspect implementations and overrides, map API routes, follow bean dependencies and locate related tests.
- **Cheap by default, deep on demand.** The bundled core runs eagerly in `core` mode with **6 task facades** — `jcode_impact`, `jcode_routes`, `jcode_beans`, `jcode_config`, `jcode_audit`, `jcode_index` — returning a brief `answer`, cited `evidence[]`, `next.cursor` and `report` counts. Switch `toolProfile` to `full` for all 32/34 raw tools.
- **Understand Spring configuration.** Trace a configuration key from YAML, properties or environment files to its bindings and readers, or audit the configuration tree for keys that are unused or never read.
- **Audit with evidence.** Dead-code results are *candidates*, not verdicts. Ask for unused public APIs, test-only callers, suspicious read/write asymmetry or framework/reflection usage, with source locations and confidence signals.
- **See what the index is doing.** The standalone **Code Index** sidebar panel shows per-project freshness, size, symbol/file counts, real indexing phases, live logs and WAL storage details. Rebuild in the background and leave the page without losing the job.
- **Built for real projects.** Keep one index per project, switch between single- and multi-project routing, and query Maven, Gradle and Ant/Ivy dependencies. The bundled core is **JCodeIndex 3.2.0**; this plugin release is **1.1.0**.
- **Local by default.** Parsing, indexing and queries run on your machine. No model is called and no account is needed; only the results you ask for are returned to the assistant.

## Requirements

| | |
| --- | --- |
| **DSH** | Desktop `0.3.0-rc.4` or newer |
| **Java** | Java 21+ (used by the bundled JCodeIndex 3.2.0 core). If your default JDK is older, set `javaPath` in the plugin settings. |
| **OS** | Verified on Windows; other DSH desktops have not been verified end-to-end. |

A native GraalVM executable is optional via `nativePath`; Java 21+ is fully supported and recommended. Managed native downloads stay disabled in 1.1.0 (official 3.2.0 native archives unverified here).

## Install

1. If listed, open the DSH plugin marketplace, search for **JCodeIndex**, and install it (marketplace availability is authoritative). You can also install this repository as a local plugin or use the release tarball from [GitHub Releases](https://github.com/Lincoln-cn/dsh-jcodeindex/releases).
2. After an update, press DSH's top-right refresh button if the browser still shows the old UI. Running conversations are preserved.

## Quick start

1. Open **Code Index** in the DSH sidebar.
2. Click **Add workspace** and pick a DSH workspace, or right-click a workspace directly and choose **Use JCodeIndex index**.
3. Wait for the project to show **Ready**. You can keep using DSH while a rebuild runs in the background.
4. Ask the assistant in natural language. For example:

> Trace the callers of `OrderService.createOrder` and highlight anything that breaks if I change its signature.

> Find the HTTP routes in the order module and follow each controller down to its service and repository.

> Audit unused public methods and half-wired components. Separate production from test references, check framework or reflective usage, and give file:line evidence for every claim.

> Which configuration keys are defined but never bound, or bound but never read?

![Workspace context menu](docs/screenshots/workspace-menu.png)

*Right-click a workspace to start indexing it with JCodeIndex. The surrounding conversation is heavily blurred here.*

The bundled `jcodeindex` skill is a short guide (under 4,000 characters) to choosing among the 6 facades; the full 32/34-tool playbook and audit methodology live in [`docs/SKILL-REFERENCE.md`](docs/SKILL-REFERENCE.md).

### Tool profiles: core (default) or full

| `toolProfile` | Tool loading when `toolLoading` is omitted | Tools exposed |
| --- | --- | --- |
| `core` (default) | `eager`: directly callable, no `load_tools` step | 6 facades: `jcode_impact`, `jcode_routes`, `jcode_beans`, `jcode_config`, `jcode_audit`, `jcode_index` |
| `full` | `on-demand`: preload with `mcp__jcodeindex__load_tools`, or explicitly set `toolLoading: "eager"` | all 32 single-project tools, 34 with multi-project routing |

Core facades return a brief envelope: `answer`, `evidence[]` (≤5 `file:line` items), `next.cursor` if more exist, `index` (state/commit/head/refreshing), `truncated`, and `report` (counts/pagination). Pass `next.cursor` back unchanged to the same facade and query; never build or reuse it across tools. `verbose: true` (or `detail:"full"`) adds complete flat fields.

### Auto-refresh, proactive help and audit reports (1.0.0)

Core 3.1.0+ enables `auto_refresh` by default: stale or empty indexes refresh in the background; responses carry `index.refreshing` and optional `index_notice`. For Java/Spring workspaces the plugin warms the index (`autoIndex`), injects a short routing rule only in core mode (`promptGuidance`), and may append one `[JCodeIndex] ...` line after native `grep`/`read` results matching `*.java`, Spring `application*` config or `pom.xml` (`proactiveHints`, at most once per `hintCooldownTurns` rounds, default 3; original result untouched). Non-Java workspaces get none.

The **Code Index** panel also offers one-click audits — dead-code, half-wired, config or all — running the bundled CLI in the background with progress and openable MD/JSON reports under `.jindexer/reports` (`reportsDir`; added to `.gitignore`). Findings are review evidence, not verdicts.

### Local metrics and comparison experiment (1.1.0)

The settings card shows **local adoption metrics** and a **Download JSON** export (`metricsEnabled`, default on). Counts stay locally in `DSH_HOME/jcodeindex/metrics.json` (bounded, offline; 200 sessions). It counts per-session JCodeIndex calls (core and full), eager/on-demand mode, hint→facade and evidence→same-file `read` adoption within 3 turns, native `grep`/`read` on tracked Java targets, and audit reports generated/opened with completion/failure. Only hashed session keys, tool names, counters and timestamps are stored — never source, prompts, paths, queries or arguments. Disabled: no collection or writes.

`node scripts/benchmark/run.mjs` runs an offline comparison of `core+eager` vs `full+on-demand` on 10 fixed tasks: real MCP schema size, a labelled scripted call plan, and fixed events replayed through the real metrics/hint pipeline. Real-model success and real adoption are **not measured**. See [docs/benchmark-report.md](docs/benchmark-report.md) for numbers, limits and kept defaults.

## Configuration

Open **DSH → Plugins → JCodeIndex**. The settings card covers projects, runtime, tool loading and advanced options.

![JCodeIndex settings card](docs/screenshots/settings.png)

*Multi-project and on-demand tool loading in the settings card. Project names and paths are mosaicked here.*

| Field | Purpose |
| --- | --- |
| `projectRoot` | Single project root. The index is stored in its `.jindexer/` directory. |
| `projects` | List of `{ name, root }` projects for multi-project mode. When non-empty, it takes precedence over `projectRoot`. |
| `runtimeMode` | `auto` (default), `java`, or `native`. Auto prefers Java 21+ and then a compatible native runtime. |
| `javaPath` / `nativePath` | Preferred Java executable or existing native executable, when needed. |
| `toolProfile` | `core` (default): 6 task facades. `full`: all underlying tools. Custom jars must remain `3.2.x`-compatible. |
| `toolLoading` | `on-demand` or `eager`. Leave empty to follow the profile default (`core` → `eager`, `full` → `on-demand`); an explicit value overrides it. |
| `jarPath` | Optional override for the bundled JCodeIndex core. Usually leave empty. |
| `metricsEnabled` | Default `true`: offline, bounded local counters with a settings panel and JSON export; `false` stops all collection and writing. |
| `autoIndex` / `promptGuidance` / `proactiveHints` | Default `true`: background warm-up of Java workspaces, core-profile routing rules, and one-line post-tool hints. `hintCooldownTurns` defaults to 3. |
| `reportsDir` | Report directory relative to the project root; defaults to `.jindexer/reports`. |

The plugin passes `JINDEX_TOOL_PROFILE=core|full` to match `toolProfile`. Advanced settings expose timeouts, runtime paths and extra environment variables. Selecting workspaces keeps `projects` in sync with DSH; removing one only stops tracking — source files and `.jindexer/` are untouched.

## Accuracy and privacy

- **Indexes stay local.** Each project writes only to its own `.jindexer/` directory. No source code is uploaded by the indexing backend.
- **Ready means usable.** The panel counts a project as ready only when the index is fresh and required AST usage evidence is complete. Stale indexes, incomplete evidence and configuration errors are shown explicitly; rebuild after major refactors or branch switches when needed.
- **No invented progress.** Background jobs report the core's real phase, processed/total counts, elapsed time and logs. A task can continue after you leave the panel, and an already running job for the same project is reused.
- **WAL space is measurable.** The panel shows database, WAL and shared-memory storage. **Merge WAL** checkpoints and truncates releasable WAL frames and returns an actual reclamation receipt; it does not delete files or promise to shrink the main database.
- **Results are clues, not truth.** `jcode_audit` (underlying `detect_dead_code`) findings need human verification for reflection, generated code, wiring and callbacks; `uncertain[]` items are not dead-code candidates. The audit playbook covers these limits.

## Troubleshooting

- **No projects yet:** add a workspace from the panel or context menu. The skill is still available; the MCP server stays stopped until a project is configured.
- **Project is stale:** click **Rebuild index** in its card. For large refactors or suspicious freshness, prefer a full rebuild over incremental indexing.
- **Java runtime not found:** install Java 21+ or set `javaPath` in the plugin settings, then refresh the panel.
- **Facades or raw tools are missing:** check `toolProfile` and `toolLoading`. Core exposes only the 6 `jcode_*` facades; a raw call returns `tool_not_available_in_core_profile`. In `full`, load raw tools via `mcp__jcodeindex__load_tools` (or set `toolLoading: "eager"`); facades then return `tool_not_available_in_full_profile`. Within `core`, `verbose: true` returns the complete flat fields.
- **UI looks outdated after an upgrade:** press DSH's top-right refresh button once.

## Development and links

```bash
npm test                       # unit and contract tests
node scripts/check-package.mjs # package, assets, docs and self-check gates
npm run smoke                  # real MCP smoke test; needs Java 21+ and the bundled jar
```

See [CHANGELOG.md](CHANGELOG.md) for changes and verification records, [skills/jcodeindex/SKILL.md](skills/jcodeindex/SKILL.md) for the slim facade guide, [docs/SKILL-REFERENCE.md](docs/SKILL-REFERENCE.md) for the full playbook and [LICENSE](LICENSE) for licensing.
