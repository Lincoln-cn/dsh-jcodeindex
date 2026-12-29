# dsh-jcodeindex

[![GitHub release](https://img.shields.io/github/v/release/Lincoln-cn/dsh-jcodeindex)](https://github.com/Lincoln-cn/dsh-jcodeindex/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

[English](README.md) · [简体中文](README.zh.md)

**Java/Spring code intelligence for DeepSeek Harness (DSH).** Bundles JCodeIndex 3.9.0 core and a local MCP server for symbols, routes, beans, config, tests and change impact, plus index and metrics panels.

![Code Index overview in DSH](docs/screenshots/overview.png)

*Real DSH window during a background rebuild; identifiers are mosaicked.*

## Requirements

| | |
| --- | --- |
| **DSH** | Desktop `0.3.0-rc.4` or newer (`engines.dsh`) |
| **Java** | Java 21+ for the bundled JCodeIndex 3.9.0 core; set `javaPath` if the default JDK is older. |
| **OS** | Windows verified; other DSH desktops are not yet end-to-end verified. |

Optional GraalVM via `nativePath`; managed native downloads stay at official 3.2.0.

## Install

1. Install from the DSH marketplace (**JCodeIndex**; subject to listing) or [GitHub Releases](https://github.com/Lincoln-cn/dsh-jcodeindex/releases).
2. If the UI looks old after updating, press DSH's top-right refresh once; sessions persist.

Version **1.13.0** bundles `java-code-indexer-3.9.0`; see [CHANGELOG.md](CHANGELOG.md) for changes and verification.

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
| `full` | on-demand: preload with `mcp__jcodeindex__load_tools`, or set `toolLoading:"eager"` | all underlying tools: 33 single-project, 35 with multi-project routing |

A `core` brief returns `answer`, `evidence[]`, `verify[]`, `next.cursor`, `index`, `truncated`, `report` (default 5 items/12 KB); `verbose:true` gives full fields; `summary_only:true` keeps `answer`, `counts`, `verify`, `next`/`index`.

## What works now (JCodeIndex 3.9.0 + plugin 1.13.0)

### Evidence first: config, audit and routes

- `jcode_config(mode:"trace")` `evidence[]` keeps `match_type` and full `field_path`; `value_reads:0` means no static `@Value` read site, not an unused field.
- **3.9.0 config chain**: `jcode_config(mode:"chain", config_key:"…")` (full: `trace_config_chain`) returns `config_entries`, `bindings`, `chains`, `conditional_usages`, `gaps`; bindings report `value_reads`/`getter_refs`/`field_reads`/`environment_reads`. `parent_prefix` ≠ leaf exists; zero readers ≠ unused; reflection/SpEL unknown; static wiring ≠ runtime proof.
- `jcode_audit` candidates carry `reason_code`, `reason_label`, `review_priority`, `review_bucket`; filter by `min_confidence`/`reason`. Candidates, `uncertain[]` and framework uses need verification.
- `jcode_routes` evidence: `http_method`, `full_path`, `java_method`, `handler`; zero-hit answers state `negative_claim_safe` only with a `fresh` index and complete AST usage evidence.
- **Omission describes itself**: brief `evidence[]` caps at 5; more items add `evidence_truncated:true`/`evidence_total`/`evidence_omitted`; `verbose:true` returns all.
- **Cursors follow real matches**: `summary_only` `counts` separate matches from returned (`returned:0`, `expanded:false`); zero-hit audits return `next:null`, `truncated:false`, `has_more:false`; `framework_usage[]` yields no cursor.

### Start from your workspace and current changes

- `jcode_impact(mode:"changes")` (`base`/`since` default `HEAD`): tracked edits and untracked non-ignored files; ≤6 changed symbols (limit ≤ 20), ≤50 source files, reusing precheck; empty/stale/unindexed/truncated cases become risks or next steps — never "no impact".
- `jcode_impact(mode:"precheck", name:"…")`: references, implementations, related tests, `risks[]`, `verify[]`, `next_steps[]`. `mode:"paths"`: bounded chains (direction `callers|callees|both`; `depth` default 3, max 5; ≤200 nodes), hops carry `kind`/`confidence`/`file:line` via `edges[]`; `cycles[]`, `unresolved[]`, `entry_points[]`; `boundary_nodes[]` only when depth-limited; `truncated_reason`.
- `jcode_impact(mode:"tests")` (core 3.8.2 / plugin 1.12.0, breaking): select tests from `name`, `files[]` or `base`/`head` (git -U0; `max_changes` 20, max 50). Java-method JUnit 4/5 only: `tests[]` carry `selector`, `bucket` (`direct`/`transitive`), `confidence`, `depth`, `covers[]`; `changes[]` `status`: `covered`/`weak_only`/`no_test_found`. `name_only` paths and `name_pattern` go only to `weak_candidates[]` (`name_only_path`); `suggested_commands[]` are suggestions (`executed:false`). No MockMvc/config/bean inference; zero strong matches cannot justify skipping tests.
- **3.8.1 patch** (#38–#42): `tests`/`paths` paging returns `next: {cursor}`; `summary_only` never cites withheld `report`/`suggested_commands`; `changes_analyzed` exposes `max_changes` truncation; lifecycle methods strongly cover their test classes; `@Nested` uses runnable `Outer$Inner` names with enclosing-field resolution (index format 5; rebuild).
- **3.8.2 patch** (#43–#46, plugin #6–#8): `degraded` in-memory overview while SQLite is busy (bounded reads, 503 `control_timeout` at 3 s); `snapshot_kind`/`commit_verified` gate `negative_claim_safe`; incremental waits expose `waited_ms`/`stale_reason`/`next_retry_after_ms`; `-32602 Invalid params`; warm-up retries 3×; hint dedupe per facade+files for 200 rounds (`@Autowired` ignored); metrics add `facadeParamErrors`/`facadeServerErrors`/`facadeTimeouts`.
- `summary_only:true` stays compact; `index.fresh`/`index.negative_claim_safe` bound negatives.
- `project`: configured aliases, normalized roots, then a unique relative suffix or path; ambiguity is rejected with candidates. Multi-project calls without it return `PROJECT_REQUIRED` (`-32602 Invalid params`, `error.data.available_projects`).

### Workspace routing and low-noise hints

For Java/Spring, the ≤250-token routing rule names the `project` alias: structure → facade, edits → `changes`, review → `precheck`, lookups → native.

Native hints fire on high-confidence signals in tracked Java projects (≥2 production hits); each carries `project` and a `summary_only:true` next step; results stay unchanged. `hintCooldownTurns` default 3; `hintAdaptiveCooldown` (`true`) adds `hintCooldownStep` (0–10, default 1) up to `hintMaxCooldownTurns` (0 = 4× base, 1–200), reset on conversion or facade use. Hints dedupe per facade+files for 200 rounds (`@Autowired` ignored); streaks reset only on real conversion.

### Auto refresh and background jobs

`auto_refresh` (default `true`) refreshes single-flight on stale/empty/legacy indexes; responses carry `index.refreshing:true` and `index_notice` (`job_id`). Incremental refreshes wait ≤3 s (`waited_ms`); full rebuilds stay non-blocking; stale answers add `stale_reason`/`next_retry_after_ms`. Self-heal calls `/v1/refresh`; **Rebuild index** forces one.

`autoIndex`, `promptGuidance` and `proactiveHints` default on. Warm-up failures retry 3× with backoff; disabled/manual-attention states are not retried. One-click audits (`dead-code`, `half-wired`, `config`, `all`) run the `audit` CLI and write MD/JSON to `reportsDir` (default `.jindexer/reports`, in `.gitignore`).

### Local adoption metrics

Local only (`metricsEnabled`, default on): ≤200 hashed-session keys in `DSH_HOME/jcodeindex/metrics.json` keep counters, tool names, categories, timestamps — **never source**, project, path, query or argument. Tracks calls (core/full), `jcodeBytes`, `summary_only`, native `grep`/`read`, `nativeFollowup` (≤3 turns), same-file `read` adoption, audit reports. Facets: `hintsByType`, `byFacade`, `facadeErrors` (`facadeParamErrors`/`facadeServerErrors`/`facadeTimeouts`), `facadeNoEvidenceCalls`. **Code Index** shows `—` for unknown values and exports JSON offline; `metricsEnabled:false` stops it.

`node scripts/benchmark/run.mjs` compares `core+eager` vs `full+on-demand` on 10 fixed tasks (real MCP schema, scripted plan, replay); real-model success and real-user adoption are **not measured** — see [docs/benchmark-report.md](docs/benchmark-report.md).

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
| `jarPath` | Optional core override. |
| `metricsEnabled` | Default `true`: bounded counters; `false` stops. |
| `auto_refresh` | Core refresh (default `true`); `/v1/refresh` handles mode/cooldown; `index_notice` reports deferral. |
| `autoIndex` / `promptGuidance` / `proactiveHints` | Default `true`: warm-up, routing, hints. |
| `reportsDir` | Default `.jindexer/reports`. |

Passes `JINDEX_TOOL_PROFILE=core|full`; advanced settings: timeouts, paths, env vars; workspace selection syncs `projects`.

## Accuracy and privacy

- **Local indexes**: only under each project's `.jindexer/`; the backend never uploads source.
- **Ready means fresh**: fresh index, complete AST usage evidence and verified provenance (`snapshot_kind`, `commit_verified`); stale/incomplete/error states are explicit and `negative_claim_safe` stays false without verified provenance. Jobs show real phases and counts and keep running if you leave.
- **Honest progress**: jobs show real phases and counts, keep running when you leave, and are reused.
- **Leads, not truth**: `jcode_audit` (`detect_dead_code`) candidates need checks for reflection/generated code/wiring/callbacks; `uncertain[]` is not a candidate list. `changes`/`precheck`/`paths`/`tests` are static leads, not runtime proof.

## Troubleshooting

- **No projects yet**: add one from the panel or context menu; MCP stays stopped until configured.
- **Stale project**: self-heal follows core policy; **Rebuild index** forces a full rebuild.
- **Java missing**: install Java 21+ or set `javaPath`, then refresh.
- **Low AI usage**: check routing and **AI adoption** facets; unconverted hints back off.

## Development and links

```bash
npm test                       # unit + contract tests
node scripts/check-package.mjs # package/docs/contract gates
npm run smoke                  # real MCP smoke (needs Java 21+)
```

Changes and verification: [CHANGELOG.md](CHANGELOG.md). Adoption analysis: [docs/ai-adoption-analysis.md](docs/ai-adoption-analysis.md). License: [LICENSE](LICENSE).
