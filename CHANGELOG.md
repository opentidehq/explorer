# Changelog

Notable changes to the opentide explorer, newest first. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Each version's first paragraph is its summary: the GitHub Release and [opentide.org/releases](https://opentide.org/releases/explorer/) show it above the change lists. How to write a version: [`.agents/skills/release-notes/SKILL.md`](.agents/skills/release-notes/SKILL.md). Versions before 0.5.0 were tagged after the fact, on the commit each one shipped as; they were not published to npm.

## [Unreleased]

### Changed

- **Code is checked by the opentide 1.5.0 language server.** Sigma and SentinelOne S1QL examples get colours and hovers, and HarfangLab Sigma and SentinelOne rules get opentide 1.5.0's checks.
- **The explorer is licensed under the EUPL-1.2**, like the rest of opentide. Versions up to 1.0.0 stay under Apache-2.0.

## [1.0.0] - 2026-12-23

A new explorer: attack paths, ATT&CK, coverage and visibility in one app, with code checked by the opentide language server.

### Upgrade

- Use Node 22.12 or newer.
- If a script calls `bin/build.mjs`, run `npx @opentide/explorer build` instead.
- If a script passes `--schemas-dir`, drop it: the package carries the vocabularies.
- If `--output` names a folder with other files in it, choose a folder of its own.
- In a checkout of this repository, run `pnpm codegen:specs` once before a build.

### Breaking

