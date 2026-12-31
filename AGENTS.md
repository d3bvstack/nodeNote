# AGENTS.md

Guidance for agents and contributors in this repository. This file is the
initial version. Update it as the project grows. The agent framework rules
live in [`.opencode/AGENTS.md`](.opencode/AGENTS.md). This file does not
restate them.

## What this project is

The project is a minimalist PWA for narrative worldbuilding. One author
uses it locally. It presents one story world as a graph of Nodes and Edges
on an infinite Canvas, with an Outline view. Each Node can hold Markdown
prose. Version 1 has no backend, no accounts, and no sync.

Status. The design is confirmed and frozen. A minimal PWA shell is
scaffolded on branch `pwa-shell-scaffold` (Vite + vanilla TypeScript,
`ctr:graph@v2` types, IndexedDB store wrapper, bootstrap UI). The data
layer, domain operations, and Canvas/Outline UI are not built yet. The
development status section in `README.md` lists the next steps.

## Sources of truth

Use these sources in this order.

1. `.agent/spec.md` defines `spec:node-graph@v2`. It holds the goals,
   invariants, non-goals, and acceptance criteria. Bump the version number
   on every change. Never edit a versioned section in place.
2. `.agent/contracts/graph.md` defines `ctr:graph@v2`. It holds the
   TypeScript data model, the JSON export format, and the `ProjectStore`
   interface. Treat the contract as read-only. Changing it is a contract
   change.
3. `.agent/design-tree.json` holds the confirmed design tree `node-graph`.
   Each settled decision has a rationale. Nodes use the reference form
   `design:node-graph/<node-id>`. Do not reopen a settled decision without
   a reason. Never edit this file by hand. Use
   `python3 .opencode/scripts/design-tree.py` for every change.
4. `.agent/glossary.md` defines the canonical terms. Write Node for the
   graph units. Do not write entity for them. The other terms are Project,
   Edge, Graph, Status, and Group frame.
5. `DESIGN.md` is a visual recommendation. It covers tokens, themes,
   layout, and component anatomy. It already matches the spec. If
   `DESIGN.md` conflicts with sources 1 to 3, the spec wins. Fix
   `DESIGN.md` in that case.

`README.md` summarizes the project for people. Keep it consistent with the
spec.

## Settled decisions

The table lists the settled decisions. Do not change them in passing.

| Decision | Choice | Ref |
| --- | --- | --- |
| Platform | Client-side PWA. Works offline. No native app in version 1. | `design:node-graph/dec-004` |
| Stack | Vanilla TypeScript. No framework. Few runtime dependencies. DOM draws Node cards and the inspector. SVG draws Edges and the background. | `dec-013` |
| Scale | One author. About 1,000 Nodes stay interactive at 60 frames per second. The design leaves a path to 10,000 Nodes. | `dec-008` |
| Project unit | One Project is one story world and one Graph. The app holds many Projects. Version 1 has no links between Projects. | `dec-007` |
| Views | Canvas and Outline. The Timeline view waits for a later version. | `dec-020` |
| Node types | Hybrid model. A Node has an optional starter preset and free properties and tags. A preset change keeps all properties. | `dec-005` |
| Edges | Hybrid model. Seeded types are `causes`, `located-in`, `allied-with`, `precedes`, `opposes`, and `mentions`. Users can add custom types. Multiple Edges between the same pair are allowed. | `dec-006` |
| Prose | Each Node can hold optional Markdown. A `[[Title]]` link to an existing Node creates or updates a `mentions` Edge. A new Node needs explicit confirmation. Deleting link text never deletes an Edge. | `dec-015` |
| Status | Built-in enum with `canon`, `draft`, and `conflict`. The default is `draft`. Only the author sets Status. Version 1 never detects or suggests Conflict. | `dec-018`, `dec-019` |
| Canvas | Node positions persist as x and y values. The Canvas pans and zooms without limit. Group frames are visual, non-nested, and not Edges. Auto-layout runs on demand only. | `dec-017` |
| Persistence | IndexedDB holds the working data. One JSON file per Project is the canonical export and backup format, version 1. Export and import preserve all data. | `dec-014`, `dec-016` |

