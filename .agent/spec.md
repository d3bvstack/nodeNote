# Specification

Canonical source of truth for the task. Referenced as `spec:<id>@v<n>`.
Written only by the coordinator; read-only to all subagents. Bump `@v<n>`
on every change. Never edit a versioned section in place.

## node-graph@v2

Source of truth: confirmed design tree `node-graph`
(`.agent/design-tree.json`), refs as `design:node-graph/<node-id>`.
Shared types/format: `ctr:graph@v2` (`.agent/contracts/graph.md`).
Visual/UI tokens and component anatomy: `DESIGN.md` (existing file,
unchanged by this spec; where it conflicts with a settled node below,
the settled node governs).

- Goal: a minimalist, local-first, single-author PWA for narrative
  worldbuilding — multiple Projects, each one story world with one
  primary Graph shown on an infinite Canvas plus an Outline view —
  that stays interactive at ~1,000 Nodes (60fps target, sub-16ms
  frames) with a path to ~10,000.
  (`design:node-graph/dec-004-platform-and-distribution`,
  `design:node-graph/dec-007-project-unit`,
  `design:node-graph/dec-008-primary-user-and-scale-target`,
  `design:node-graph/dec-020-views-scope`,
  `design:node-graph/dec-022-mvp-scope-non-goals-and-acceptance`)
- Platform/stack invariants:
  - Client-side PWA only in v1; fully usable offline; no backend,
    accounts, cloud sync, or real-time collaboration.
    (`dec-004`, `dec-016`)
  - Vanilla TypeScript, no framework, minimal dependencies; DOM for
    Node cards/inspector/chrome, SVG for Edges/background in v1;
    rendering layer isolated so Edges/background can move to Canvas2D
    toward 10k; WebGL only on profiling evidence.
    (`dec-013`)
- Domain invariants (shapes in `ctr:graph@v2`):
  - **Node** is hybrid-typed: optional preset type (Character, Scene,
    Location, Event, Lore, Note as starter presets) plus free
    properties/tags; re-typing preserves all properties. (`dec-005`)
  - Every Node carries a built-in Status enum `canon | draft |
    conflict`, default `draft`, author-set only. The system never
    detects, suggests, or auto-sets `conflict` in v1. (`dec-018`,
    `dec-019`)
  - **Edge** types are hybrid: seeded starter types (`causes`,
    `located-in`, `allied-with`, `precedes`, `opposes`,
    `mentions`/`relates-to`) plus user-defined types stored per
    Project; directed by default, undirected allowed, multiple Edges
    between the same pair allowed, Edge properties allowed. An Edge may
    carry optional `sourceAnchor`/`targetAnchor` (normalized border
    side+`t`) and optional `bend` (signed px curve offset) for manual
    canvas routing; absent values mean auto layout/snap. (`dec-006`)
  - Optional long-form Markdown body per Node. `[[Title]]` in prose
    links to an existing Node and creates/updates a `mentions` Edge;
    unresolved titles create a Node only on explicit user confirm;
    removing link text never auto-deletes an Edge. (`dec-015`)
  - Node x/y positions persist on the one infinite pan/zoom canvas
    per Project. Group frames are optional, non-nested visual regions
    that move geometrically contained Nodes with them; a frame is not
    an Edge and does not own Nodes. Auto-layout runs on demand only
    and never silently overwrites saved positions. (`dec-017`)
  - No Edge or link ever crosses Project boundaries in v1. (`dec-007`)
- Persistence invariants:
  - IndexedDB is the working store; the canonical interchange/backup
    format is one single-file JSON export per Project
    (`ctr:graph@v3` formatVersion 1); export→import round-trips losslessly.
  - `importProject` validates format + formatVersion === 1 and rejects
    structurally invalid graphs (missing/wrong-typed required fields,
    duplicate IDs, cross-project references, or broken edge node/type
    references). String metadata fields are validated as strings (not
    trimmed) to preserve contract-shaped exports.
  - OPFS / File System Access direct-to-disk storage is not canonical
    in v1. (`dec-014`, `dec-016`)
- Non-goals (explicit, from `dec-022`): native desktop/mobile app;
  accounts/cloud sync/collaboration; cross-Project links; Timeline
  view; nested Group frames; Conflict detection or any semantic
  continuity checking; FS-Access/OPFS canonical storage.
- Acceptance (executable, from `dec-022`):
  - Typecheck and lint pass with no suppressions added to force green.
  - Unit tests cover graph operations (Node/Edge create/edit/re-type,
    multi-edge, wiki-link mentions rules, Status transitions) and
    JSON export/import round-trip equality.
  - Interaction check: a 1,000-Node Graph pans/zooms/edits at 60fps
    (sub-16ms frame budget) on the target machine.
  - Offline check: PWA loads and core editing works with networking
    disabled after first load.
  - Keyboard parity for all canvas mutations and WCAG 2.2 AA contrast
    per `DESIGN.md` tokens.
  - Any change to `ctr:graph@v2` or this spec is a contract change:
    Tier 2 `verifier` pass required before acceptance.
- Deferred nodes: `dec-009`, `dec-010`, `dec-011`, `dec-012`,
  `dec-021` are superseded placeholder duplicates parked during
  grilling (see design tree); their settled counterparts (`dec-013`,
  `dec-014`, `dec-015`, `dec-016`, `dec-022`) govern. They are not
  open risks. Deferred *features* are listed under Non-goals above.
- Escalation: any implementation need that contradicts `ctr:graph@v2`
  or a settled `design:node-graph/*` node stops work with
  `blk.k: "contract_conflict"`; only the coordinator amends spec or
  contracts (bump `@v<n>`).