- **`--schemas-dir` is gone.** The package carries ATT&CK, the actors and the surfaces, so a build needs no specifications checkout ([#119](https://github.com/opentidehq/explorer/pull/119)).
- **`bin/build.mjs` is no longer a command.** `opentide-explorer build` is the only way to build ([#119](https://github.com/opentidehq/explorer/pull/119)).
- **An unknown option or a missing value stops the command**, with exit code 2 ([#119](https://github.com/opentidehq/explorer/pull/119)).
- **`--output` refuses a folder that holds anything but an earlier build** ([#119](https://github.com/opentidehq/explorer/pull/119)).
- **`serve` keeps the base path of a build.** A site built for `/library` is served under `/library/` ([#119](https://github.com/opentidehq/explorer/pull/119)).
- **Node 22.12 is the oldest supported version** ([#119](https://github.com/opentidehq/explorer/pull/119)).
- **There is no dark mode.** The explorer has one theme, the one of opentide.org.

### Added

#### Graph

- **The whole library in clusters.** Group it by tactic, surface, kill chain, criticality or links, and zoom into any cluster by its name.
- **Walk from object to object.** Neighbours shows what comes before and after a threat, and what detects it, down to the rule.
- **Attack paths.** See every path through a threat, or between two, where it is first caught, and where one rule would catch most of the rest.

#### Coverage and ATT&CK

- **A Coverage view.** It counts threats from known to detected in production, by kill chain, tactic, actor, surface, platform or criticality, or by two at once. Tables export as CSV.
- **What to detect next.** Coverage ranks the gaps and shows the reasons, each of which can be turned off.
- **ATT&CK by actor and platform.** Lay actors over the matrix, count one platform's rules only, and export a layer for ATT&CK Navigator.
- **Visibility for every library.** See what depends on each platform and log source. With the visibility export, also see which gaps you have the logs for.

#### Code and checks

- **Queries and YAML are coloured by the opentide language server.** Point at a table, column, operator, function or field to read what it is ([#93](https://github.com/opentidehq/explorer/issues/93)).
- **A Checks view.** It checks every object, lists the findings by code or object, and opens each at its line ([#94](https://github.com/opentidehq/explorer/issues/94)).
- **Example queries are coloured too**, in every language the server knows ([#95](https://github.com/opentidehq/explorer/issues/95)).
- **Builds work offline.** The npm package carries the language server and the vocabularies.

#### Getting around

- **Filters by stage, tactic, surface, criticality and detection**, as menus or as search clauses such as `detection:none`.
- **Go to anything with Ctrl K or ⌘K.** `1` to `6` switch views, `J` and `K` step through objects, and `?` lists all shortcuts.
- **Any window is a link.** The address holds the view, its filters and the open object.

### Changed

- **A new design, in the look of opentide.org.** The list, graph or matrix stays in sight beside the object you read. On a phone each fills the screen.
- **Addresses are shorter.** Links to earlier versions still open.
- **Pages load less.** Each object is stored once in the data, and only the vocabulary terms a library uses are sent ([#119](https://github.com/opentidehq/explorer/pull/119)).

### Fixed

- **Exports of the `opentide` command build as they are**, with technique, actor and surface names ([#119](https://github.com/opentidehq/explorer/pull/119)).

## [0.6.0] - 2026-11-06

Visibility view: see the telemetry a library declares and the detections that use it.

### Added

- **A Visibility view for the log sources a library declares.** Tiles count log sources, those without columns, those no detection uses and datasets rules read that none declares; cards filter by search and system; each log source's page lists its columns and the rules and objectives that use it, under the export's TLP ([#85](https://github.com/opentidehq/explorer/issues/85)).
- **The inspector links a detection to its log sources.** A rule, signal or objective lists the log sources it uses and how, each opening its page; key `4` and the command palette open the view.
- **`opentide-explorer build` publishes the visibility export only while it exists.** It copies `explorer.visibility.json` when the exports have it and removes an earlier copy when they do not; without it there is no Visibility view, and an address that names it opens the graph.

## [0.5.1] - 2026-10-27

Fixes `npx @opentide/explorer serve`, which failed with "could not determine executable to run".

### Upgrade

- If a script runs `opentide-explorer-build build`, run `opentide-explorer build` instead.

### Breaking

- **The `opentide-explorer-build` alias is removed.** The package has one command, `opentide-explorer`, which is what `npx @opentide/explorer` runs.

### Fixed

- **`npx @opentide/explorer` runs the explorer** instead of failing with "could not determine executable to run".

## [0.5.0] - 2026-10-26

Run it with npx: `npx @opentide/explorer serve` builds a corpus's explorer and serves it locally.

### Added

- **`opentide-explorer serve` builds and serves a corpus's explorer.** It serves the build from a dependency-free local server; `--dir` serves an existing build, and `--port` and `--host` choose where it listens.
- **`opentide-explorer build` runs from the npm package**, as well as from a git checkout. `opentide-explorer-build build` stays as the older name.

### Changed

- **The graph view runs on sigma 4** ([#75](https://github.com/opentidehq/explorer/pull/75)).
- **Search keeps an object's status apart from its deployment**, and search and the ATT&CK matrix resolve techniques the same way ([#76](https://github.com/opentidehq/explorer/pull/76)).

### Fixed

- **Search: `AND`, `OR` and quoted phrases do what they say** ([#74](https://github.com/opentidehq/explorer/pull/74)).
- **Every signal has a permalink**, and the bundle follows the rule and signal specifications ([#74](https://github.com/opentidehq/explorer/pull/74)).
- **Hiding a large vocabulary layer rebuilds the graph once** ([#75](https://github.com/opentidehq/explorer/pull/75)).
- **Only absolute `http(s)` URLs stay clickable** in the catalogue and in prose ([#66](https://github.com/opentidehq/explorer/pull/66)).

## [0.4.0] - 2026-10-14

A redesign in the opentide.org look.

### Changed

- **The explorer uses the opentide.org design language**: white and Pantone Reflex Blue in light mode, black and EU Yellow in dark, Inter and JetBrains Mono ([#59](https://github.com/opentidehq/explorer/pull/59)).
- **The explorer builds with Next.js 16.3.8** ([#54](https://github.com/opentidehq/explorer/pull/54)).

### Security

- **js-yaml is raised past GHSA-r3ph-w7gj-g6xm** ([#62](https://github.com/opentidehq/explorer/pull/62)).

## [0.3.0] - 2026-09-17

Smaller pages: the catalogue loads once, so a full corpus fits on GitHub Pages.

### Changed

- **The catalogue loads once, on the client**, instead of inlining into each static page.

### Fixed

- **Threat actors are collected from objects**, and objectives read `objective.attack`.
- **One pill per threat actor**, instead of `[object Object]`.
- **Schema code generation fails when the specifications are present but unreadable.**

### Security

- **Next.js 16.3.3, with the vitest and PostCSS advisories patched** ([#46](https://github.com/opentidehq/explorer/pull/46)).

## [0.2.0] - 2026-07-01

Three views of a corpus: graph, catalogue list and ATT&CK matrix, with one search across them.

### Added

- **Graph, list and ATT&CK matrix views.**
- **Token search** with filters synced to the URL, vocabulary-aware graph layers, and a field registry generated from the schemas.
- **An overhauled object detail panel.**

### Fixed

- **Command palette selection, kill-chain camera stability and the search bar's state.**

## [0.1.0] - 2026-06-27

First release: a searchable graph of a corpus's threats, objectives, signals and rules, exported as a static site.

### Added

- **A full-width graph of the corpus**, with Orama filters and a slide-in detail panel.
- **A static export for GitHub Pages**, which the `opentide` CI can build.
- **Dark and light themes**, remembered between visits.

[1.0.0]: https://github.com/opentidehq/explorer/compare/v0.6.0...v1.0.0
[0.6.0]: https://github.com/opentidehq/explorer/compare/v0.5.1...v0.6.0
[0.5.1]: https://github.com/opentidehq/explorer/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/opentidehq/explorer/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/opentidehq/explorer/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/opentidehq/explorer/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/opentidehq/explorer/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/opentidehq/explorer/releases/tag/v0.1.0
