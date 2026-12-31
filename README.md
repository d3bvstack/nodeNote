# Node Graph

A minimalist node-based narrative and knowledge graph tool for creative
writing and worldbuilding. It maps characters, places, scenes, events,
lore, and ideas on an infinite canvas. It connects them with typed
relationships. It holds long-form prose on each Node. It needs no account
and no backend.

Status. The design is confirmed and frozen. The PWA shell, Project
workspace with Outline view and export/import, Outline Node editing
with preset re-typing and author-set Status, and Outline Edge editing
with seeded and custom types are built. The Canvas view shows Node
cards at persisted positions with pan/zoom, drag, and keyboard moves
(undoable); Canvas Edge rendering is the next slice. The development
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

The list comes from the frozen scope in `spec:node-graph@v2`.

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
- [`.agent/spec.md`](.agent/spec.md) holds `spec:node-graph@v2`. It
  states the goals, invariants, non-goals, and acceptance criteria.
- [`.agent/contracts/graph.md`](.agent/contracts/graph.md) holds
  `ctr:graph@v2`. It defines the TypeScript data model, the export
  format, and the storage interface.
- [`.agent/design-tree.json`](.agent/design-tree.json) holds the confirmed
  design tree `node-graph`. Each settled decision has a rationale.
- [`.agent/glossary.md`](.agent/glossary.md) defines the canonical terms.
- [`.agent/decisions.log`](.agent/decisions.log) holds the architecture
  decision records. The records cover the PWA choice, the persistence
  split, vanilla TypeScript, and hybrid Node typing.

The spec and contract govern where documents disagree. `DESIGN.md`
governs visual details only.

