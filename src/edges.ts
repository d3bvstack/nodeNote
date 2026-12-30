import type {
  EdgeAnchor,
  EdgeTypeDef,
  GraphEdge,
  JsonValue,
  ProjectGraph,
} from "./contracts";

// Minimal graph context Edge operations validate against. A full
// ProjectGraph satisfies it; tests can pass a slice-shaped fixture.
export interface EdgeGraphContext {
  project: { id: string };
  nodes: ProjectGraph["nodes"];
  edges: ProjectGraph["edges"];
  edgeTypes: ProjectGraph["edgeTypes"];
}

export interface EdgeCreateFields {
  sourceId: string;
  targetId: string;
  typeId: string;
  directed?: boolean;
  properties?: Record<string, JsonValue>;
  sourceAnchor?: EdgeAnchor;
  targetAnchor?: EdgeAnchor;
  bend?: number;
}

export interface EdgeEditFields {
  sourceId: string;
  targetId: string;
  typeId: string;
  directed: boolean;
  properties: Record<string, JsonValue>;
  sourceAnchor?: EdgeAnchor;
  targetAnchor?: EdgeAnchor;
  bend?: number;
}

export interface EdgeTypeCreateFields {
  name: string;
  directedByDefault: boolean;
}

export interface EdgeTypeEditFields {
  name: string;
  directedByDefault: boolean;
}

// The slice Edge history snapshots: Edges and their types move together so
// undoing a type create/edit/delete can never orphan an Edge (or drop a
// type an Edge still references).
export interface EdgeSlice {
  edges: GraphEdge[];
  edgeTypes: EdgeTypeDef[];
}

export interface EdgeHistoryEntry {
  label: string;
  before: EdgeSlice;
  after: EdgeSlice;
}

export interface EdgeHistory {
  past: EdgeHistoryEntry[];
  future: EdgeHistoryEntry[];
}

export const MAX_EDGE_HISTORY_ENTRIES = 100;

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function cloneEdges(edges: readonly GraphEdge[]): GraphEdge[] {
  return cloneJson([...edges]);
}

export function cloneEdgeTypes(types: readonly EdgeTypeDef[]): EdgeTypeDef[] {
  return cloneJson([...types]);
}

export function cloneEdgeSlice(slice: EdgeSlice): EdgeSlice {
  return { edges: cloneEdges(slice.edges), edgeTypes: cloneEdgeTypes(slice.edgeTypes) };
}

export function edgeSliceOf(graph: EdgeGraphContext): EdgeSlice {
  return { edges: cloneEdges(graph.edges), edgeTypes: cloneEdgeTypes(graph.edgeTypes) };
}

function findEdgeType(
  graph: EdgeGraphContext,
  typeId: string,
): EdgeTypeDef | undefined {
  return graph.edgeTypes.find((type) => type.id === typeId);
}

export function directedDefaultForType(
  graph: EdgeGraphContext,
  typeId: string,
): boolean {
  const type = findEdgeType(graph, typeId);
  if (!type) {
    throw new Error(`Edge type not found: ${typeId}`);
  }
  return type.directedByDefault;
}

function assertNodeInProject(
  graph: EdgeGraphContext,
  nodeId: string,
  role: "source" | "target",
): void {
  const node = graph.nodes.find((candidate) => candidate.id === nodeId);
  if (!node) {
    throw new Error(`Edge ${role} Node not found: ${nodeId}`);
  }
  if (node.projectId !== graph.project.id) {
    throw new Error(
      `Edge ${role} Node belongs to a different Project: ${nodeId}`,
    );
  }
}

function isEdgeSide(value: unknown): value is EdgeAnchor["side"] {
  return value === "top" || value === "right" || value === "bottom" || value === "left";
}

function normalizeAnchor(value: unknown): EdgeAnchor | undefined {
  if (value === undefined) return undefined;
  if (!value || typeof value !== "object") {
    throw new Error("Edge anchor must be an object.");
  }
  const anchor = value as { side?: unknown; t?: unknown };
  if (!isEdgeSide(anchor.side) || typeof anchor.t !== "number" || !Number.isFinite(anchor.t)) {
    throw new Error("Edge anchor must have a valid side and numeric t.");
  }
  return { side: anchor.side, t: Math.min(1, Math.max(0, anchor.t)) };
}

function normalizeBend(value: unknown): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error("Edge bend must be a finite number.");
  }
  if (value === 0) return undefined;
  return value;
}

