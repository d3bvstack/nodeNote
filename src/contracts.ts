// TypeScript types matching .agent/contracts/graph.md `ctr:graph@v3`

// Identifiers are opaque unique strings (UUID or equivalent), stable
// across export/import round-trips.
export type Id = string;

export type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [k: string]: JsonValue };

// NodeStatus matches NodeStatus in spec/contract
export type NodeStatus = "canon" | "draft" | "conflict";

// Project interface
export interface Project {
  id: Id;
  name: string;
  createdAt: string; // ISO 8601
  updatedAt: string; // ISO 8601
}

// GraphNode interface - matches GraphNode in contract
export interface GraphNode {
  id: Id;
  projectId: Id;
  title: string;
  // Optional preset label; seeded presets: "character" | "scene" | "location" | "event" | "lore" | "note". Custom labels allowed.
  presetType: string | null;
  properties: Record<string, JsonValue>; // free-form, user-defined
  tags: string[];
  status: NodeStatus;
  bodyMarkdown: string; // may be ""; [[Title]] wiki-link syntax
  x: number; // persisted canvas position
  y: number;
}

// EdgeTypeDef interface
export interface EdgeTypeDef {
  id: string; // seeded ids are stable, see below
  name: string;
  directedByDefault: boolean;
  builtin: boolean;
}

export type EdgeSide = "top" | "right" | "bottom" | "left";

export interface EdgeAnchor {
  side: EdgeSide;
  t: number; // 0..1 along side (clamped on read)
}

// GraphEdge interface - matches GraphEdge in contract
export interface GraphEdge {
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

// Seeded edge types - from ctr:graph@v3 (exported as value for runtime use)
export const SEEDED_EDGE_TYPES: EdgeTypeDef[] = [
  { id: "causes",      name: "causes",      directedByDefault: true,  builtin: true },
  { id: "located-in",  name: "located in",  directedByDefault: true,  builtin: true },
  { id: "allied-with", name: "allied with", directedByDefault: false, builtin: true },
  { id: "precedes",    name: "precedes",    directedByDefault: true,  builtin: true },
  { id: "opposes",     name: "opposes",     directedByDefault: false, builtin: true },
  { id: "mentions",    name: "mentions",    directedByDefault: true,  builtin: true },
];

// ProjectGraph interface
export interface GroupFrame {
  id: Id;
  projectId: Id;
  name: string;
  x: number; y: number; width: number; height: number;
  // Containment is derived geometrically (Node center inside rect),
  // never stored. Frames never nest and never contain frames.
  // A frame is not an Edge and owns no Nodes.
}

// ProjectGraph interface - matches GraphNode in contract
export interface ProjectGraph {
  project: Project;
  nodes: GraphNode[];
  edges: GraphEdge[];
  edgeTypes: EdgeTypeDef[];
  frames: GroupFrame[];
}

// ProjectExportFile interface
export interface ProjectExportFile {
  format: "node-graph/project";
  formatVersion: 1;
  exportedAt: string; // ISO 8601
  graph: ProjectGraph; // IDs preserved; round-trip MUST be lossless
}

// IndexedDB store interface (matches ProjectStore in contract)
export interface ProjectStore {
  listProjects(): Promise<Project[]>;
  loadProject(id: Id): Promise<ProjectGraph | null>;
  saveProject(graph: ProjectGraph): Promise<void>;
  deleteProject(id: Id): Promise<void>;
  exportProject(id: Id): Promise<ProjectExportFile | null>;
  importProject(file: ProjectExportFile): Promise<ProjectGraph>; // validates format + formatVersion === 1
}
