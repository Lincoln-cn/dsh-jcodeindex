# dsh-jcodeindex

[![GitHub release](https://img.shields.io/github/v/release/Lincoln-cn/dsh-jcodeindex)](https://github.com/Lincoln-cn/dsh-jcodeindex/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

[English](README.md) · [简体中文](README.zh.md)

**Java/Spring code intelligence inside DeepSeek Harness (DSH).** Query symbols, callers, routes, beans, config or tests, with an index and **Code Index**.

![Code Index overview in DSH](docs/screenshots/overview.png)

## What you get

- **Navigate code, not just text.** Definitions, references, callers/callees, implementations/overrides, routes, bean dependencies and related tests.
- **Cheap by default, deep on demand.** Eager `core` exposes 6 facades (`jcode_impact`, `jcode_routes`, `jcode_beans`, `jcode_config`, `jcode_audit`, `jcode_index`) returning brief `answer`/`evidence[]`/`next.cursor`; `summary_only:true` gives `counts`/`verify[]`; `toolProfile:"full"` gives 32/34 raw tools.
- **Understand Spring configuration.** Trace keys from YAML/properties/env to bindings and readers; audit unused or never-read keys.
- **Audit with evidence.** Dead-code results are candidates, not verdicts: test-only callers, read/write asymmetry and framework/reflection usage, with locations.
- **See what the index is doing.** The **Code Index** panel shows freshness, size, symbol/file counts, phases, logs and WAL storage; rebuild in the background.
- **Built for real projects.** One index per project, single-/multi-project routing, Maven/Gradle/Ant dependency views. Bundled core: **JCodeIndex 3.4.2**; plugin **1.6.0**.
- **Local by default.** Indexing and queries run locally; no model or account is needed, and only requested results reach the assistant.

## Requirements

| | |
| --- | --- |
| **DSH** | Desktop `0.3.0-rc.4` or newer |
| **Java** | Java 21+ (bundled JCodeIndex 3.4.2 core). Set `javaPath` if your default JDK is older. |
| **OS** | Verified on Windows; other DSH desktops are unverified. |

A native GraalVM executable is optional via `nativePath` (Java 21+ recommended). **Download native runtime** installs SHA-256-pinned official 3.2.0 builds (bundled core remains 3.4.2).

## Install

1. Install **JCodeIndex** from the DSH marketplace if listed, or from [GitHub Releases](https://github.com/Lincoln-cn/dsh-jcodeindex/releases).
2. After an update, press DSH's top-right refresh button if the UI looks stale; conversations persist.

## Quick start

1. Open **Code Index** in the DSH sidebar.
2. Click **Add workspace**, or right-click a workspace and choose **Use JCodeIndex index**.
3. Wait for **Ready**; you can keep using DSH while a rebuild runs in background.
4. Ask the assistant in natural language. For example:

> Trace the callers of `OrderService.createOrder` and highlight anything that breaks if I change its signature.

> Find the HTTP routes in the order module and follow each controller down to its service and repository.

> Audit unused public methods and half-wired components. Separate production from test refs, check framework/reflective usage, and cite file:line evidence.

> Which configuration keys are defined but never bound, or bound but never read?

![Workspace context menu](docs/screenshots/workspace-menu.png)

The bundled `jcodeindex` skill explains when to use each facade; the full playbook is in [`docs/SKILL-REFERENCE.md`](docs/SKILL-REFERENCE.md).

### Tool profiles: core (default) or full

| `toolProfile` | Tool loading when `toolLoading` is omitted | Tools exposed |
| --- | --- | --- |
| `core` (default) | `eager`: directly callable, no `load_tools` step | 6 facades: `jcode_impact`, `jcode_routes`, `jcode_beans`, `jcode_config`, `jcode_audit`, `jcode_index` |
| `full` | `on-demand`: preload with `mcp__jcodeindex__load_tools`, or explicitly set `toolLoading: "eager"` | all 32 single-project tools, 34 with multi-project routing |

Core briefs return `answer`, `evidence[]` (≤5 `file:line` items), `verify[]`, optional `next.cursor`, `index` (state/head/refreshing/fresh/negative_claim_safe), `truncated` and `report` counts. `summary_only:true` returns `counts`+`verify`+`answer` without evidence or lists; `jcode_index` passes through. Pass `next.cursor` back unchanged; `verbose:true`/`detail:"full"` adds flat fields.

### Auto-refresh, proactive help and audit reports (1.0.0)

Core 3.1.0+ defaults `auto_refresh` on; responses carry `index.refreshing`/`index_notice`. The plugin prewarms (`autoIndex`), injects a ≤250-token core routing rule (`promptGuidance`), and may add a `[JCodeIndex]` hint after native `grep`/`read` (`proactiveHints`). The **Code Index** panel also runs one-click audits — `dead-code`, `half-wired`, `config` or `all` — with MD/JSON reports in `.jindexer/reports` (`reportsDir`, added to `.gitignore`).

### Core-owned refresh (1.4.0)

Since 3.4.0 automatic repair only calls `POST /v1/refresh` (`{project}` optional); the core chooses incremental/full, single-flight, cooldown or manual attention. The plugin imposes no retry cadence and never forces `/v1/reindex`; **Rebuild index** still forces full.

### AI adoption dashboard (1.5.0)

**Code Index** has **Projects & index** and **AI adoption** tabs. KPIs cover calls, recalled bytes, `summary_only` share, result adoption, JCodeIndex-vs-native share, top tools, hint conversion, loading mode and audits; unknown shows `—`; export as JSON. Metrics stay local (`metricsEnabled`, default on): ≤200 hashed-key sessions in `DSH_HOME/jcodeindex/metrics.json`, only tool names, counters and timestamps — never source, paths, queries or arguments. It tracks JCodeIndex calls (core and full), hint→facade and evidence→same-file `read` within 3 turns, native `grep`/`read` and audits (`jcodeBytes`, `nativeFollowup`); disabled: no collection/writes. See [dashboard design](docs/statistics-dashboard-design.md).

### Workspace-first routing, precheck and low-noise hints (1.6.0)

Bundled **JCodeIndex 3.4.2** requires `project` on multi-project business tools: missing or blank returns `PROJECT_REQUIRED` with available projects, never a silent default (single-project callers may omit it). The first core query on a stale index waits up to 3 seconds for a 1–8-file incremental refresh; otherwise it returns non-blocking `index.refreshing`/`index_notice` with `job_id`. `jcode_impact` gains `mode:"precheck"` — a static pre-edit snapshot of references, implementations, tests, `risks[]`, `verify[]` and `next_steps[]`; leads, not runtime proof.

Guidance runs before native tools: structural/cross-file questions start with a facade, signature/field changes with precheck. Native `grep`/`read` hints fire only on high-confidence structural signals (routes, bindings, beans, implementations; ≥2 production-symbol hits) and carry `project` plus `summary_only:true` when useful. Cooldown adapts via `hintCooldownTurns` (base 3), `hintAdaptiveCooldown` (`true`), `hintCooldownStep` (0–10, default 1) and `hintMaxCooldownTurns` (0 = 4× base, or 1–200). Metrics v1 adds `hintsByType`, `byTrigger`/`byFacade`/`byReason`, `facadeCalls`/`facadeErrors`/`facadeNoEvidenceCalls`; no project names or arguments are stored.

### Token-saving routing and evidence safety (1.3.0)

Core 3.4.2 briefs default to 5 items / 12 KB. Call a facade first (default brief or `summary_only:true`), then drill down with `limit`/`max_result_bytes`/`detail:"full"`. Do not repeat `grep`/`read` for evidence already returned; run `verify[]` only when the index is not `fresh`, `total==0` or evidence is insufficient. Literal or single-file searches stay native. When `index.fresh` or `index.negative_claim_safe` is false, zero results and "unused" conclusions are unreliable.

`node scripts/benchmark/run.mjs` compares `core+eager` vs `full+on-demand` offline on 10 fixed tasks (real MCP schema size, scripted plan, real metrics/hint replay). Real-model success and adoption are **not measured**. Numbers and defaults: [docs/benchmark-report.md](docs/benchmark-report.md).

## Configuration

Open **DSH → Plugins → JCodeIndex** to configure projects, runtime, tool loading and advanced options.

![JCodeIndex settings card](docs/screenshots/settings.png)

| Field | Purpose |
| --- | --- |
| `projectRoot` | Single project root. The index is stored in its `.jindexer/` directory. |
| `projects` | List of `{ name, root }` projects for multi-project mode. When non-empty, it takes precedence over `projectRoot`. |
| `runtimeMode` | `auto` (default), `java`, or `native`. Auto prefers Java 21+ then native. |
| `javaPath` / `nativePath` | Preferred Java executable or existing native executable, when needed. |
| `toolProfile` | `core` (default): 6 task facades. `full`: all underlying tools. Custom jars must remain `3.4.x`-compatible. |
| `toolLoading` | `on-demand` or `eager`. Leave empty to follow the profile default (`core` → `eager`, `full` → `on-demand`); an explicit value overrides it. |
| `jarPath` | Optional override for the bundled JCodeIndex core. Usually leave empty. |
| `metricsEnabled` | Default `true`: offline, bounded local counters with a settings panel and JSON export; `false` stops all collection and writing. |
| `autoIndex` / `promptGuidance` / `proactiveHints` | Default `true`: background warm-up of Java workspaces, workspace-first routing rules, and high-confidence post-tool hints. Cooldown: `hintCooldownTurns` (default 3), `hintAdaptiveCooldown` (`true`), `hintCooldownStep` (1), `hintMaxCooldownTurns` (0 = 4× base). |
| `reportsDir` | Report directory relative to the project root; defaults to `.jindexer/reports`. |

The plugin passes `JINDEX_TOOL_PROFILE=core|full`. Advanced settings expose timeouts, paths and env vars. Selecting workspaces keeps `projects` in sync with DSH; removal only stops tracking — source and `.jindexer/` stay untouched.

## Accuracy and privacy

- **Indexes stay local.** Each project writes only to its `.jindexer/`; the indexing backend never uploads source.
- **Ready means usable.** Ready requires a fresh index and complete AST usage evidence; stale/incomplete/error states are explicit. Rebuild after major refactors or branch switches.
- **No invented progress.** Jobs show the core's real phase, processed/total counts, elapsed time and logs; leaving the panel does not cancel work and running jobs are reused.
- **WAL space is measurable.** The panel shows database, WAL and shared-memory storage. **Merge WAL** checkpoints/truncates releasable frames and returns a receipt without deleting files or promising a smaller main database.
- **Results are clues, not truth.** `jcode_audit` (underlying `detect_dead_code`) findings need verification for reflection, generated code, wiring and callbacks; `uncertain[]` items are not candidates.

## Troubleshooting

- **No projects yet:** add a workspace from the panel or context menu. The MCP server stays stopped until a project is configured.
- **Project is stale:** the core refresh policy decides automatic repair; click **Rebuild index** to force a full rebuild.
- **Java runtime not found:** install Java 21+ or set `javaPath` in plugin settings, then refresh the panel.
- **Facades or raw tools are missing:** check `toolProfile` and `toolLoading`. Core exposes only the 6 `jcode_*` facades; `full` exposes raw tools (load with `mcp__jcodeindex__load_tools`, or set `toolLoading:"eager"`). Within `core`, `verbose:true` returns complete flat fields.
- **UI looks outdated after an upgrade:** press DSH's top-right refresh button once.

## Development and links

```bash
npm test                       # unit and contract tests
node scripts/check-package.mjs # package, assets, docs and self-check gates
npm run smoke                  # real MCP smoke test; needs Java 21+ and the bundled jar
```

See [CHANGELOG.md](CHANGELOG.md) for changes and verification records, [skills/jcodeindex/SKILL.md](skills/jcodeindex/SKILL.md) for the slim facade guide, [docs/SKILL-REFERENCE.md](docs/SKILL-REFERENCE.md) for the full playbook and [LICENSE](LICENSE) for licensing.