<!-- project-inventory:start -->
```json
{
  "project": "node-graph",
  "version": "0.1.0",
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
  "files": [
    {
      "path": ".agent/contracts/README.md",
      "kind": "ledger",
      "purpose": "Contract directory notes for frozen interface artifacts."
    },
    {
      "path": ".agent/contracts/graph.md",
      "kind": "ledger",
      "purpose": "Frozen ctr:graph@v2 contract (types, export format, store interface)."
    },
    {
      "path": ".agent/decisions.log",
      "kind": "ledger",
      "purpose": "Append-only architecture/design decision log."
    },
    {
      "path": ".agent/design-tree.json",
      "kind": "ledger",
      "purpose": "Confirmed design decision tree; mutate via scripts only."
    },
    {
      "path": ".agent/glossary.md",
      "kind": "ledger",
      "purpose": "Canonical project terminology."
    },
    {
      "path": ".agent/spec.md",
      "kind": "ledger",
      "purpose": "Frozen spec:node-graph@v2 goals, invariants, non-goals, acceptance criteria."
    },
    {
      "path": ".agent/tree.json",
      "kind": "ledger",
      "purpose": "Coordinator task/verification ledger for agent work."
    },
    {
      "path": "AGENTS.md",
      "kind": "doc",
      "purpose": "Repository agent/contributor instructions and governance rules."
    },
    {
      "path": "DESIGN.md",
      "kind": "doc",
      "purpose": "Visual design guidance (tokens, layout, component anatomy)."
    },
    {
      "path": "README.md",
      "kind": "doc",
      "purpose": "Project overview, scope, stack, and development status for humans."
    },
    {
      "path": "eslint.config.js",
      "kind": "config",
      "purpose": "ESLint flat config for TypeScript linting."
    },
    {
      "path": "package.json",
      "kind": "config",
      "purpose": "NPM package metadata, scripts, and dependency declarations."
    },
    {
      "path": "src/canvas-frames.test.ts",
      "kind": "test",
      "purpose": "Tests for Canvas Group frame rendering/selection, drag-move/resize commits, and keyboard create/move interactions."
    },
    {
      "path": "src/canvas.test.ts",
      "kind": "test",
      "purpose": "Tests for the Canvas view: DOM card rendering at persisted x/y, selection, drag-to-move commit, keyboard move/zoom, pan/zoom view state, and focus restore."
    },
    {
      "path": "src/canvas.ts",
      "kind": "source",
      "purpose": "Canvas view: infinite pan/zoom viewport with SVG dot background and DOM Node cards at persisted x/y; drag and keyboard Node moves commit through a handler."
    },
    {
      "path": "src/contracts.test.ts",
      "kind": "test",
      "purpose": "Tests for ctr:graph@v2 type/contract helpers."
    },
    {
      "path": "src/contracts.ts",
      "kind": "source",
      "purpose": "Shared ctr:graph@v2 types and contract constants."
    },
    {
      "path": "src/dom.ts",
      "kind": "source",
      "purpose": "Shared DOM helper for creating typed HTML elements."
    },
    {
      "path": "src/edge-inspector.test.ts",
      "kind": "test",
      "purpose": "Tests for the shared Edge inspector: dirty preservation, anchor/bend preservation, and create/save/delete/reverse flows."
    },
    {
      "path": "src/edge-inspector.ts",
      "kind": "source",
      "purpose": "Shared Edge inspector UI for creating/editing/deleting Edges and managing custom Edge types, mounted as a side panel."
    },
    {
      "path": "src/edges.test.ts",
      "kind": "test",
      "purpose": "Tests for pure Edge domain operations: directed defaults and overrides, custom Edge types, multi-Edge pairs, cross-Project rejection, slice undo/redo."
    },
    {
      "path": "src/edges.ts",
      "kind": "source",
      "purpose": "Pure Edge domain operations (create/edit/reverse/delete, custom Edge types) plus snapshot undo/redo history over the {edges, edgeTypes} slice."
    },
    {
      "path": "src/frame-inspector.test.ts",
      "kind": "test",
      "purpose": "Tests for the Frame inspector: render, rename save, dirty-name preservation, and hidden state."
    },
    {
      "path": "src/frame-inspector.ts",
      "kind": "source",
      "purpose": "Frame inspector UI for renaming the selected Group frame and showing its rect."
    },
    {
      "path": "src/frames.test.ts",
      "kind": "test",
      "purpose": "Tests for pure Group frame domain ops: rect validation, center containment, frame+node move, and deterministic auto-layout."
    },
    {
      "path": "src/frames.ts",
      "kind": "source",
      "purpose": "Pure Group frame domain operations (create/rename/resize/move), geometric node containment, deterministic auto-layout, and spatial undo/redo history over {nodes,frames}."
    },
    {
      "path": "src/guards.ts",
      "kind": "source",
      "purpose": "Shared type/clone guards (isRecord, cloneJson) for domain and store modules."
    },
    {
      "path": "src/history.ts",
      "kind": "source",
      "purpose": "Generic capped undo/redo history stack used by node and edge histories."
    },
    {
      "path": "src/inspector.test.ts",
      "kind": "test",
      "purpose": "Tests for the shared Node inspector: sync/load, dirty preservation, explicit save, and wiki-link confirmation."
    },
    {
      "path": "src/inspector.ts",
      "kind": "source",
      "purpose": "Shared Node inspector (preset/Status/properties/tags/Markdown editing with explicit save and wiki-link confirmation) used by the Outline and Canvas views."
    },
    {
      "path": "src/main-bootstrap-error.test.ts",
      "kind": "test",
      "purpose": "Tests for bootstrap error handling UI path."
    },
    {
      "path": "src/main.test.ts",
      "kind": "test",
      "purpose": "DOM/bootstrap integration tests for app shell behavior."
    },
    {
      "path": "src/main.ts",
      "kind": "source",
      "purpose": "App bootstrap: theme, store wiring, and initial UI actions."
    },
    {
      "path": "src/node-display.ts",
      "kind": "source",
      "purpose": "Shared node status/preset display labels and badge class lookup."
    },
    {
      "path": "src/nodes.test.ts",
      "kind": "test",
      "purpose": "Tests for pure Node domain operations: create defaults (Draft), edit/re-type data preservation, author-only Status, JSON property parsing, tag parsing, and undo/redo history snapshots."
    },
    {
      "path": "src/nodes.ts",
      "kind": "source",
      "purpose": "Pure Node domain operations and undo/redo history: seeded presets, create/edit/re-type/Status transitions, property/tag parsing helpers, snapshot-based history stacks."
    },
    {
      "path": "src/outline-edge.test.ts",
      "kind": "test",
      "purpose": "Tests for the Outline Edge inspector: create/edit forms, type-driven directed default, property rows, custom-type flows, Edge undo/redo buttons."
    },
    {
      "path": "src/outline-inspector.test.ts",
      "kind": "test",
      "purpose": "Tests for the Outline Node inspector: field population, explicit Save with JSON-aware properties/tags/custom preset/Status, staged-edit preservation across re-renders, and New Node/Undo/Redo toolbar wiring."
    },
    {
      "path": "src/outline-wiki-links.test.ts",
      "kind": "test",
      "purpose": "Tests for the Outline inline wiki-link confirmation: unresolved [[Title]] prompts, explicit confirm/cancel, dismissal on edit or selection change, and direct save when links resolve."
    },
    {
      "path": "src/outline.test.ts",
      "kind": "test",
      "purpose": "Tests for the Outline DOM renderer: nodes/edges sections, selection, empty states, role=option rows, aria-selected, textContent only rendering."
    },
    {
      "path": "src/outline.ts",
      "kind": "source",
      "purpose": "DOM renderer for Nodes and Edges in the Outline view plus the Node inspector/editor: interfaces, click listener on row elements, row creation/meta, edge type display, selection handling, toolbar actions, staged inspector fields."
    },
    {
      "path": "src/properties.ts",
      "kind": "source",
      "purpose": "Parse/format helpers for node and edge JSON property values."
    },
    {
      "path": "src/store-migration-empty.test.ts",
      "kind": "test",
      "purpose": "Tests for store migration behavior on empty/missing data."
    },
    {
      "path": "src/store-migration-nonrecord.test.ts",
      "kind": "test",
      "purpose": "Tests for v1 migration skipping non-record values in the projects store."
    },
    {
      "path": "src/store-migration.test.ts",
      "kind": "test",
      "purpose": "Tests for IndexedDB schema migration behavior."
    },
    {
      "path": "src/store-open-failure.test.ts",
      "kind": "test",
      "purpose": "Tests for IndexedDB open failure handling."
    },
    {
      "path": "src/store.test.ts",
      "kind": "test",
      "purpose": "ProjectStore behavior and export/import round-trip tests."
    },
    {
      "path": "src/store.ts",
      "kind": "source",
      "purpose": "IndexedDB-backed ProjectStore implementation and persistence helpers."
    },
    {
      "path": "src/styles.css",
      "kind": "file",
      "purpose": "Stylesheet implementing DESIGN.md semantic tokens (light/dark surfaces, text, borders, interactive, edges, node presets, status, focus rings), typography/spacing/radius tokens, component layout for header, Outline, alerts/confirm bars, WCAG 2.2 AA contrast, min-height targets, reduced motion."
    },
    {
      "path": "src/wiki-links.test.ts",
      "kind": "test",
      "purpose": "Unit tests for wiki-link title extraction and mentions Edge sync: existing-title resolution, explicit Node creation confirmation, no Edge deletion on link removal, deduplication and preserved Edge edits."
    },
    {
      "path": "src/wiki-links.ts",
      "kind": "source",
      "purpose": "Pure wiki-link parsing and mentions Edge planning: [[Title]] extraction, same-Project Node title resolution, explicit-confirm Node creation via createGraphNode, and create-or-keep mentions Edges via createGraphEdge."
    },
    {
      "path": "src/workspace-edges.test.ts",
      "kind": "test",
      "purpose": "Tests for workspace Edge operations: persisted create/edit/reverse/delete, custom-type lifecycle, cross-Project rejection, save-failure and stale-commit guards, history reset."
    },
    {
      "path": "src/workspace-extra.test.ts",
      "kind": "test",
      "purpose": "Additional edge-case tests for workspace state controller (localStorage errors, load failure fallbacks, export failures, import confirmation error handling)."
    },
    {
      "path": "src/workspace-frames.test.ts",
      "kind": "test",
      "purpose": "Tests for workspace Group frame ops: create/rename/move/resize persistence, atomic undo/redo of frame+node moves, explicit auto-layout, and history reset."
    },
    {
      "path": "src/workspace-nodes.test.ts",
      "kind": "test",
      "purpose": "Tests for workspace Node operations: persisted create/edit/re-type, author-set Status defaults, Edge preservation, undo/redo persistence, no-op updates, and history reset on Project switch."
    },
    {
      "path": "src/workspace-position.test.ts",
      "kind": "test",
      "purpose": "Tests for Node position persistence: moveNode commits one undoable history entry, persists x/y, and undo/redo restores the moved position."
    },
    {
      "path": "src/workspace-wiki-links.test.ts",
      "kind": "test",
      "purpose": "Tests for workspace wiki-link persistence: atomic prose/Node/mentions-Edge commit in one undoable history boundary, confirmation requirement for unresolved titles, preserved Edges after link removal, and error on missing mentions type."
    },
    {
      "path": "src/workspace.test.ts",
      "kind": "test",
      "purpose": "Tests for workspace controller: active project persistence via localStorage with reload fallback, create/switch/delete projects, export/import round-trip and invalid import rejection with alert."
    },
    {
      "path": "src/workspace.ts",
      "kind": "source",
      "purpose": "Workspace state controller: create/switch/delete/export/import Projects, active ID preference in localStorage with try/catch fallback, import collision confirmation, state mutations notify subscribers."
    },
    {
      "path": "tsconfig.json",
      "kind": "config",
      "purpose": "TypeScript compiler configuration."
    },
    {
      "path": "vite.config.ts",
      "kind": "file",
      "purpose": "Vite/Vitest build, test, and coverage configuration."
    }
  ]
}
```
<!-- project-inventory:end -->

