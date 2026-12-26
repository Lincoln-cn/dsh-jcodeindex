# dsh-jcodeindex

[![GitHub release](https://img.shields.io/github/v/release/Lincoln-cn/dsh-jcodeindex)](https://github.com/Lincoln-cn/dsh-jcodeindex/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

[English](README.md) · [简体中文](README.zh.md)

**Java/Spring code intelligence for DeepSeek Harness (DSH).** Query symbols, routes, beans, config or tests locally in the **Code Index** panel.

![Code Index overview in DSH](docs/screenshots/overview.png)

## What you get

- **Navigate and audit code, not just text.** Definitions, references, routes, bean wiring, config, tests and evidence-based dead-code candidates.
- **Usable, useful, worth calling.** A concise Java routing rule carries the current workspace's alias and entry points; hints are high-confidence and adaptive. **JCodeIndex 3.6.0 + plugin 1.8.0** accept an alias, workspace root or unique relative suffix; `jcode_impact(mode:"changes", summary_only:true)` starts from git edits.
- **Cheap by default, deep on demand.** Eager `core` exposes 6 facades (`jcode_impact`, `jcode_routes`, `jcode_beans`, `jcode_config`, `jcode_audit`, `jcode_index`) returning brief `answer`/`evidence[]`/`next.cursor`; `summary_only:true` gives counts + verify; `toolProfile:"full"` gives 32/34 raw tools.
- **See and improve adoption.** The **Code Index** panel shows freshness, storage and local metrics; hint breakdowns expose ineffective prompts.
- **Local by default.** Indexing, queries and metrics run on this machine. Disable metrics any time; they never store source, paths, queries or arguments.

## Requirements

| | |
| --- | --- |
| **DSH** | Desktop `0.3.0-rc.4` or newer |
| **Java** | Java 21+ (bundled JCodeIndex 3.6.0 core). Set `javaPath` if your default JDK is older. |
| **OS** | Windows verified; other desktops unverified. |

A native GraalVM executable is optional via `nativePath`. Managed downloads stay at official 3.2.0 while the bundled core is 3.6.0.

## Install

1. Install **JCodeIndex** from the DSH marketplace if listed, or from [GitHub Releases](https://github.com/Lincoln-cn/dsh-jcodeindex/releases).
2. After an update, press DSH's top-right refresh button if the UI looks stale; conversations persist.

## Quick start

1. Open **Code Index** in the DSH sidebar.
2. Click **Add workspace**, or right-click a workspace and choose **Use JCodeIndex index**.
3. Wait for **Ready**; rebuilds keep running in background.
4. Ask the assistant in natural language:

> Trace callers of `OrderService.createOrder` and what breaks if its signature changes.

> I just edited these files. Show the changed symbols and what this uncommitted diff may affect.

> Audit unused public methods and half-wired components with production/test/framework evidence. Which config keys are unbound, or bound but unread?

![Workspace context menu](docs/screenshots/workspace-menu.png)

### Tool profiles: core (default) or full

| `toolProfile` | Tool loading when `toolLoading` is omitted | Tools exposed |
| --- | --- | --- |
| `core` (default) | `eager`: directly callable, no `load_tools` step | 6 facades: `jcode_impact`, `jcode_routes`, `jcode_beans`, `jcode_config`, `jcode_audit`, `jcode_index` |
| `full` | `on-demand`: preload with `mcp__jcodeindex__load_tools`, or set `toolLoading: "eager"` | all 32 single-project tools, 34 with multi-project routing |

Core briefs return `answer`, `evidence[]` (≤5 `file:line`), `verify[]`, `next.cursor`, `index`, `truncated` and `report`. `summary_only:true` returns `counts`+`verify`+`answer`; `jcode_index` passes through. Reuse `next.cursor` unchanged; `verbose:true`/`detail:"full"` adds flat fields.

### Workspace-ready impact, changes and evidence (1.7.0–1.8.0)

`project` matches aliases, normalized roots, then a unique relative suffix or directory name. Missing/ambiguous multi-project names are rejected (`PROJECT_REQUIRED` with candidates), never guessed; single-project callers may omit it.

- `mode:"changes"` (`base`/`since`, default `HEAD`) reads tracked edits plus untracked non-ignored files: at most 6 changed symbols (`limit` ≤20) across ≤50 source files. Empty, resource-only, stale, unindexed and truncated cases become risks or next steps.
- `mode:"precheck", name:"…"` aggregates direct references, implementations, related tests, `risks[]`, `verify[]` and `next_steps[]` before an edit.

Both modes are static leads, not runtime proof; `index.fresh`/`index.negative_claim_safe` bound negative conclusions. A 1–8-file stale index may wait 3 seconds on first query; otherwise `index.refreshing`/`index_notice` + `job_id` return. Self-heal uses `/v1/refresh`; **Rebuild index** forces a full rebuild.

### Evidence-first config, audit and routes (1.8.0)

- `jcode_config(mode:"trace")` keeps matched bindings in brief `evidence[]`, with `match_type` (`exact`, `parent_prefix`, `child_binding`), `field_path` when owned by a field, and notes when `value_reads:0`: unproven reads do not mean the field is dead.
- `jcode_audit` adds `reason_code`, `reason_label`, `review_bucket` and reason distributions; filter with `min_confidence` or `reason`. Candidates, `uncertain[]` and framework uses still need verification.
- `jcode_routes` evidence includes `http_method`, `full_path` and `java_method`、`handler`. Zero-hit answers explain `negative_claim_safe`; `summary_only` counts separate total matches from returned items; cursors survive `verbose` projection changes.

### Routing, low-noise hints and adaptive cooldown

The injected ≤250-token Java routing rule names the current workspace's `project` and when to start with a facade: structural questions, current edits (`changes`), planning/review (`precheck`). Single-point lookups stay native.

Post-tool hints fire only on high-confidence structural signals in tracked Java projects (routes, bindings, beans, implementations, cross-file symbols; grep needs ≥2 production hits). Each carries the project and a `summary_only:true` call. Cooldown starts at `hintCooldownTurns` (3); with `hintAdaptiveCooldown:true`, each unconverted window adds `hintCooldownStep` (0–10, default 1) up to `hintMaxCooldownTurns` (0 = 4× base, or 1–200); conversion or explicit facade use resets it. Hints never rewrite results.

### Local adoption metrics

Metrics stay local (`metricsEnabled`, default on): ≤200 hashed-key sessions in `DSH_HOME/jcodeindex/metrics.json`; counters, tool names, categories and timestamps only — never source, path, query or argument. It tracks calls (core and full)/bytes (`jcodeBytes`, returned text bytes), `summary_only`, native `grep`/`read`, evidence → same-file `read` adoption within 3 turns, and `nativeFollowup` within 3 turns. Version 1.7.0 added `hintsByType`, `byTrigger`/`byFacade`/`byReason`, `facadeCalls`/`facadeErrors`/`facadeNoEvidenceCalls`; 1.8.0 inherits them. **Code Index** has **Projects & index** and **AI adoption** views with offline JSON export. `metricsEnabled:false` stops collection and writing.

### Token-saving routing and evidence safety

Core briefs default to 5 items / 12 KB. Call a facade first (brief or `summary_only:true`), then drill down with `limit`/`max_result_bytes`/`detail:"full"`. Do not repeat `grep`/`read` on returned evidence; run `verify[]` only when stale, zero or insufficient. When `index.fresh` or `index.negative_claim_safe` is false, zero results and "unused" are unreliable. One-click `dead-code`, `half-wired`, `config` and `all` audits write MD/JSON reports to `.jindexer/reports` (`reportsDir`, added to `.gitignore`).

`node scripts/benchmark/run.mjs` compares `core+eager` vs `full+on-demand` offline on 10 fixed tasks (real MCP schema bytes, scripted plan and replay). Real-model success and real adoption are **not measured**; see [docs/benchmark-report.md](docs/benchmark-report.md).

## Configuration

Open **DSH → Plugins → JCodeIndex** to configure projects, runtime, tool loading and advanced options.

![JCodeIndex settings card](docs/screenshots/settings.png)

| Field | Purpose |
| --- | --- |
| `projectRoot` | Single project root. The index lives in its `.jindexer/` directory. |
| `projects` | List of `{ name, root }` projects; when non-empty it takes precedence over `projectRoot`. |
| `runtimeMode` | `auto` (default), `java`, or `native`. Auto prefers Java 21+ then native. |
| `javaPath` / `nativePath` | Preferred Java executable or existing native executable, when needed. |
| `toolProfile` | `core` (default): 6 task facades. `full`: all underlying tools. Custom jars should be `3.6.x`-compatible. |
| `toolLoading` | `on-demand` or `eager`; omit to follow the profile default (`core` → `eager`, `full` → `on-demand`). |
| `jarPath` | Optional override for the bundled JCodeIndex core. Usually leave empty. |
| `metricsEnabled` | Default `true`: bounded local counters; `false` stops collection and writes. |
| `auto_refresh` | Core-side refresh setting (default `true`); `/v1/refresh` decides incremental/full, single-flight and cooldown. `index_notice` reports deferred work. |
| `autoIndex` / `promptGuidance` / `proactiveHints` | Default `true`: warm-up, workspace routing and high-confidence hints. Cooldown: `hintCooldownTurns` (3), `hintAdaptiveCooldown` (`true`), `hintCooldownStep` (1), `hintMaxCooldownTurns` (0 = 4× base). |
| `reportsDir` | Report directory relative to the project root; defaults to `.jindexer/reports`. |

The plugin passes `JINDEX_TOOL_PROFILE=core|full`; advanced settings expose timeouts, paths and env vars. Selecting workspaces syncs `projects`; removal only stops tracking — source and `.jindexer/` stay untouched.

## Accuracy and privacy

- **Indexes stay local.** Each project writes only to its `.jindexer/`; the backend never uploads source.
- **Ready means usable.** Ready requires a fresh index and complete AST usage evidence; stale/incomplete/error states are explicit. Rebuild after major refactors or branch switches.
- **No invented progress.** Jobs show the core's real phase, counts, elapsed time and logs; leaving the panel does not cancel work and running jobs are reused.
- **WAL space is measurable.** The panel shows database, WAL and shared-memory storage. **Merge WAL** checkpoints/truncates releasable frames and returns a receipt without deleting files or promising a smaller main DB.
- **Results are clues, not truth.** `jcode_audit` (underlying `detect_dead_code`) findings need verification for reflection, generated code, wiring and callbacks; `uncertain[]` items are not candidates.

## Troubleshooting

- **No projects yet:** add a workspace from the panel or context menu. The MCP server stays stopped until a project is configured.
- **Project is stale:** the core refresh policy decides automatic repair; click **Rebuild index** to force a full rebuild.
- **Java runtime not found:** install Java 21+ or set `javaPath` in plugin settings, then refresh the panel.
- **Facades or raw tools are missing:** check `toolProfile` and `toolLoading`. Core exposes only the 6 `jcode_*` facades; `full` exposes raw tools (load with `mcp__jcodeindex__load_tools`, or set `toolLoading:"eager"`). Within `core`, `verbose:true` returns complete flat fields.
- **AI rarely calls JCodeIndex:** check workspace routing and **AI adoption** breakdowns. Unconverted hints are throttled automatically; workspace-aware routing is the primary path. Real adoption is measured locally, not assumed.

## Development and links

```bash
npm test                       # unit and contract tests
node scripts/check-package.mjs # package, assets, docs and self-check gates
npm run smoke                  # real MCP smoke test; needs Java 21+ and the bundled jar
```

See [CHANGELOG.md](CHANGELOG.md) for changes and verification records, [skills/jcodeindex/SKILL.md](skills/jcodeindex/SKILL.md) for the slim facade guide, [docs/SKILL-REFERENCE.md](docs/SKILL-REFERENCE.md) for the full playbook, [docs/ai-adoption-analysis.md](docs/ai-adoption-analysis.md) for necessity and adoption analysis, and [LICENSE](LICENSE) for licensing.