function validateEdgeRefs(
  graph: EdgeGraphContext,
  fields: { sourceId: string; targetId: string; typeId: string },
): void {
  assertNodeInProject(graph, fields.sourceId, "source");
  assertNodeInProject(graph, fields.targetId, "target");
  if (!findEdgeType(graph, fields.typeId)) {
    throw new Error(`Edge type not found: ${fields.typeId}`);
  }
}

export function createGraphEdge(
  graph: EdgeGraphContext,
  fields: EdgeCreateFields,
  options: { id?: string } = {},
): GraphEdge {
  validateEdgeRefs(graph, fields);
  const id = options.id ?? crypto.randomUUID();
  if (graph.edges.some((edge) => edge.id === id)) {
    throw new Error(`Edge already exists: ${id}`);
  }
  const sourceAnchor = normalizeAnchor(fields.sourceAnchor);
  const targetAnchor = normalizeAnchor(fields.targetAnchor);
  const bend = normalizeBend(fields.bend);
  return {
    id,
    projectId: graph.project.id,
    sourceId: fields.sourceId,
    targetId: fields.targetId,
    typeId: fields.typeId,
    directed: fields.directed ?? directedDefaultForType(graph, fields.typeId),
    properties: cloneJson(fields.properties ?? {}),
    ...(sourceAnchor ? { sourceAnchor } : {}),
    ...(targetAnchor ? { targetAnchor } : {}),
    ...(bend !== undefined ? { bend } : {}),
  };
}

