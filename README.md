# opentide Explorer

Deployable static application for interactively exploring opentide objects — threats, objectives, signals, rules, and threat chains — in the opentide.org design language: white and Pantone Reflex Blue in light mode, black and EU Yellow in dark, Inter and JetBrains Mono.

## Run it on a corpus

The explorer ships on npm as [`@opentide/explorer`](https://www.npmjs.com/package/@opentide/explorer). In a corpus repository, export the objects with the `opentide` CLI, then build and serve the explorer, with no checkout of this repository:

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

## Releases

Versions follow [Semantic Versioning](https://semver.org/) and are listed in [CHANGELOG.md](CHANGELOG.md). To cut one:

1. In a pull request, set the version (`npm version 0.6.0 --no-git-tag-version`) and write its CHANGELOG.md section (the first paragraph is the summary; how to write the rest: [`.agents/skills/release-notes/SKILL.md`](.agents/skills/release-notes/SKILL.md)); `node scripts/release.mjs check v0.6.0` confirms they agree.
2. Merge it, then run the **Release** workflow on `main` (Actions → Release → Run workflow). Pushing a `v0.6.0` tag does the same.

[`publish.yml`](.github/workflows/publish.yml) checks the release, packs the package and proves it installs and builds a site with technique names (`node scripts/check-package.mjs`, which CI also runs on every pull request), opens the GitHub Release from the changelog (creating the tag), then publishes that same tarball to npm with provenance. `npm pack` writes the vocabulary from a specifications checkout and vendors the language server, and fails without either. A run that made the release but could not publish can be run again.

npm publishing uses [trusted publishing](https://docs.npmjs.com/trusted-publishers/): on npmjs.com, the package's Settings → Trusted publishing names GitHub Actions, `opentidehq/explorer`, `publish.yml`, with `npm publish` allowed. A new trusted publisher must publish within two days or it expires, so add it (or re-add it) just before running a release. The `NPM_TOKEN` secret is only a fallback.

## Ecosystem

```text
specifications  →  schemas and object specs (source of truth)
opentide        →  validate, generate, deploy (engine)
library         →  published objects (content)
explorer        →  interactive UI (this repository)
website         →  static docs and marketing
```

## Monorepo layout

Clone opentide repos as siblings:

```text
opentide/
├── opentide/
├── library/
├── specifications/
├── website/
└── explorer/    ← you are here
```

`pnpm dev` and `pnpm build` read the siblings `../library` and `../specifications`; `OPENTIDE_REPO_ROOT` and `SPECIFICATIONS_REPO_ROOT` name others.

## Development

**Requirements:** Node ≥ 22.12, pnpm 9+

```bash
pnpm install
pnpm dev          # Turbopack dev server at http://localhost:3000
pnpm check        # typecheck, oxlint, oxfmt, vitest, codegen drift
pnpm test:watch   # vitest in watch mode (unit and component projects)
pnpm test:unit    # pure lib/scripts/bin tests in Node, shared workers
pnpm test:components  # React components in happy-dom with Testing Library
pnpm validate     # check + production build (run before committing)
pnpm run doctor   # optional React health scan (advisory; may exit non-zero)
pnpm build        # generates data from ../library, type-checks, static export
```

### Toolchain

The checks run on Rust-native tools from the [oxc](https://oxc.rs) project:

| Command          | Tool                                               | Config                                   |
| ---------------- | -------------------------------------------------- | ---------------------------------------- |
| `pnpm typecheck` | [tsrs](https://github.com/oxc-project/tsrs)        | `tsconfig.json`, `tsconfig.scripts.json` |
| `pnpm lint`      | [oxlint](https://oxc.rs/docs/guide/usage/linter)   | `.oxlintrc.json`                         |
| `pnpm fmt`       | [oxfmt](https://oxc.rs/docs/guide/usage/formatter) | `.oxfmtrc.json`                          |

tsrs is a Rust port of the TypeScript 7 checker. It checks the app with `tsconfig.json`
and the Node scripts in `bin/` and `scripts/` (JSDoc, `checkJs`) with `tsconfig.scripts.json`.
`next build` skips its own type check (`typescript.ignoreBuildErrors`) because `pnpm build`
runs tsrs first; the `typescript` package stays installed because Next.js requires it.
`pnpm lint` fails on any warning and on unused `oxlint-disable` comments.

Tests run on Vitest with two projects. `unit` runs `lib/`, `scripts/` and `bin/` tests in Node
with shared workers (they are pure, and pass in shuffled order), which halves the run.
`components` runs `components/**/*.test.tsx` in happy-dom with React Testing Library, the setup
the Next.js guide describes (`node_modules/next/dist/docs/01-app/02-guides/testing/vitest.md`),
with happy-dom in place of jsdom for speed. Async Server Components are not unit-testable there.

### Agent skills (Vercel)

Official Vercel Next.js agent skills are installed under [`.agents/skills/`](.agents/skills/) (tracked via [`skills-lock.json`](skills-lock.json)):

| Skill                            | Source                                                                  | Use when                                              |
| -------------------------------- | ----------------------------------------------------------------------- | ----------------------------------------------------- |
| `vercel-react-best-practices`    | [vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills) | React/Next.js performance, data fetching, bundle size |
| `vercel-composition-patterns`    | vercel-labs/agent-skills                                                | Component architecture, compound components           |
| `vercel-react-view-transitions`  | vercel-labs/agent-skills                                                | View Transition API with Next.js                      |
| `next-dev-loop`                  | [vercel/next.js](https://github.com/vercel/next.js)                     | Verify runtime behavior during `next dev`             |
| `next-cache-components-adoption` | vercel/next.js                                                          | Enabling Cache Components                             |

Refresh skills: `npx skills update -p -y`

### MCP for agents (Next.js DevTools)

Next.js 16 exposes a built-in MCP endpoint at `/_next/mcp` when `pnpm dev` is running. The [`next-devtools-mcp`](https://www.npmjs.com/package/next-devtools-mcp) bridge is configured in [`.mcp.json`](.mcp.json) and [`.cursor/mcp.json`](.cursor/mcp.json):

```json
{
  "mcpServers": {
    "next-devtools": {
      "command": "npx",
      "args": ["-y", "next-devtools-mcp@latest"]
    }
  }
}
```

**Agent workflow:** start `pnpm dev`, then use MCP tools (`nextjs_index`, `nextjs_call`) to read build/runtime errors, routes, and logs before the user sees them. For UI verification, combine with the `next-dev-loop` skill and [agent-browser](https://github.com/vercel-labs/agent-browser).

Version-accurate Next.js docs ship in `node_modules/next/dist/docs/` (Next.js 16+).

Data is loaded from `public/data/*.json`. During local dev, `scripts/generate-mock-bundle.mjs` reads the sibling `library/objects/` corpus when present.

### Design

The UI follows [opentide.org](https://opentide.org): tokens in `app/globals.css` mirror the site's
`--landing-*` set, the header is the site's floating glass pill with the official logotype
(`components/brand/opentide-mark.tsx`, inlined so it follows the theme), content sits in 1px-bordered
panels on the band colour, and real artefacts (YAML, queries) render in deep-tide navy code panels.
Object types read as depth: threats are the slate landscape, objectives blue, signals foam, and
rules the amber light of a detection firing. Fonts are vendored in `lib/fonts/` (Inter, JetBrains Mono), so a build needs no network.

### Build CLI

The published command, from a checkout (run `pnpm codegen:specs` once first, for the vocabulary):

```bash
node bin/opentide-explorer.mjs build --exports-dir ../library/.opentide/exports
```

## Features

- **Graph** — the corpus on a WebGL canvas (sigma.js): detection edges down the ontology, threat
  chaining between threats. Hover or pick an object and its chain lights up with moving dashes and
  the field each link travels on (`threats`, `signals[]`, `detection_model`). ForceAtlas2 runs in a
  web worker, so the layout never blocks the page; kill-chain bands and vocabulary values are layers.
- **Catalogue** — threats, the objectives that cover them (with their signals) and the rules that
  implement them, in three columns. Threats with an objective come first; the rest are the gaps.
  Selecting an object pulls its chain to the top and draws connectors across the columns.
- **ATT&CK** — Enterprise, ICS and Mobile matrices as a heatmap: techniques filled by how many
  objectives, signals and rules detect them, threat-only techniques marked as gaps. A technique
  counts on its own, not with its sub-techniques, and a share is always of one matrix, here as in
  the overview.
- **Visibility** — the telemetry a corpus declares and how its detections use it, when the corpus
  exported it (`opentide generate explorer --include-visibility`): tiles for log sources, those
  without columns, those no detection uses and datasets rules read that no log source declares;
  log sources as cards with search and a filter by system; and a page per log source with its
  columns and the rules (by query or through a signal) and objectives that use it. The view carries
  the export's TLP marking. A rule's, signal's or objective's inspector links to the log sources it
  uses. Without the export there is no Visibility view: the export is opt-in because a telemetry
  inventory says what an organisation cannot see.
- **Search** — free text plus `field:value` clauses (`type:rule technique:T1059 platform:sentinel`)
  and `field!=value` exclusions (`type!=rule`), with suggestions from the corpus and its
  vocabularies. Side by side, values of one field are alternatives and different fields must all
  match; `AND` requires both sides (`technique:T1059 AND technique:T1003`) and `OR` either
  (`type:threat OR platform:splunk`), with `AND` binding tighter; only capitals join, and a
  lowercase `and`/`or` is skipped. Quotes keep a phrase whole
  (`"command and control"`), and case and accents do not matter. A value the corpus has means that
  value (`platform:sentinel` is not `sentinel_one`); any other matches the values that contain it,
  and an actor answers to its names and aliases (`actor:APT28`). Reach and deployment are clauses too (`reach:chains`,
  `deploy:staging`), set by the rail's reach control; `deploy:` follows where a rule runs, while
  `status:` matches the status an object shows; any other word is text, as is a clause whose
  value means nothing for its field (`type:rules`). ⌘K jumps to any object.
- **Inspector** — each object's description, facts, ATT&CK techniques, vocabulary values with their
  definitions, rule queries per integration, its links read from the fields that hold them, and its
  YAML with a link to the file at the bundle's commit. With nothing selected it shows the library's
  coverage, integrations and most-chained threats.
- **Language server** — the opentide language server (`opentide-lsp`), compiled to WebAssembly,
  runs in a web worker once an object with code is opened. It colours queries and YAML, shows a
  hover card for tables, columns, operators, functions and fields, and underlines its findings. The
  inspector's **checks** tab lists them by severity; a click opens the line in the File tab.
  Findings about the reader's own workspace (`platform_not_enabled`) are left out. A signal an
  objective embeds is checked with its objective's file. A signal's example queries, in a language
  the server knows, are coloured and hoverable on their own, without findings. Every card is
  reachable from the keyboard: Tab into a panel, then the arrow keys, Home and End move between
  tokens, Enter toggles a card and Escape closes it.
- **Permalinks** — `/threats/[uuid]/`, `/objectives/[uuid]/`, `/signals/[uuid]/`, `/rules/[uuid]/`
  open the explorer on that object, with per-object titles and descriptions for link previews. The
  address bar tracks the selection (`?o=`), view (`?v=`) and search (`?q=`); Back returns to the
  previous object.

## Data

The client fetches two files from `data/`, both preloaded with the HTML, and a third when the corpus exported it:

| File                       | Contents                                                                                                                                                                                             |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `explorer.bundle.json`     | Every object once (`flatIndex`), summaries, chaining, deployments, and the corpus repository and commit                                                                                              |
| `explorer.vocab.json`      | The vocabulary terms the client reads: every ATT&CK technique, the small vocabularies whole, and of the large catalogues (actors, groups, malware) only the terms the corpus names, each stored once |
| `explorer.visibility.json` | From `opentide generate explorer --include-visibility`: the log sources, their columns and what uses each. Pages say whether the site has it (`data-visibility` on `<html>`), so none asks in vain   |

`opentide-explorer build` writes them from the exports, and nothing else: `opentide generate
explorer` writes the 0.1 bundle layout (each object twice, signals under `owner`), which the build
turns into the 0.2 one (`scripts/lib/slim-bundle.mjs`). The client reads both. A corpus that stops
exporting visibility stops publishing it. `pnpm dev` and `pnpm build` write them to `public/data/`
from the library's YAML (`scripts/generate-mock-bundle.mjs`).

The vocabulary comes from `vocab/vocab.json.br` (gitignored, about 320 KB): every term of the
specifications' vocabularies, once. `pnpm codegen:specs` and `npm pack` write it from a
specifications checkout, and refuse a partial one. Exports that hold an `explorer.vocab.json` or a
`vocab.index.json` of their own use that instead. A build with no vocabulary at all fails.

## Language server

`scripts/fetch-lsp.mjs` vendors the opentide release's `opentide-wasm-web-v<version>.zip` into
`public/lsp/` (gitignored): the wasm-bindgen glue, the module and its licences, checked against
the sha256 pinned in the script (`LSP_PIN`, from the release's `SHA256SUMS`). `pnpm build`,
`npm pack` and `opentide-explorer build` in a checkout run it; the npm package ships `public/lsp/`, so
`npx @opentide/explorer build` works offline. `public/lsp-worker.js` loads it in a module worker
when an object with code is opened; the regex highlighter paints first and the server's answer
replaces it. The rail's checks section runs every object through it in small batches (closing each
document once its findings are in) and keeps the result in `localStorage` for the bundle's
`generatedAt`; findings are shown by field, since the server reads the explorer's own YAML, not the
corpus file.

| Variable                | Effect                                                                         |
| ----------------------- | ------------------------------------------------------------------------------ |
| `OPENTIDE_LSP_WASM_DIR` | Copy a local `opentide-wasm` web build from this folder instead of downloading |
| `OPENTIDE_LSP_REQUIRED` | `1`: fail when it cannot be vendored (CI and publishing set it)                |

Without it the explorer builds and works as before, with no hover, server colours or checks. To
move to a newer engine, set `LSP_PIN` to the release's version and its sha256.

## Related projects

| Project                                                        | Description                                    |
| -------------------------------------------------------------- | ---------------------------------------------- |
| [opentide](https://github.com/opentidehq/opentide)             | The opentide engine: CLI, SDK and MCP server   |
| [library](https://github.com/opentidehq/library)               | Public registry of published detection objects |
| [specifications](https://github.com/opentidehq/specifications) | Normative schemas and metadata specs           |
| [website](https://github.com/opentidehq/website)               | opentide documentation and public surfaces     |
