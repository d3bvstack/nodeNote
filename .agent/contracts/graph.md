# Contracts

## graph@v3

Shared data model, export format, and storage interface for
`spec:node-graph@v3`. Coordinator-owned; subagents treat it as
read-only truth and escalate `blk.k: "contract_conflict"` instead of
editing it. Bump to `graph@v3` on any breaking change.

Supersedes `graph@v2`: additive optional edge anchor/bend fields.

Source decisions: `design:node-graph/dec-005-node-type-model`,
`design:node-graph/dec-006-edge-ontology-and-direction`,
`design:node-graph/dec-014-persistence-mechanism-and-format`,
`design:node-graph/dec-015-prose-content-and-wiki-links`,
`design:node-graph/dec-017-canvas-spatial-model-and-grouping`,
`design:node-graph/dec-018-node-lifecycle-status`,
`design:node-graph/dec-019-conflict-detection-and-suggestion`.

```ts
// Identifiers are opaque unique strings (UUID or equivalent), stable
// across export/import round-trips.
type Id = string;
type JsonValue =
  | null | boolean | number | string | JsonValue[] | { [k: string]: JsonValue };

type NodeStatus = "canon" | "draft" | "conflict"; // default "draft"

interface Project {
  id: Id;
  name: string;
  createdAt: string; // ISO 8601
  updatedAt: string; // ISO 8601
}

interface GraphNode {
  id: Id;
  projectId: Id;
  title: string;
  // Optional preset label; seeded presets: "character" | "scene" |
  // "location" | "event" | "lore" | "note". Custom labels allowed.
  // Re-typing MUST preserve properties/tags/body/status/edges.
  presetType: string | null;
  properties: Record<string, JsonValue>; // free-form, user-defined
  tags: string[];
  status: NodeStatus;
  bodyMarkdown: string; // may be ""; [[Title]] wiki-link syntax
  x: number; // persisted canvas position
  y: number;
}

interface EdgeTypeDef {
  id: string; // seeded ids are stable, see below
  name: string;
  directedByDefault: boolean;
  builtin: boolean;
}

type EdgeSide = "top" | "right" | "bottom" | "left";

interface EdgeAnchor {
  side: EdgeSide;
  t: number; // 0..1 along side (clamped on read)
}

interface GraphEdge {
  id: Id;
  projectId: Id;
  sourceId: Id; // must reference a GraphNode in the same Project
  targetId: Id; // must reference a GraphNode in the same Project
  typeId: string; // references EdgeTypeDef.id in this Project
  directed: boolean; // default from EdgeTypeDef.directedByDefault
  properties: Record<string, JsonValue>;
  sourceAnchor?: EdgeAnchor; // optional; absent = auto border snap
  targetAnchor?: EdgeAnchor; // optional; absent = auto border snap
  bend?: number; // optional signed px curve offset; absent = auto
  // Multiple edges between the same pair (even same type) are legal.
}

interface GroupFrame {
  id: Id;
  projectId: Id;
  name: string;
  x: number; y: number; width: number; height: number;
  // Containment is derived geometrically (Node center inside rect),
  // never stored. Frames never nest and never contain frames.
  // A frame is not an Edge and owns no Nodes.
}

interface ProjectGraph {
  project: Project;
  nodes: GraphNode[];
  edges: GraphEdge[];
  edgeTypes: EdgeTypeDef[]; // seeded set + per-Project custom types
  frames: GroupFrame[];
}

// Seeded edge types (builtin: true). This list supersedes both the
// 6-edge list and the 5-row grammar in DESIGN.md.
const SEEDED_EDGE_TYPES: EdgeTypeDef[] = [
  { id: "causes",      name: "causes",      directedByDefault: true,  builtin: true },
  { id: "located-in",  name: "located in",  directedByDefault: true,  builtin: true },
  { id: "allied-with", name: "allied with", directedByDefault: false, builtin: true },
  { id: "precedes",    name: "precedes",    directedByDefault: true,  builtin: true },
  { id: "opposes",     name: "opposes",     directedByDefault: false, builtin: true },
  { id: "mentions",    name: "mentions",    directedByDefault: true,  builtin: true },
];

// Canonical per-Project interchange/backup format (single JSON file).
interface ProjectExportFile {
  format: "node-graph/project";
  formatVersion: 1;
  exportedAt: string; // ISO 8601
  graph: ProjectGraph; // IDs preserved; round-trip MUST be lossless
}

// Working-store interface (IndexedDB in v1). Implementations are
// local-only; no network, account, or sync semantics exist in v1.
interface ProjectStore {
  listProjects(): Promise<Project[]>;
  loadProject(id: Id): Promise<ProjectGraph | null>;
  saveProject(graph: ProjectGraph): Promise<void>;
  deleteProject(id: Id): Promise<void>;
  exportProject(id: Id): Promise<ProjectExportFile | null>;
  importProject(file: ProjectExportFile): Promise<ProjectGraph>; // validates format + formatVersion === 1
}
```

Invariants enforced by tests / runtime validation (see `spec:node-graph@v2`):

- No `GraphEdge` references a Node outside its own `projectId`.
- `GraphEdge.sourceId` / `targetId` must reference Nodes in the same Project, and `typeId` must reference an `EdgeTypeDef.id` present in the graph.
- Node/edge/frame records carry required scalar fields with contract types; IDs are non-empty strings and unique within their collection.
- Wiki-link rule: `[[Title]]` resolving to an existing Node
  creates/updates exactly the `mentions` Edge semantics in
  `dec-015`; unresolved titles create Nodes only on explicit confirm;
  editing body text never deletes an Edge.
- `status` transitions are author-initiated only; no code path in
  v1 sets or suggests `conflict`.
- Export → import → export preserves all IDs and fields losslessly, including contract-shaped string metadata.