## Development status

A minimal PWA shell exists. It includes the Vite/TypeScript toolchain,
the `ctr:graph@v2` type definitions, an IndexedDB-backed `ProjectStore`
wrapper, and a bootstrap UI with project create/load actions. The
`ProjectStore` slice is covered end to end by automated tests: save,
load, list, delete, and a lossless export→import→export round trip with
format/version rejection on import. The Outline view lists Nodes and
Edges, and its Node inspector creates and edits Nodes (title, preset,
free properties, tags, Markdown body, Status) through an undoable
command/history boundary in `src/nodes.ts`: new Nodes default to Draft,
re-typing a preset preserves all other data, and Status changes only on
an explicit author Save. Selecting a seeded preset in the inspector
live-adds any missing starter property rows (`PRESET_SEED_PROPERTIES`,
empty values, additive only — never required, never overwriting author
data; custom presets seed nothing). The Edge inspector (shown for a
selected Node or Edge) creates, edits, reverses, and deletes Edges in
the same Project — multiple Edges between the same pair are allowed,
direction defaults from the Edge type and can be overridden, and free
properties ride along — through the matching domain/history boundary
in `src/edges.ts`, plus per-Project custom Edge types (create, edit,
delete; built-in types are immutable and an in-use type cannot be
deleted). Wiki-link mentions sync is done. The Canvas view renders
Node cards at persisted positions; Canvas Edge rendering is the next
slice.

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
2. [x] Implement the `ctr:graph@v2` data layer. The IndexedDB store and
   JSON export/import are done and tested, including the export-import
   round trip.
3. [x] Add the domain operations. Node create/edit/re-type, author-set
   Status, Edge create/edit/delete with seeded and custom types, and
   undo/redo are done and tested. Wiki-links and Group frames are still
   pending.
4. [x] Build the Canvas and Outline interface. The Outline list, Node
   inspector, and Edge inspector are done. The Canvas Node view (DOM
   cards at persisted x/y, pan/zoom, drag and keyboard moves through
   the shared inspector/history boundary) is done; Canvas Edge
   rendering is the next slice.
5. [ ] Run the acceptance checks from `spec:node-graph@v2`. The checks
   include typecheck, lint, tests, a 1,000-Node interaction test, and an
   offline test.

## License

No license has been chosen yet.