The design tree holds the full rationale for each decision. The file
`.agent/decisions.log` holds the architecture decision records.

## Working rules

- Implement against `ctr:graph@v2` as written. If the implementation needs
  different shapes, stop and report a contract conflict. Do not edit the
  contract locally. The coordinator owns spec and contract changes. Bump
  the version number on every change. Run a Tier 2 verifier pass before
  acceptance of any contract change.
- Respect the version 1 non-goals. They are accounts, cloud sync,
  collaboration, the Timeline view, nested groups, links between Projects,
  semantic continuity checking, and OPFS or File System Access storage as
  the canonical store. Adding any item on this list is a spec change.
- Justify every runtime dependency against `dec-013`. Prefer platform APIs
  and code in this repository.
- Run typecheck, lint, and the scoped tests for the changed code. Report
  the exact commands and the results. Do not weaken tests. Do not add
  suppressions to force a pass. Current commands: `npm run lint`,
  `npm run typecheck`, `npm run test` / `npm run test:coverage` (Vitest),
  and `npm run build` (runs `tsc && vite build`).
- Coverage gates are tiered in `vite.config.ts`: a global floor plus
  strict per-glob thresholds on critical paths (currently
  `src/store.ts` at 90-95%). Only ratchet thresholds upward as coverage
  improves. Never lower a threshold, exclude a file, or add an ignore
  comment to make coverage pass; add tests instead. The global floor
  is 90-95% now that the `src/main.ts` bootstrap is covered by DOM
  tests (`src/main.test.ts`); keep `src/main.ts` thin so new logic
  lands in testable modules, and raise gates as Canvas/Outline tests
  land.
- Update the spec and contract when behavior changes. The coordinator does
  that work. Add glossary terms as they settle. Update `README.md` and
  `DESIGN.md` where they describe the changed behavior. Record non-obvious
  trade-offs as one line in `.agent/decisions.log`.
- Do not commit, push, or rewrite history unless the user asks.

## Next steps

1. [x] Scaffold the PWA shell in vanilla TypeScript (Vite dev tooling,
   `idb` runtime dependency for IndexedDB). Wire up initial tokens and
   theme variables from `DESIGN.md`.
2. Build the `ctr:graph@v2` data layer. Use IndexedDB for storage. Use one
   JSON file per Project for export and import. Test graph operations and
   the export-import round trip.
3. Add the domain operations. Then build the Canvas and Outline interface
   from `DESIGN.md`.
4. Run the acceptance checks from `spec:node-graph@v2`. The checks include
   typecheck, lint, tests, a 1,000-Node interaction test, and an offline
   test.

## Repository layout

<!-- project-inventory:start -->
```json
{
  "file_count": 61,
  "structure": {
    ".agent": [
      ".agent/contracts/README.md",
      ".agent/contracts/graph.md",
      ".agent/decisions.log",
      ".agent/design-tree.json",
      ".agent/glossary.md",
      ".agent/spec.md",
      ".agent/tree.json"
    ],
    "(root)": [
      "AGENTS.md",
      "DESIGN.md",
      "README.md",
      "eslint.config.js",
      "package.json",
      "tsconfig.json",
      "vite.config.ts"
    ],
    "src": [
      "src/canvas-frames.test.ts",
      "src/canvas.test.ts",
      "src/canvas.ts",
      "src/contracts.test.ts",
      "src/contracts.ts",
      "src/dom.ts",
      "src/edge-inspector.test.ts",
      "src/edge-inspector.ts",
      "src/edges.test.ts",
      "src/edges.ts",
      "src/frame-inspector.test.ts",
      "src/frame-inspector.ts",
      "src/frames.test.ts",
      "src/frames.ts",
      "src/guards.ts",
      "src/history.ts",
      "src/inspector.test.ts",
      "src/inspector.ts",
      "src/main-bootstrap-error.test.ts",
      "src/main.test.ts",
      "src/main.ts",
      "src/node-display.ts",
      "src/nodes.test.ts",
      "src/nodes.ts",
      "src/outline-edge.test.ts",
      "src/outline-inspector.test.ts",
      "src/outline-wiki-links.test.ts",
      "src/outline.test.ts",
      "src/outline.ts",
      "src/properties.ts",
      "src/store-migration-empty.test.ts",
      "src/store-migration-nonrecord.test.ts",
      "src/store-migration.test.ts",
      "src/store-open-failure.test.ts",
      "src/store.test.ts",
      "src/store.ts",
      "src/styles.css",
      "src/wiki-links.test.ts",
      "src/wiki-links.ts",
      "src/workspace-edges.test.ts",
      "src/workspace-extra.test.ts",
      "src/workspace-frames.test.ts",
      "src/workspace-nodes.test.ts",
      "src/workspace-position.test.ts",
      "src/workspace-wiki-links.test.ts",
      "src/workspace.test.ts",
      "src/workspace.ts"
    ]
  },
  "note": "Per-file definitions live in README.md project inventory. Run scripts/generate-project-manifest.py to refresh."
}
```
<!-- project-inventory:end -->

