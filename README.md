[![opentide explorer: See what you detect, and what you miss.](https://raw.githubusercontent.com/opentidehq/.github/main/assets/readme/explorer.svg)](https://opentidehq.github.io/library/)

# opentide explorer

An app for a detection library built with [opentide](https://opentide.org): its threats, objectives, signals and rules, how they chain, and what is detected. It is a static site, so it deploys to any host.

[Try it on the public library](https://opentidehq.github.io/library/) · [Changelog](https://github.com/opentidehq/explorer/blob/main/CHANGELOG.md) · [Contributing](https://github.com/opentidehq/explorer/blob/main/CONTRIBUTING.md)

[![npm](https://img.shields.io/npm/v/%40opentide%2Fexplorer?label=npm&style=flat-square&color=001489&labelColor=0a0a0b)](https://www.npmjs.com/package/@opentide/explorer)

[![The graph: every threat of the public library, grouped by tactic, in red where nothing detects it and in yellow where a rule does](https://raw.githubusercontent.com/opentidehq/explorer/main/docs/images/graph.png)](https://opentidehq.github.io/library/graph/)

|                                                                                                                                                       |                                                                                                                                                                |
| ----------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ![The ATT&CK matrix, each technique coloured by what detects it](https://raw.githubusercontent.com/opentidehq/explorer/main/docs/images/attack.png)   | ![Coverage by kill chain step, from known threats to rules in production](https://raw.githubusercontent.com/opentidehq/explorer/main/docs/images/coverage.png) |
| **ATT&CK:** each technique, coloured by what detects it                                                                                               | **Coverage:** from known threats to rules in production                                                                                                        |
| ![A threat open beside the list, with the rules that look for it](https://raw.githubusercontent.com/opentidehq/explorer/main/docs/images/library.png) | ![Attack paths through a threat, and where each one is first caught](https://raw.githubusercontent.com/opentidehq/explorer/main/docs/images/paths.png)         |
| **Library:** an object beside the list, with what detects it                                                                                          | **Paths:** where an attack is first caught                                                                                                                     |

## Run it on your library

In your detection repository, export the objects with the `opentide` CLI, then build and serve the explorer. It ships on npm, so there is nothing to clone:

```bash
opentide generate explorer                                        # → .opentide/exports/
npx @opentide/explorer serve --exports-dir .opentide/exports      # http://127.0.0.1:4173/
npx @opentide/explorer build --exports-dir .opentide/exports      # static site → out/explorer/
npx @opentide/explorer serve --dir out/explorer                   # serve an existing build
```

| Command | Options                                                                                                                                             |
| ------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `build` | `--exports-dir` (required), `--output` (default `out/explorer`), `--base-path` (e.g. `/library` for GitHub Pages)                                   |
| `serve` | the `build` options, or `--dir` to serve a build under the base path it was made for; `--port` (default `4173`, `0` picks one), `--host` (loopback) |

Options take `--name value` or `--name=value`. An unknown option or a missing value stops the command with exit code 2, a failed build exits 1, and Ctrl+C during a build stops it and cleans up.

- **The site is self-contained.** The package carries the vocabularies (ATT&CK, actors, surfaces) and the language server, so a build needs no network and no specifications checkout.
- **`--output` is replaced, not merged.** `build` refuses a folder that holds anything but an earlier build, a git repository, and any folder the exports or the package are in.
- **`serve` is for local previews**, not a production host: deploy `out/explorer/` to any static host. On a loopback address it answers only requests made to a local name, so a web page cannot read your corpus through it.
- **Pin a version** (`npx @opentide/explorer@1.0`) where a pipeline should not move.

On GitHub Pages:

```yaml
- run: opentide generate explorer
- run: npx --yes @opentide/explorer@1.0 build --exports-dir .opentide/exports --base-path "/${{ github.event.repository.name }}"
- uses: actions/upload-pages-artifact@v5
  with:
    path: out/explorer
```

A build runs in a copy of the app, in `.opentide-explorer/` beside the outermost `node_modules` (your project, or the npx cache; Next.js does not compile sources inside `node_modules`) or at the root of a git checkout. The copy is removed when the build ends, two builds can run at once, and a checkout's own `public/data`, `.next` and `out` are left alone.

## What it shows

- **Library**: every object as a list or a map, grouped, sorted and filtered, with the open object
  beside it: its text, facts, ATT&CK techniques, links, queries and file.
- **Graph**, in three modes.
  - **Overview**: the whole library in clusters by tactic, surface, kill chain step, criticality or
    links. An object with several values stands once, under the one it has most; pointing at a
    cluster's name lights all that share it.
  - **Neighbours**: what comes before and after an object, what it is a form of and what detects
    it. Walk from one to the next, or unfold them in place.
  - **Paths**: the attack paths through a threat, or from one to another, where each is first
    caught, and where a rule would catch most of the rest.
- **ATT&CK**: the Enterprise, ICS and Mobile matrices, coloured by detection, with actors laid over
  them, a filter by platform and an export for ATT&CK Navigator. A technique counts on its own, not
  with its sub-techniques.
- **Coverage**: how far detection gets, from known threats to rules in production, by kill chain,
  tactic, actor, surface, platform or criticality, or two of them against each other; which gaps to
  close first, and why; and loose ends such as objectives without a rule. Tables export as CSV.
- **Visibility**: which platforms and log sources detections rely on, and what is lost with one. A
  library that exports its telemetry (`opentide generate explorer --include-visibility`) also gets
  its log sources, their columns and the gaps it already has the logs for, under the export's TLP
  marking. The export is opt-in because it says what an organisation cannot see.
- **Checks**: every object checked by the opentide language server, with the findings by code or by
  object. A finding opens its line.
- **Code** is coloured by the same language server, with hover cards for tables, columns, operators,
  functions and fields, and its findings underlined. From the keyboard: Tab into a box, then the
  arrow keys, Home and End move between tokens, Enter toggles a card and Escape closes it.
- **Search** takes words and `field:value` clauses (`type:rule technique:T1059 platform:sentinel`),
  and `field!=value` to exclude. Values of one field are alternatives and different fields must all
  match; `AND` and `OR`, in capitals, join clauses, and quotes keep a phrase whole. Filters write
  the same clauses. An actor answers to its aliases (`actor:APT28`).
- **Keyboard**: Ctrl K or ⌘K goes to anything, `1` to `6` to the views, `J` and `K` to the next and
  previous object, `/` to the search. `?` lists all shortcuts.
- **Links**: the address holds the whole window, so any view can be shared. Every object has its own
  page (`/threats/[uuid]/`, `/objectives/…`, `/signals/…`, `/rules/…`) with a title and
  description for previews. Addresses of earlier versions (`?o=`, `?v=`) still open.

## The opentide project

| Repository                                                         | What it is                                                                 |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------- |
| [opentide](https://github.com/opentidehq/opentide)                 | The CLI, the MCP server, the language server and the SDKs                  |
| [specifications](https://github.com/opentidehq/specifications)     | What a threat, an objective, a rule and each platform's block mean         |
| [library](https://github.com/opentidehq/library)                   | Threats, objectives and rules anyone can reuse                             |
| [vscode-extension](https://github.com/opentidehq/vscode-extension) | The workbench for VS Code, Cursor and other editors                        |
| [skills](https://github.com/opentidehq/skills)                     | What a coding agent should know before it writes a detection               |
| [website](https://github.com/opentidehq/website)                   | [opentide.org](https://opentide.org): the docs, the blog and the changelog |

## Licence

[EUPL-1.2](https://github.com/opentidehq/explorer/blob/main/LICENSE). Versions up to 1.0.0 are under Apache-2.0. Third-party data and fonts keep their own licences: [`vocab/NOTICE`](https://github.com/opentidehq/explorer/blob/main/vocab/NOTICE) and [`lib/fonts`](https://github.com/opentidehq/explorer/tree/main/lib/fonts).
