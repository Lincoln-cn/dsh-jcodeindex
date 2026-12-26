# dsh-jcodeindex

[![GitHub release](https://img.shields.io/github/v/release/Lincoln-cn/dsh-jcodeindex)](https://github.com/Lincoln-cn/dsh-jcodeindex/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

[English](README.md) · [简体中文](README.zh.md)

**Java/Spring code intelligence for DeepSeek Harness (DSH).** Bundles JCodeIndex 3.7.0 core and a local MCP server: query symbols, routes, beans, config and change impact with evidence, and manage indexes and local metrics in **Code Index**.

![Code Index overview in DSH](docs/screenshots/overview.png)

*Real DSH window: a background rebuild is running. Session and workspace identifiers are mosaicked.*

## Why use it

- **Beyond grep**: references, implementations, routes → handlers, bean wiring, config → read sites, related tests and impact — with `file:line`, `verify` and `negative_claim_safe` boundaries.
- **Start from your edits**: `jcode_impact(mode:"changes", summary_only:true)` reads current git changes; `precheck` reviews before editing.
- **Local by default**: indexing, queries and metrics stay here; metrics can be disabled and are **never source**, project names, paths, queries or arguments.

## Requirements

| | |
| --- | --- |
| **DSH** | Desktop `0.3.0-rc.4` or newer (`engines.dsh`) |
| **Java** | Java 21+ for the bundled JCodeIndex 3.7.0 core; set `javaPath` if the default JDK is older. |
| **OS** | Windows verified; other DSH desktops are not yet end-to-end verified. |

Optional GraalVM via `nativePath`; managed native downloads stay at official 3.2.0; bundled core is 3.7.0.

## Install

1. Install from the DSH marketplace search (**JCodeIndex**; subject to listing) or [GitHub Releases](https://github.com/Lincoln-cn/dsh-jcodeindex/releases).
2. If the UI looks old after updating, press DSH's top-right refresh once; running sessions persist.

Version **1.9.0** bundles `java-code-indexer-3.7.0`; see [CHANGELOG.md](CHANGELOG.md) for changes and verification.

## Quick start

1. Open **Code Index** in the DSH sidebar.
2. Click **Add workspace**, or right-click a workspace → **Use JCodeIndex index**.
3. Wait for **Ready**; rebuilds keep running when you leave.
4. Ask in natural language, for example:

> Trace callers of `OrderService.createOrder` and what breaks if its signature changes.

> I just edited these files. Show the changed symbols and what this uncommitted diff may affect.

> Audit unused public methods and half-wired components with production/test/framework evidence. Which config keys are unbound or unread?

![Workspace context menu](docs/screenshots/workspace-menu.png)

*Right-click a workspace to hand it to JCodeIndex; background content is mosaicked.*

Bundled [skills/jcodeindex/SKILL.md](skills/jcodeindex/SKILL.md) is a <4000-char selection guide; full playbook: [docs/SKILL-REFERENCE.md](docs/SKILL-REFERENCE.md).

### Tool profiles: core (default) or full

| `toolProfile` | When `toolLoading` is omitted | Tools exposed |
| --- | --- | --- |
| `core` (default) | `eager`: directly callable | 6 task facades: `jcode_impact`, `jcode_routes`, `jcode_beans`, `jcode_config`, `jcode_audit`, `jcode_index` |
| `full` | on-demand: preload with `mcp__jcodeindex__load_tools`, or set `toolLoading:"eager"` | all underlying tools: 32 single-project, 34 with multi-project routing |

A `core` brief returns `answer`, `evidence[]` (≤5 `file:line`), `verify[]`, `next.cursor`, `index`, `truncated` and `report`; default 5 items/12 KB. `summary_only:true` returns only `answer`, `counts`, `verify` and `next`/`index`; `verbose:true`/`detail:"full"` gives full fields.

## What works now (JCodeIndex 3.7.0 + plugin 1.9.0)

### Evidence first: config, audit and routes

- `jcode_config(mode:"trace")` keeps matched bindings in brief `evidence[]` with `match_type` (`exact`/`parent_prefix`/`child_binding`) and full `field_path` where a field owns it. `value_reads:0` means no statically resolvable `@Value` read site, not an unused field.
- `jcode_audit` candidates carry `reason_code`, `reason_label`, `review_priority`, `review_bucket` (`likely_safe_to_delete`/`needs_review`/`probably_still_used`) and `confidence_reason`; summaries add reason counts; filter via `min_confidence` (`medium`/`high`) and `reason`. Candidates, `uncertain[]` and framework uses need verification.
- `jcode_routes` evidence: `http_method`, `full_path`, `java_method`, `handler`, `controller`, `signature`, `parameters`, `return_type`. Zero-hit answers state `negative_claim_safe` and its basis; only a `fresh` index with complete AST usage evidence supports static negatives.
- **Omission describes itself**: brief `evidence[]` caps at 5; more items add `evidence_truncated:true`, `evidence_total`, `evidence_omitted` and `evidence_note`; `verbose:true`/`detail:"full"` returns all. `truncated` means page/byte truncation only.
- **Cursors follow real matches**: `summary_only` `counts` separate matches from returned (`returned:0`, `expanded:false`, `detail_omitted:true`); brief and `summary_only` share `next.cursor`. Zero-hit audits return `next:null`, `truncated:false`, `counts.has_more:false`; `framework_usage[]` yields no cursor.

### Start from your workspace and current changes

- `jcode_impact(mode:"changes")` (`base`/`since` default `HEAD`): tracked uncommitted edits and untracked non-ignored files; at most 6 changed symbols (limit ≤ 20) across ≤ 50 source files, reusing the precheck summary. Empty, stale, unindexed or truncated cases become risks or next steps — never "no impact".
- `jcode_impact(mode:"precheck", name:"…")`: direct references, implementations, related tests, `risks[]`, `verify[]` and `next_steps[]` in one summary. `mode:"paths"` adds bounded multi-hop chains (direction `callers|callees|both`; `depth` default 3, max 5; ≤200 nodes): hops carry `kind`/`confidence`/`file:line` via `edges[]`; `cycles[]`, `unresolved[]`, `entry_points[]`; `boundary_nodes[]` only when depth-limited; `truncated_reason`.
- `project`: configured aliases, normalized roots, then a unique relative suffix or path; ambiguity is rejected with candidates. Multi-project calls without it return `PROJECT_REQUIRED`.
- `summary_only:true` stays compact; `index.fresh`/`index.negative_claim_safe` bound negatives. Both modes are static leads, not runtime proof.

### Workspace routing and low-noise hints

For Java/Spring tasks the injected routing rule (≤250 tokens) names the `project` alias: structure → facade, current edits → `changes`, review → `precheck`, single-point lookups → native.

Native hints fire only on high-confidence signals in tracked Java projects (routes, bindings, injections, implementations, cross-file symbols; ≥2 production hits). Each carries `project` and a `summary_only:true` next step; results are never rewritten. `hintCooldownTurns` defaults to 3; `hintAdaptiveCooldown` (`true`) adds `hintCooldownStep` (0–10, default 1) per unconverted window up to `hintMaxCooldownTurns` (0 = 4× base, or 1–200), reset on conversion or facade use.

### Auto refresh and background jobs

`auto_refresh` (default `true`) lets the core refresh single-flight when a query hits a stale/empty/legacy index; responses still return with `index.refreshing:true` and `index_notice` (`job_id`). First queries on 1–8-file increments wait ≤3 s, then return non-blocking; stale results are not current facts. Self-heal calls `/v1/refresh`; **Rebuild index** forces a full rebuild.

`autoIndex` warm-up, `promptGuidance` routing and `proactiveHints` default on. One-click audits (`dead-code`, `half-wired`, `config`, `all`) run the core `audit` CLI (underlying `detect_dead_code`) and write MD/JSON to `reportsDir` (default `.jindexer/reports`, added to `.gitignore`). Jobs show real phases and survive leaving.

### Local adoption metrics

Local only (`metricsEnabled`, default on): ≤200 hashed-session keys in `DSH_HOME/jcodeindex/metrics.json` store counters, tool names, categories, timestamps — **never source**, project, path, query or argument. Tracks calls (core/full), `jcodeBytes` (returned text bytes, not exact tokens), `summary_only`, native `grep`/`read`, `nativeFollowup` (follow-ups ≤3 turns), evidence → same-file `read` adoption ≤3 turns, and audit reports. Facets: `hintsByType`, `byFacade`, `facadeErrors`, `facadeNoEvidenceCalls`. **Code Index** renders `—` for unknown values and exports JSON offline, `metricsEnabled:false` stops collection.

`node scripts/benchmark/run.mjs` compares `core+eager` vs `full+on-demand` offline on 10 fixed tasks (real MCP schema sizes, scripted call plan, replay). Real-model success and real-user adoption are **not measured**; see [docs/benchmark-report.md](docs/benchmark-report.md).

## Configuration

Open **DSH → Plugins → JCodeIndex**; settings cover projects, runtime, tool loading and advanced options.

![JCodeIndex settings card](docs/screenshots/settings.png)

*Multi-project and on-demand loading options; project names and paths are mosaicked.*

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

The plugin passes `JINDEX_TOOL_PROFILE=core|full`; advanced settings expose timeouts, paths and env vars. Workspace selection syncs `projects`; removal stops tracking.

## Accuracy and privacy

- **Local indexes**: only under each project's `.jindexer/`; the backend never uploads source.
- **Ready means fresh**: fresh index plus complete AST usage evidence; stale/incomplete/error states are explicit. Rebuild after major refactors or branch switches.
- **Honest progress**: jobs show real phases, counts and logs; leaving does not cancel them and running jobs are reused.
- **Measurable WAL**: **Merge WAL** checkpoints/truncates releasable frames with a receipt; never deletes files or promises a smaller main DB.
- **Leads, not truth**: `jcode_audit` (`detect_dead_code`) candidates need checks for reflection, generated code, wiring and callbacks; `uncertain[]` is not a candidate list. `changes`/`precheck`/`paths` are static leads, not runtime proof.

## Troubleshooting

- **No projects yet**: add one from the panel or context menu; MCP stays stopped until configured.
- **Stale project**: self-heal follows core policy; **Rebuild index** forces a full rebuild.
- **Java missing**: install Java 21+ or set `javaPath`, then refresh.
- **Missing facades/tools**: check `toolProfile`/`toolLoading`; `core` exposes only the 6 facades; `full` has no facades; use `verbose:true` in `core` for full fields.
- **Low AI usage**: check routing and **AI adoption** facets; unconverted hints back off automatically.

## Development and links

```bash
npm test                       # unit + contract tests
node scripts/check-package.mjs # package/docs/contract gates
npm run smoke                  # real MCP smoke (needs Java 21+)
```

Changes and verification: [CHANGELOG.md](CHANGELOG.md). Slim skill: [skills/jcodeindex/SKILL.md](skills/jcodeindex/SKILL.md); full playbook: [docs/SKILL-REFERENCE.md](docs/SKILL-REFERENCE.md). Adoption analysis: [docs/ai-adoption-analysis.md](docs/ai-adoption-analysis.md). License: [LICENSE](LICENSE).
