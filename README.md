# dsh-jcodeindex

[![GitHub release](https://img.shields.io/github/v/release/Lincoln-cn/dsh-jcodeindex)](https://github.com/Lincoln-cn/dsh-jcodeindex/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

[English](README.md) · [简体中文](README.zh.md)

**Java/Spring code intelligence inside DeepSeek Harness (DSH).** Ask about symbols, callers, routes, beans, configuration or tests. `dsh-jcodeindex` gives the assistant evidence from a local index of your codebase and a visual **Code Index** panel to manage it.

![Code Index overview in DSH](docs/screenshots/overview.png)

*Real DSH window during a background rebuild. Session and workspace identifiers are mosaicked in documentation screenshots.*

## What you get

- **Navigate code, not just text.** Find definitions and references, trace callers and callees, inspect implementations and overrides, map API routes, follow bean dependencies and locate related tests.
- **Understand Spring configuration.** Trace a configuration key from YAML, properties or environment files to its bindings and readers, or audit the configuration tree for keys that are unused or never read.
- **Audit with evidence.** Dead-code results are *candidates*, not verdicts. Ask for unused public APIs, test-only callers, suspicious read/write asymmetry or framework/reflection usage, with source locations and confidence signals.
- **See what the index is doing.** The standalone **Code Index** sidebar panel shows per-project freshness, size, symbol/file counts, real indexing phases, live logs and WAL storage details. Rebuild in the background and leave the page without losing the job.
- **Built for real projects.** Keep one index per project, switch between single- and multi-project routing, and query Maven, Gradle and Ant/Ivy dependencies. The bundled core is **JCodeIndex 2.9.0**; this plugin release is **0.8.0**.
- **Local by default.** Parsing, indexing and queries run on your machine. No model is called and no account is needed; only the results you ask for are returned to the assistant.

## Requirements

| | |
| --- | --- |
| **DSH** | Desktop `0.3.0-rc.4` or newer |
| **Java** | Java 21+ (used by the bundled JCodeIndex 2.9.0 core). If your default JDK is older, set `javaPath` in the plugin settings. |
| **OS** | Verified on Windows; other DSH desktops have not been verified end-to-end. |

A native GraalVM executable is optional. A compatible executable can be supplied through `nativePath` in the advanced settings; Java 21+ is fully supported and recommended out of the box.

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

The `jcodeindex` skill teaches the assistant when and how to use these tools. Tools load on demand by default to keep context small: 32 tools in single-project mode and 34 with multi-project routing. Developers can preload raw tools with `mcp__jcodeindex__load_tools`; raw tool names have no `mcp__` prefix.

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
| `toolLoading` | `on-demand` (default, recommended) or `eager`. |
| `jarPath` | Optional override for the bundled JCodeIndex core. Usually leave empty. |

Advanced settings expose startup and tool-call timeouts, runtime paths and extra environment variables. Selecting workspaces in the card keeps `projects` in sync with DSH. Removing a workspace from the plugin only stops tracking it; source files and its `.jindexer/` index are left untouched.

## Accuracy and privacy

- **Indexes stay local.** Each project writes only to its own `.jindexer/` directory. No source code is uploaded by the indexing backend.
- **Ready means usable.** The panel counts a project as ready only when the index is fresh and required AST usage evidence is complete. Stale indexes, incomplete evidence and configuration errors are shown explicitly; rebuild after major refactors or branch switches when needed.
- **No invented progress.** Background jobs report the core's real phase, processed/total counts, elapsed time and logs. A task can continue after you leave the panel, and an already running job for the same project is reused.
- **WAL space is measurable.** The panel shows database, WAL and shared-memory storage. **Merge WAL** checkpoints and truncates releasable WAL frames and returns an actual reclamation receipt; it does not delete files or promise to shrink the main database.
- **Results are clues, not truth.** `detect_dead_code` output requires human verification for reflection, generated code, configuration wiring and framework callbacks. The included audit playbook covers these checks and the limits of each tool.

## Troubleshooting

- **No projects yet:** add a workspace from the panel or context menu. The skill is still available; the MCP server stays stopped until a project is configured.
- **Project is stale:** click **Rebuild index** in its card. For large refactors or suspicious freshness, prefer a full rebuild over incremental indexing.
- **Java runtime not found:** install Java 21+ or set `javaPath` in the plugin settings, then refresh the panel.
- **UI looks outdated after an upgrade:** press DSH's top-right refresh button once.

## Development and links

```bash
npm test                       # unit and contract tests
node scripts/check-package.mjs # package, assets, docs and self-check gates
npm run smoke                  # real MCP smoke test; needs Java 21+ and the bundled jar
```

See [CHANGELOG.md](CHANGELOG.md) for behavior changes and verification records, [skills/jcodeindex/SKILL.md](skills/jcodeindex/SKILL.md) for the full assistant playbook, and [LICENSE](LICENSE) for licensing.
