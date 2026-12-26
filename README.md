# Node Graph

A minimalist node-based narrative and knowledge graph tool for creative
writing and worldbuilding. It maps characters, places, scenes, events,
lore, and ideas on an infinite canvas. It connects them with typed
relationships. It holds long-form prose on each Node. It needs no account
and no backend.

Status. The design is confirmed and frozen. A minimal PWA shell is
scaffolded on branch `pwa-shell-scaffold`. The data layer, domain
operations, and Canvas/Outline UI are not built yet. The development
status section below lists the next steps.

## What it is

One Project is one story world. One Graph belongs to each Project. The
Canvas shows the Graph. The Outline view lists Nodes and Edges without
spatial layout. The app holds many Projects.

The app is a Progressive Web App, called a PWA here. It works offline
after the first load. Data stays on the local device.

Core terms follow. The file [`.agent/glossary.md`](.agent/glossary.md)
holds the full definitions.

- Project. One story world. It is the top-level container.
- Node. One unit in a Graph. Examples are a character, a place, a scene,
  and an idea. A Node has an optional preset type, free properties, and
  tags.
- Edge. A typed relationship between two Nodes in the same Graph.
- Group frame. A named rectangle on the Canvas. Moving the rectangle
  moves the Nodes inside it. A Group frame is not an Edge. It does not
  own its Nodes.
- Status. The lifecycle state of a Node. Canon means the author verified
  the Node. Draft means the author marked the Node incomplete or open.
  Conflict means the author flagged a continuity problem.

## Planned scope for version 1

The list comes from the frozen scope in `spec:node-graph@v1`.

- Many Projects in one app. Each Project has one Canvas and one Outline
  view.
- Hybrid Nodes. A Node has an optional starter preset. The presets are
  Character, Scene, Location, Event, Lore, and Note. A Node also has free
  properties and tags. A preset change keeps all properties, tags, prose,
  Status, and Edges.
- Optional Markdown prose for each Node. A `[[Title]]` link points to an
  existing Node and creates or updates a `mentions` Edge. An unresolved
  title creates a Node only after explicit confirmation.
- Hybrid Edges. The seeded types are `causes`, `located-in`,
  `allied-with`, `precedes`, `opposes`, and `mentions`. Users can add
  custom types. Multiple Edges between the same pair are allowed. Edges
  can carry properties.
- Status on every Node. The values are Canon, Draft, and Conflict. Only
  the author sets Status. The system never detects or suggests Conflict
  in version 1.
- Group frames without nesting. Auto-layout runs on demand. It never
  overwrites saved positions without a user request.
- IndexedDB storage on the device. One JSON file per Project is the
  export and backup format.
- Undo and redo for edits. Keyboard equivalents for every Canvas action.
  Contrast at Web Content Accessibility Guidelines 2.2 level AA.
- Smooth interaction at 60 frames per second with about 1,000 Nodes. The
  design leaves a path to 10,000 Nodes.

Version 1 excludes native desktop and mobile apps. It excludes accounts,
cloud sync, and collaboration. It excludes links between Projects, a
Timeline view, nested groups, and automatic continuity checking.

## Tech stack

The confirmed decisions set the stack.

- Vanilla TypeScript. No framework. Few runtime dependencies.
- DOM draws Node cards, the inspector, and the app chrome. SVG draws
  Edges and the background. The rendering code stays separate. Edges and
  the background can move to Canvas 2D at larger scales.
- IndexedDB holds the working data. One JSON file per Project holds
  exports and backups. The export format version is 1.
- The app ships as a PWA. It runs offline and needs no server.

## Repository layout

- [`DESIGN.md`](DESIGN.md) holds the visual recommendation. It covers
  tokens, themes, layout, and component anatomy. The design direction is
  Editorial Cartography. The themes are Warm Parchment for light mode and
  Archival Obsidian for dark mode.
- [`.agent/spec.md`](.agent/spec.md) holds `spec:node-graph@v1`. It
  states the goals, invariants, non-goals, and acceptance criteria.
- [`.agent/contracts/graph.md`](.agent/contracts/graph.md) holds
  `ctr:graph@v1`. It defines the TypeScript data model, the export
  format, and the storage interface.
- [`.agent/design-tree.json`](.agent/design-tree.json) holds the confirmed
  design tree `node-graph`. Each settled decision has a rationale.
- [`.agent/glossary.md`](.agent/glossary.md) defines the canonical terms.
- [`.agent/decisions.log`](.agent/decisions.log) holds the architecture
  decision records. The records cover the PWA choice, the persistence
  split, vanilla TypeScript, and hybrid Node typing.

The spec and contract govern where documents disagree. `DESIGN.md`
governs visual details only.

## Development status

A minimal PWA shell exists. It includes the Vite/TypeScript toolchain,
the `ctr:graph@v1` type definitions, an IndexedDB-backed `ProjectStore`
wrapper, and a bootstrap UI with project create/load actions. The
`ProjectStore` slice is covered end to end by automated tests: save,
load, list, delete, and a lossless export→import→export round trip with
format/version rejection on import. Domain operations (Node/Edge
editing, wiki-links, Status rules) and the Canvas/Outline UI are still
pending.

Run locally:

```sh
npm install
npm run dev
```

Checks:

```sh
npm run lint
npm run typecheck
npm run test:coverage
npm run build
```

`npm run test:coverage` enforces tiered coverage thresholds from
`vite.config.ts`: a 90-95% global floor (the bootstrap UI is covered
by DOM tests) plus strict gates on critical paths such as the
ProjectStore.

Next steps:

1. [x] Create the PWA shell in vanilla TypeScript. Wire up the initial
   tokens and theme variables from `DESIGN.md`.