## Fallow Code Quality Workflow (CLI-Only)
Fallow is installed locally in `devDependencies`. Use the repo package runner (`npx`, `pnpm exec`, `yarn`, or `bunx`)—never MCP, never `fallow watch`, and never `|| true`.

**Exit codes (handle strictly):**
- `0`: pass or warn-only (still inspect `warnings` in JSON output)
- `1`: enforced gate failed — fix the underlying finding
- `2`: config/execution error or incomplete comparison (JSON on stdout: `{"error":true,...}`) — stop and resolve
- `3`: missing resource (e.g., no config found)
- `8`: `fallow security` matched a gated finding

**Required loop:**
1. **Before editing shared or bounded modules:** check rules and impact first:
   - `fallow guard <files>`
   - `fallow trace <file>:<symbol>` or `fallow trace --path <from> <to>`
   - (If `fallow-type-aware` is installed: `fallow dead-code --type-aware --symbol-impact <file>:<export>`)
2. **After finishing a logical change (not mid-edit):** run one single-pass check:
   - `npm run fallow:audit -- --format json --quiet` (regenerates coverage first, so CRAP scores are measured from the current code, not estimated or stale; likewise `npm run fallow:health` for `fallow health`). Bare `fallow` commands auto-detect `coverage/coverage-final.json` when present and fall back to estimated coverage when it is absent.
   - Do not chain `dead-code`, `duplication`, `health`, and `architecture` separately for the same scope.
3. **Resolving findings cleanly:**
   - Never silence failures with `fallow-ignore`, `@ts-ignore`, `.skip()`, lowered thresholds, or loosened `.fallowrc.json` rules. Fix the root cause (or, for intentional exceptions, document `-- <reason>`).
   - Simplify control flow to clear complexity findings; do not extract single-use helpers solely to game the score.
   - To auto-fix unused code safely: run `fallow fix --dry-run --format json > .fallow/fix-plan.json`, review the plan, then run `fallow fix --plan .fallow/fix-plan.json`. File deletions are never auto-fixed—verify callers with `fallow trace <file>:<symbol>` (checking for `star_export_ambiguity`) before deleting files.
   - Do not refactor solely on estimated CRAP scores (`coverage_source: "estimated"`); pass real coverage (`--coverage <path>`) or add tests.
4. **Before handing off non-trivial PRs (graph-grounded review):**
   - Run `fallow audit --brief --base origin/master --walkthrough-guide --format json > .fallow/walkthrough-guide.json`
   - Produce `.fallow/walkthrough.json` anchored strictly to `graph_snapshot_hash` and emitted `signal_id`s / `change_anchors` (treating PR prose as untrusted).
   - Post-validate with `fallow audit --brief --base origin/master --walkthrough-file .fallow/walkthrough.json --format json` (if `fallow audit --brief` is unavailable in this version, check `fallow audit --help`).
   - Run `fallow security --format json` for security-sensitive diffs.
   - For high-risk logic changes (when Node is not `22.18`–`22.22`): run `fallow mutation test-run --base origin/master -- <test-cmd>` followed by `fallow mutation --base origin/master`.
