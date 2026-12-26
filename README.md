# dsh-jcodeindex

[![GitHub release](https://img.shields.io/github/v/release/Lincoln-cn/dsh-jcodeindex)](https://github.com/Lincoln-cn/dsh-jcodeindex/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

[English](README.md) · [简体中文](README.zh.md)

**Java/Spring code intelligence for DeepSeek Harness (DSH).** Bundles JCodeIndex 3.8.1 core and a local MCP server: query symbols, routes, beans, config and change impact with evidence, and manage indexes and metrics in **Code Index**.

![Code Index overview in DSH](docs/screenshots/overview.png)

*Real DSH window during a background rebuild; identifiers are mosaicked.*

## Why use it

- **Beyond grep**: references, implementations, routes, beans, config reads, tests, impact — with `file:line`, `verify`, `negative_claim_safe` boundaries.
- **Start from your edits**: `jcode_impact(mode:"changes", summary_only:true)` reads git changes; `precheck` reviews edits.
- **Local by default**: indexing and metrics stay local; disable them anytime — **never source**, project names, paths, queries or arguments.

## Requirements

| | |
| --- | --- |
| **DSH** | Desktop `0.3.0-rc.4` or newer (`engines.dsh`) |
| **Java** | Java 21+ for the bundled JCodeIndex 3.8.1 core; set `javaPath` if the default JDK is older. |
| **OS** | Windows verified; other DSH desktops are not yet end-to-end verified. |

Optional GraalVM via `nativePath`; managed native downloads stay at official 3.2.0.

## Install

1. Install from the DSH marketplace (**JCodeIndex**; subject to listing) or [GitHub Releases](https://github.com/Lincoln-cn/dsh-jcodeindex/releases).
2. If the UI looks old after updating, press DSH's top-right refresh once; sessions persist.

Version **1.11.0** bundles `java-code-indexer-3.8.1`; see [CHANGELOG.md](CHANGELOG.md) for changes and verification.

## Quick start

1. Open **Code Index** in the DSH sidebar.
2. Click **Add workspace**, or right-click a workspace → **Use JCodeIndex index**.
3. Wait for **Ready**; rebuilds keep running when you leave.
4. Ask in natural language, for example:

> Trace callers of `OrderService.createOrder` and what breaks if its signature changes.

> I just edited these files. Show the changed symbols and what this uncommitted diff may affect.

> Audit unused public methods and half-wired components with production/test/framework evidence. Which config keys are unbound or unread?

![Workspace context menu](docs/screenshots/workspace-menu.png)

*Right-click a workspace to use JCodeIndex; background is mosaicked.*

Bundled [skills/jcodeindex/SKILL.md](skills/jcodeindex/SKILL.md) is a <4000-char guide; full playbook: [docs/SKILL-REFERENCE.md](docs/SKILL-REFERENCE.md).

### Tool profiles: core (default) or full

| `toolProfile` | When `toolLoading` is omitted | Tools exposed |
| --- | --- | --- |
| `core` (default) | `eager`: directly callable | 6 task facades: `jcode_impact`, `jcode_routes`, `jcode_beans`, `jcode_config`, `jcode_audit`, `jcode_index` |
| `full` | on-demand: preload with `mcp__jcodeindex__load_tools`, or set `toolLoading:"eager"` | all underlying tools: 32 single-project, 34 with multi-project routing |

A `core` brief returns `answer`, `evidence[]`, `verify[]`, `next.cursor`, `index`, `truncated`, `report` (default 5 items/12 KB); `verbose:true` gives full fields; `summary_only:true` keeps `answer`, `counts`, `verify`, `next`/`index`.

## What works now (JCodeIndex 3.8.1 + plugin 1.11.0)

### Evidence first: config, audit and routes

- `jcode_config(mode:"trace")` `evidence[]` keeps `match_type` and full `field_path` where owned. `value_reads:0` means no statically resolvable `@Value` read site, not an unused field.
- `jcode_audit` candidates carry `reason_code`, `reason_label`, `review_priority`, `review_bucket`, `confidence_reason`; summaries add reason counts; filter via `min_confidence` and `reason`. Candidates, `uncertain[]` and framework uses need verification.
- `jcode_routes` evidence: `http_method`, `full_path`, `java_method`, `handler`, `controller`, `signature` and parameters. Zero-hit answers state `negative_claim_safe`; static negatives need a `fresh` index with complete AST usage evidence.
- **Omission describes itself**: brief `evidence[]` caps at 5; more items add `evidence_truncated:true`, `evidence_total`, `evidence_omitted`; `verbose:true`/`detail:"full"` returns all.
- **Cursors follow real matches**: `summary_only` `counts` separate matches from returned (`returned:0`, `expanded:false`); brief and `summary_only` share `next.cursor`. Zero-hit audits return `next:null`, `truncated:false`, `has_more:false`; `framework_usage[]` yields no cursor.

### Start from your workspace and current changes

- `jcode_impact(mode:"changes")` (`base`/`since` default `HEAD`): tracked edits and untracked non-ignored files; at most 6 changed symbols (limit ≤ 20) across ≤ 50 source files, reusing precheck. Empty, stale, unindexed or truncated cases become risks or next steps — never "no impact".
- `jcode_impact(mode:"precheck", name:"…")`: references, implementations, related tests, `risks[]`, `verify[]`, `next_steps[]`. `mode:"paths"` adds bounded chains (direction `callers|callees|both`; `depth` default 3, max 5; ≤200 nodes): hops carry `kind`/`confidence`/`file:line` via `edges[]`; `cycles[]`, `unresolved[]`, `entry_points[]`; `boundary_nodes[]` only when depth-limited; `truncated_reason`.
- `jcode_impact(mode:"tests")` (core 3.8.1 / plugin 1.11.0, breaking): select tests from `name` (method/class), `files[]` or `base`/`head` (-U0 diff; `max_changes` default 20, max 50). Legacy `related_tests` and old args are rejected. JUnit 4/5 annotations on Java methods only: `tests[]` carry `selector`, `bucket` (`direct`/`transitive`), `confidence`, `depth`, `covers[]`; `changes[]` `status`: `covered`/`weak_only`/`no_test_found`. `name_only` paths and `name_pattern` go only to `weak_candidates[]` (`name_only_path`), never strong tests; `suggested_commands[]` are suggestions only (`executed:false`, `covers_tests`). No MockMvc-route/config-key/bean-name inference; zero strong matches cannot justify skipping tests.
- **3.8.1 patch** (#38–#42): `tests`/`paths` paging returns `next: {cursor}` again; `summary_only` never cites withheld `report`/`suggested_commands`; `changes_analyzed` exposes `max_changes` truncation; lifecycle methods strongly cover their test classes; `@Nested` uses runnable `Outer$Inner` names with enclosing-field resolution (index format 5; rebuild required).
- `project`: configured aliases, normalized roots, then a unique relative suffix or path; ambiguity is rejected with candidates. Multi-project calls without it return `PROJECT_REQUIRED`.
- `summary_only:true` stays compact; `index.fresh`/`index.negative_claim_safe` bound negatives.

### Workspace routing and low-noise hints

For Java/Spring tasks the ≤250-token routing rule names the `project` alias: structure → facade, edits → `changes`, review → `precheck`, lookups → native.

Native hints fire on high-confidence signals in tracked Java projects (≥2 production hits). Each carries `project` and a `summary_only:true` next step; results stay unchanged. `hintCooldownTurns` default 3; `hintAdaptiveCooldown` (`true`) adds `hintCooldownStep` (0–10, default 1) per unconverted window up to `hintMaxCooldownTurns` (0 = 4× base, or 1–200), reset on conversion or facade use.

### Auto refresh and background jobs

`auto_refresh` (default `true`) lets the core refresh single-flight on a stale/empty/legacy index; responses carry `index.refreshing:true` and `index_notice` (`job_id`). First queries on 1–8-file increments wait ≤3 s, else return non-blocking; stale results are not current. Self-heal calls `/v1/refresh`; **Rebuild index** forces one.

`autoIndex`, `promptGuidance` and `proactiveHints` default on. One-click audits (`dead-code`, `half-wired`, `config`, `all`) run the `audit` CLI and write MD/JSON to `reportsDir` (default `.jindexer/reports`, added to `.gitignore`).

### Local adoption metrics

Local only (`metricsEnabled`, default on): ≤200 hashed-session keys in `DSH_HOME/jcodeindex/metrics.json` store counters, tool names, categories, timestamps — **never source**, project, path, query, argument. Tracks calls (core/full), `jcodeBytes`, `summary_only`, native `grep`/`read`, `nativeFollowup` (≤3 turns), same-file `read` adoption ≤3 turns, audit reports. Facets: `hintsByType`, `byFacade`, `facadeErrors`, `facadeNoEvidenceCalls`. **Code Index** shows `—` for unknown values, exports JSON offline; `metricsEnabled:false` stops it.

`node scripts/benchmark/run.mjs` compares `core+eager` vs `full+on-demand` offline on 10 fixed tasks (real MCP schema sizes, scripted plan, replay). Real-model success and real-user adoption are **not measured**; see [docs/benchmark-report.md](docs/benchmark-report.md).

## Configuration

Open **DSH → Plugins → JCodeIndex**; settings cover projects, runtime, tool loading and advanced options.

![JCodeIndex settings card](docs/screenshots/settings.png)

*Multi-project and on-demand options; names and paths are mosaicked.*

| Field | Purpose |
| --- | --- |
| `projectRoot` | Project root; index in its `.jindexer/`. |
| `projects` | `{ name, root }` list; overrides `projectRoot`. |
| `runtimeMode` | `auto` (default), `java` or `native`; auto prefers Java 21+. |
| `javaPath` / `nativePath` | Preferred Java or existing native executable. |
| `toolProfile` | `core` (default): 6 facades; `full`: all tools (custom jars `3.6.x`). |
| `toolLoading` | `eager` or `on-demand`; omitted uses the profile default. |
| `jarPath` | Optional bundled-core override. |
| `metricsEnabled` | Default `true`: bounded local counters; `false` stops them. |
| `auto_refresh` | Core refresh (default `true`); `/v1/refresh` handles mode/cooldown; `index_notice` reports deferral. |
| `autoIndex` / `promptGuidance` / `proactiveHints` | Default `true`: warm-up, routing, hints. `hintCooldownTurns` 3, `hintCooldownStep` 1, `hintMaxCooldownTurns` 0 (4× base). |
| `reportsDir` | Report dir relative to project root; default `.jindexer/reports`. |

Passes `JINDEX_TOOL_PROFILE=core|full`; advanced settings: timeouts, paths, env vars. Workspace selection syncs `projects`; removal stops tracking.

## Accuracy and privacy

- **Local indexes**: only under each project's `.jindexer/`; the backend never uploads source.
- **Ready means fresh**: fresh index plus complete AST usage evidence; stale/incomplete/error states are explicit.
- **Honest progress**: jobs show real phases and counts, keep running if you leave, and are reused.
- **Measurable WAL**: **Merge WAL** checkpoints/truncates releasable frames with a receipt; never deletes files or promises a smaller DB.
- **Leads, not truth**: `jcode_audit` (`detect_dead_code`) candidates need checks for reflection/generated code/wiring/callbacks; `uncertain[]` is not a candidate list. `changes`/`precheck`/`paths`/`tests` are static leads, not runtime proof.

## Troubleshooting

- **No projects yet**: add one from the panel or context menu; MCP stays stopped until configured.
- **Stale project**: self-heal follows core policy; **Rebuild index** forces a full rebuild.
- **Java missing**: install Java 21+ or set `javaPath`, then refresh.
- **Missing facades/tools**: check `toolProfile`/`toolLoading`; `core` exposes 6 facades; `full` has none; use `verbose:true` for full fields.
- **Low AI usage**: check routing and **AI adoption** facets; unconverted hints back off.

## Development and links

```bash
npm test                       # unit + contract tests
node scripts/check-package.mjs # package/docs/contract gates
npm run smoke                  # real MCP smoke (needs Java 21+)
```

Changes and verification: [CHANGELOG.md](CHANGELOG.md). Adoption analysis: [docs/ai-adoption-analysis.md](docs/ai-adoption-analysis.md). License: [LICENSE](LICENSE).