2. [ ] Implement the `ctr:graph@v1` data layer. The IndexedDB store and
   JSON export/import are done and tested, including the export-import
   round trip. Graph operations (Node/Edge create/edit) are still pending.
3. [ ] Add the domain operations. They cover Node and Edge editing,
   wiki-links, Status, Group frames, and undo and redo.
4. [ ] Build the Canvas and Outline interface.
5. [ ] Run the acceptance checks from `spec:node-graph@v1`. The checks
   include typecheck, lint, tests, a 1,000-Node interaction test, and an
   offline test.

## License

No license has been chosen yet.

## Project file inventory (generated)

<!-- project-inventory:start -->
```json
{
  "project": "node-graph",
  "version": "0.1.0",
  "file_count": 31,
  "structure": {
    ".agent": [
      ".agent/contracts/README.md",
      ".agent/contracts/graph.md",
      ".agent/decisions.log",
      ".agent/design-tree.json",
      ".agent/glossary.md",
      ".agent/logs/.gitkeep",
      ".agent/logs/builder-03.json",
      ".agent/logs/builder-03.log",
      ".agent/logs/sub-03.a.log",
      ".agent/logs/tier0-issue3.log",
      ".agent/logs/ver-pr38.log",
      ".agent/logs/ver-pr39.log",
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
      "src/contracts.test.ts",
      "src/contracts.ts",
      "src/main-bootstrap-error.test.ts",
      "src/main.test.ts",
      "src/main.ts",
      "src/store-migration-empty.test.ts",
      "src/store-migration.test.ts",
      "src/store-open-failure.test.ts",
      "src/store.test.ts",
      "src/store.ts"
    ]
  },
  "files": [
    {
      "path": ".agent/contracts/README.md",
      "kind": "ledger",
      "purpose": "TODO: define purpose"
    },
    {
      "path": ".agent/contracts/graph.md",
      "kind": "ledger",
      "purpose": "TODO: define purpose"
    },
    {
      "path": ".agent/decisions.log",
      "kind": "ledger",
      "purpose": "TODO: define purpose"
    },
    {
      "path": ".agent/design-tree.json",
      "kind": "ledger",
      "purpose": "TODO: define purpose"
    },
    {
      "path": ".agent/glossary.md",
      "kind": "ledger",
      "purpose": "TODO: define purpose"
    },
    {
      "path": ".agent/logs/.gitkeep",
      "kind": "ledger",
      "purpose": "TODO: define purpose"
    },
    {
      "path": ".agent/logs/builder-03.json",
      "kind": "ledger",
      "purpose": "TODO: define purpose"
    },
    {
      "path": ".agent/logs/builder-03.log",
      "kind": "ledger",
      "purpose": "TODO: define purpose"
    },
    {
      "path": ".agent/logs/sub-03.a.log",
      "kind": "ledger",
      "purpose": "TODO: define purpose"
    },
    {
      "path": ".agent/logs/tier0-issue3.log",
      "kind": "ledger",
      "purpose": "TODO: define purpose"
    },
    {
      "path": ".agent/logs/ver-pr38.log",
      "kind": "ledger",
      "purpose": "TODO: define purpose"
    },
    {
      "path": ".agent/logs/ver-pr39.log",
      "kind": "ledger",
      "purpose": "TODO: define purpose"
    },
    {
      "path": ".agent/spec.md",
      "kind": "ledger",
      "purpose": "TODO: define purpose"
    },
    {
      "path": ".agent/tree.json",
      "kind": "ledger",
      "purpose": "TODO: define purpose"
    },
    {
      "path": "AGENTS.md",
      "kind": "doc",
      "purpose": "TODO: define purpose"
    },
    {
      "path": "DESIGN.md",
      "kind": "doc",
      "purpose": "TODO: define purpose"
    },
    {
      "path": "README.md",
      "kind": "doc",
      "purpose": "TODO: define purpose"
    },
    {
      "path": "eslint.config.js",
      "kind": "config",
      "purpose": "TODO: define purpose"
    },
    {
      "path": "package.json",
      "kind": "config",
      "purpose": "TODO: define purpose"
    },
    {
      "path": "src/contracts.test.ts",
      "kind": "test",
      "purpose": "TODO: define purpose"
    },
    {
      "path": "src/contracts.ts",
      "kind": "source",
      "purpose": "TODO: define purpose"
    },
    {
      "path": "src/main-bootstrap-error.test.ts",
      "kind": "test",
      "purpose": "TODO: define purpose"
    },
    {
      "path": "src/main.test.ts",
      "kind": "test",
      "purpose": "TODO: define purpose"
    },
    {
      "path": "src/main.ts",
      "kind": "source",
      "purpose": "TODO: define purpose"
    },
    {
      "path": "src/store-migration-empty.test.ts",
      "kind": "test",
      "purpose": "TODO: define purpose"
    },
    {
      "path": "src/store-migration.test.ts",
      "kind": "test",
      "purpose": "TODO: define purpose"
    },
    {
      "path": "src/store-open-failure.test.ts",
      "kind": "test",
      "purpose": "TODO: define purpose"
    },
    {
      "path": "src/store.test.ts",
      "kind": "test",
      "purpose": "TODO: define purpose"
    },
    {
      "path": "src/store.ts",
      "kind": "source",
      "purpose": "TODO: define purpose"
    },
    {
      "path": "tsconfig.json",
      "kind": "config",
      "purpose": "TODO: define purpose"
    },
    {
      "path": "vite.config.ts",
      "kind": "file",
      "purpose": "TODO: define purpose"
    }
  ]
}
```
<!-- project-inventory:end -->