export function editableFieldsOfEdge(edge: GraphEdge): EdgeEditFields {
  return {
    sourceId: edge.sourceId,
    targetId: edge.targetId,
    typeId: edge.typeId,
    directed: edge.directed,
    properties: cloneJson(edge.properties),
    ...(edge.sourceAnchor ? { sourceAnchor: { ...edge.sourceAnchor } } : {}),
    ...(edge.targetAnchor ? { targetAnchor: { ...edge.targetAnchor } } : {}),
    ...(edge.bend !== undefined ? { bend: edge.bend } : {}),
  };
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((entry) => canonicalJson(entry)).join(",")}]`;
  }
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).sort(([left], [right]) =>
      left < right ? -1 : left > right ? 1 : 0,
    );
    return `{${entries
      .map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

export function edgeFieldsEqual(a: EdgeEditFields, b: EdgeEditFields): boolean {
  return canonicalJson(a) === canonicalJson(b);
}

export function applyEdgeEdit(
  edge: GraphEdge,
  fields: EdgeEditFields,
  graph: EdgeGraphContext,
): GraphEdge {
  validateEdgeRefs(graph, fields);
  const sourceAnchor = normalizeAnchor(fields.sourceAnchor);
  const targetAnchor = normalizeAnchor(fields.targetAnchor);
  const bend = normalizeBend(fields.bend);
  const next: GraphEdge = {
    ...edge,
    sourceId: fields.sourceId,
    targetId: fields.targetId,
    typeId: fields.typeId,
    directed: fields.directed,
    properties: cloneJson(fields.properties),
  };
  if (sourceAnchor) next.sourceAnchor = sourceAnchor;
  else delete next.sourceAnchor;
  if (targetAnchor) next.targetAnchor = targetAnchor;
  else delete next.targetAnchor;
  if (bend !== undefined) next.bend = bend;
  else delete next.bend;
  return next;
}

export function reverseEdge(edge: GraphEdge): GraphEdge {
  const next: GraphEdge = {
    ...edge,
    sourceId: edge.targetId,
    targetId: edge.sourceId,
    properties: cloneJson(edge.properties),
  };
  if (edge.targetAnchor) next.sourceAnchor = { ...edge.targetAnchor };
  else delete next.sourceAnchor;
  if (edge.sourceAnchor) next.targetAnchor = { ...edge.sourceAnchor };
  else delete next.targetAnchor;
  if (edge.bend !== undefined) next.bend = edge.bend === 0 ? 0 : -edge.bend;
  return next;
}

export function slugifyEdgeTypeName(name: string): string {
  return name
    .normalize("NFC")
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");
}

function normalizeTypeName(name: string): string {
  const trimmed = name.normalize("NFC").trim();
  if (trimmed.length === 0) {
    throw new Error("Edge type name must not be empty.");
  }
  return trimmed;
}

function assertEdgeTypeNameAvailable(
  graph: EdgeGraphContext,
  name: string,
  excludeTypeId?: string,
): void {
  const normalized = name.normalize("NFC").trim().toLowerCase();
  const collision = graph.edgeTypes.find(
    (type) =>
      type.id !== excludeTypeId &&
      type.name.normalize("NFC").trim().toLowerCase() === normalized,
  );
  if (collision) {
    throw new Error(`Edge type name already exists: ${name}`);
  }
}

export function createEdgeType(
  graph: EdgeGraphContext,
  fields: EdgeTypeCreateFields,
  options: { id?: string } = {},
): EdgeTypeDef {
  const name = normalizeTypeName(fields.name);
  assertEdgeTypeNameAvailable(graph, name);
  let id = options.id ?? slugifyEdgeTypeName(name);
  if (id.length === 0) {
    if (options.id !== undefined) {
      throw new Error("Edge type name must produce a non-empty id.");
    }
    id = crypto.randomUUID();
  } else if (findEdgeType(graph, id)) {
    if (options.id !== undefined) {
      throw new Error(`Edge type already exists: ${id}`);
    }
    // Slug collisions from punctuation-only differences (e.g. "Causes!!")
    // fall back to a UUID; exact name collisions are rejected above.
    id = crypto.randomUUID();
  }
  return { id, name, directedByDefault: fields.directedByDefault, builtin: false };
}

export function applyEdgeTypeEdit(
  graph: EdgeGraphContext,
  typeId: string,
  fields: EdgeTypeEditFields,
): EdgeTypeDef {
  const existing = findEdgeType(graph, typeId);
  if (!existing) {
    throw new Error(`Edge type not found: ${typeId}`);
  }
  if (existing.builtin) {
    throw new Error("Built-in Edge types cannot be edited.");
  }
  const name = normalizeTypeName(fields.name);
  assertEdgeTypeNameAvailable(graph, name, typeId);
  // The id never changes on rename, so existing Edges keep resolving.
  // Changing directedByDefault does not retro-change existing Edges.
  return {
    ...existing,
    name,
    directedByDefault: fields.directedByDefault,
  };
}

// Returns the EdgeTypeDef list without the deleted type. Built-in types are
// undeletable, and a type still referenced by an Edge cannot be deleted:
// the store would reject the orphaned Edges on save.
export function deleteEdgeType(
  graph: EdgeGraphContext,
  typeId: string,
): EdgeTypeDef[] {
  const existing = findEdgeType(graph, typeId);
  if (!existing) {
    throw new Error(`Edge type not found: ${typeId}`);
  }
  if (existing.builtin) {
    throw new Error("Built-in Edge types cannot be deleted.");
  }
  if (graph.edges.some((edge) => edge.typeId === typeId)) {
    throw new Error(
      `Edge type "${existing.name}" is still in use by an Edge and cannot be deleted.`,
    );
  }
  return cloneEdgeTypes(graph.edgeTypes.filter((type) => type.id !== typeId));
}

export function createEdgeHistory(): EdgeHistory {
  return { past: [], future: [] };
}

export function canUndoEdgeHistory(history: EdgeHistory): boolean {
  return history.past.length > 0;
}

export function canRedoEdgeHistory(history: EdgeHistory): boolean {
  return history.future.length > 0;
}

export function pushEdgeHistory(
  history: EdgeHistory,
  label: string,
  before: EdgeSlice,
  after: EdgeSlice,
): EdgeHistory {
  const past = [
    ...history.past,
    { label, before: cloneEdgeSlice(before), after: cloneEdgeSlice(after) },
  ];
  if (past.length > MAX_EDGE_HISTORY_ENTRIES) {
    past.splice(0, past.length - MAX_EDGE_HISTORY_ENTRIES);
  }
  return { past, future: [] };
}

export function undoEdgeHistory(
  history: EdgeHistory,
): { history: EdgeHistory; slice: EdgeSlice; label: string } | null {
  const entry = history.past[history.past.length - 1];
  if (!entry) return null;
  return {
    history: {
      past: history.past.slice(0, -1),
      future: [...history.future, entry],
    },
    slice: cloneEdgeSlice(entry.before),
    label: entry.label,
  };
}

export function redoEdgeHistory(
  history: EdgeHistory,
): { history: EdgeHistory; slice: EdgeSlice; label: string } | null {
  const entry = history.future[history.future.length - 1];
  if (!entry) return null;
  return {
    history: {
      past: [...history.past, entry],
      future: history.future.slice(0, -1),
    },
    slice: cloneEdgeSlice(entry.after),
    label: entry.label,
  };
}
