// IndexedDB wrapper for the ctr:graph@v2 ProjectStore interface.
//
// Records are stored verbatim as ProjectExportFile values under
// out-of-line keys (the project's id), so an exported file survives
// export -> import -> export unchanged, including exportedAt. Storing
// under an inline keyPath cannot work here: ProjectExportFile has no
// top-level id, which is why the v1 scaffold store rejected every put.

import type {
  Id,
  JsonValue,
  Project,
  ProjectExportFile,
  ProjectGraph,
  ProjectStore,
} from "./contracts";
import { SEEDED_EDGE_TYPES } from "./contracts";
import { openDB } from "idb";
import { isRecord } from "./guards";

const DB_NAME = "node-graph-v1";
const STORE_NAME = "projects";
const DB_VERSION = 2;
const EXPORT_FORMAT = "node-graph/project";


function isString(value: unknown): value is string {
  return typeof value === "string";
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isJsonValue(value: unknown): value is JsonValue {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean"
  ) {
    return true;
  }
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(isJsonValue);
  if (isRecord(value)) {
    return Object.values(value).every(isJsonValue);
  }
  return false;
}

function isStringRecord(value: unknown): value is Record<string, JsonValue> {
  return isRecord(value) && Object.values(value).every(isJsonValue);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(isString);
}

function isNullableString(value: unknown): value is string | null {
  return value === null || isString(value);
}

function isOptionalFiniteNumber(value: unknown): boolean {
  return value === undefined || isFiniteNumber(value);
}

function hasFinitePosition(record: Record<string, unknown>): boolean {
  return isFiniteNumber(record.x) && isFiniteNumber(record.y);
}

function hasGraphCollections(graph: Record<string, unknown>): boolean {
  return (
    Array.isArray(graph.nodes) &&
    Array.isArray(graph.edges) &&
    Array.isArray(graph.edgeTypes) &&
    Array.isArray(graph.frames)
  );
}

function hasProjectIdentity(project: Record<string, unknown>): boolean {
  return isNonEmptyString(project.id) && isString(project.name);
}

function hasProjectTimestamps(project: Record<string, unknown>): boolean {
  return isString(project.createdAt) && isString(project.updatedAt);
}

function isProject(value: unknown): value is Project {
  return (
    isRecord(value) &&
    hasProjectIdentity(value) &&
    hasProjectTimestamps(value)
  );
}

function isNodeStatus(value: unknown): value is ProjectGraph["nodes"][number]["status"] {
  return value === "canon" || value === "draft" || value === "conflict";
}

function hasNodeIdentity(node: Record<string, unknown>, projectId: Id): boolean {
  return isNonEmptyString(node.id) && node.projectId === projectId;
}

function hasNodeClassification(node: Record<string, unknown>): boolean {
  return (
    isString(node.title) &&
    isNullableString(node.presetType) &&
    isNodeStatus(node.status)
  );
}

function hasNodeCollections(node: Record<string, unknown>): boolean {
  return isStringRecord(node.properties) && isStringArray(node.tags);
}

function hasNodeBodyAndPosition(node: Record<string, unknown>): boolean {
  return isString(node.bodyMarkdown) && hasFinitePosition(node);
}

function isGraphNode(value: unknown, projectId: Id): value is ProjectGraph["nodes"][number] {
  return (
    isRecord(value) &&
    hasNodeIdentity(value, projectId) &&
    hasNodeClassification(value) &&
    hasNodeCollections(value) &&
    hasNodeBodyAndPosition(value)
  );
}

function hasEdgeTypeIdentity(edgeType: Record<string, unknown>): boolean {
  return isNonEmptyString(edgeType.id) && isString(edgeType.name);
}

function hasEdgeTypeFlags(edgeType: Record<string, unknown>): boolean {
  return (
    typeof edgeType.directedByDefault === "boolean" &&
    typeof edgeType.builtin === "boolean"
  );
}

function isEdgeTypeDef(value: unknown): value is ProjectGraph["edgeTypes"][number] {
  return (
    isRecord(value) &&
    hasEdgeTypeIdentity(value) &&
    hasEdgeTypeFlags(value)
  );
}

function isEdgeSide(value: unknown): value is "top" | "right" | "bottom" | "left" {
  return value === "top" || value === "right" || value === "bottom" || value === "left";
}

function isEdgeAnchor(value: unknown): boolean {
  if (!isRecord(value) || !isEdgeSide(value.side)) return false;
  return isFiniteNumber(value.t) && value.t >= 0 && value.t <= 1;
}

function isOptionalEdgeAnchor(value: unknown): boolean {
  return value === undefined || isEdgeAnchor(value);
}

function hasEdgeEndpoints(
  edge: Record<string, unknown>,
  projectId: Id,
  nodeIds: ReadonlySet<string>,
): boolean {
  return (
    isNonEmptyString(edge.id) &&
    edge.projectId === projectId &&
    isNonEmptyString(edge.sourceId) &&
    isNonEmptyString(edge.targetId) &&
    nodeIds.has(edge.sourceId) &&
    nodeIds.has(edge.targetId)
  );
}

function hasEdgeTypeAndDirection(
  edge: Record<string, unknown>,
  edgeTypeIds: ReadonlySet<string>,
): boolean {
  return (
    isNonEmptyString(edge.typeId) &&
    edgeTypeIds.has(edge.typeId) &&
    typeof edge.directed === "boolean"
  );
}

function hasEdgeGeometry(edge: Record<string, unknown>): boolean {
  return (
    isOptionalEdgeAnchor(edge.sourceAnchor) &&
    isOptionalEdgeAnchor(edge.targetAnchor) &&
    isOptionalFiniteNumber(edge.bend)
  );
}

function isGraphEdge(
  value: unknown,
  projectId: Id,
  nodeIds: ReadonlySet<string>,
  edgeTypeIds: ReadonlySet<string>,
): value is ProjectGraph["edges"][number] {
  return (
    isRecord(value) &&
    hasEdgeEndpoints(value, projectId, nodeIds) &&
    hasEdgeTypeAndDirection(value, edgeTypeIds) &&
    isStringRecord(value.properties) &&
    hasEdgeGeometry(value)
  );
}

function hasFrameIdentity(frame: Record<string, unknown>, projectId: Id): boolean {
  return (
    isNonEmptyString(frame.id) &&
    frame.projectId === projectId &&
    isString(frame.name)
  );
}

function hasFrameBounds(frame: Record<string, unknown>): boolean {
  return (
    hasFinitePosition(frame) &&
    isFiniteNumber(frame.width) &&
    isFiniteNumber(frame.height)
  );
}

function isGroupFrame(value: unknown, projectId: Id): value is ProjectGraph["frames"][number] {
  return (
    isRecord(value) &&
    hasFrameIdentity(value, projectId) &&
    hasFrameBounds(value)
  );
}

function hasUniqueIds(values: Array<{ id: string }>): boolean {
  const ids = new Set<string>();
  for (const value of values) {
    if (ids.has(value.id)) return false;
    ids.add(value.id);
  }
  return true;
}

function requireGraphRecord(graph: unknown): Record<string, unknown> {
  if (!isRecord(graph)) {
    throw new Error("Invalid export file: graph.project is required");
  }
  return graph;
}

function requireValidProject(graph: Record<string, unknown>): Project {
  if (!isRecord(graph.project)) {
    throw new Error("Invalid export file: graph.project is required");
  }
  if (!isProject(graph.project)) {
    throw new Error(
      "Invalid export file: graph.project must have string id/name/createdAt/updatedAt (id non-empty)",
    );
  }
  return graph.project;
}

function requireGraphCollections(graph: Record<string, unknown>): void {
  if (!hasGraphCollections(graph)) {
    throw new Error(
      "Invalid export file: graph nodes, edges, edgeTypes and frames must be arrays",
    );
  }
}

function assertValidUniqueRecords<T extends { id: string }>(
  records: unknown[],
  isValidRecord: (value: unknown) => value is T,
  invalidMessage: string,
  duplicateMessage: string,
): T[] {
  if (!records.every(isValidRecord)) {
    throw new Error(invalidMessage);
  }
  const validRecords = records as T[];
  if (!hasUniqueIds(validRecords)) {
    throw new Error(duplicateMessage);
  }
  return validRecords;
}

function idSet<T extends { id: string }>(records: readonly T[]): Set<string> {
  return new Set(records.map((record) => record.id));
}

function validateProjectGraph(graph: unknown): ProjectGraph {
  const graphRecord = requireGraphRecord(graph);
  const project = requireValidProject(graphRecord);
  requireGraphCollections(graphRecord);

  const nodes = assertValidUniqueRecords(
    graphRecord.nodes as unknown[],
    (node): node is ProjectGraph["nodes"][number] => isGraphNode(node, project.id),
    "Invalid export file: graph.nodes contain invalid node records",
    "Invalid export file: graph.nodes contain duplicate ids",
  );

  const edgeTypes = assertValidUniqueRecords(
    graphRecord.edgeTypes as unknown[],
    (edgeType): edgeType is ProjectGraph["edgeTypes"][number] => isEdgeTypeDef(edgeType),
    "Invalid export file: graph.edgeTypes contain invalid records",
    "Invalid export file: graph.edgeTypes contain duplicate ids",
  );

  const nodeIds = idSet(nodes);
  const edgeTypeIds = idSet(edgeTypes);
  assertValidUniqueRecords(
    graphRecord.edges as unknown[],
    (edge): edge is ProjectGraph["edges"][number] =>
      isGraphEdge(edge, project.id, nodeIds, edgeTypeIds),
    "Invalid export file: graph.edges contain invalid records or broken references",
    "Invalid export file: graph.edges contain duplicate ids",
  );

  assertValidUniqueRecords(
    graphRecord.frames as unknown[],
    (frame): frame is ProjectGraph["frames"][number] => isGroupFrame(frame, project.id),
    "Invalid export file: graph.frames contain invalid records",
    "Invalid export file: graph.frames contain duplicate ids",
  );

  return graphRecord as unknown as ProjectGraph;
}

// True when graph carries a project with a non-empty id. Narrows graph so
// callers can read graph.project.
function graphProjectId(graph: unknown): graph is {
  project: Record<string, unknown>;
} {
  return (
    isRecord(graph) &&
    isRecord(graph.project) &&
    isNonEmptyString(graph.project.id)
  );
}

// Minimal graph shape a salvaged v1 record must carry. Uses the same
// structural validation as importProject; unsalvageable records are
// skipped instead of persisting malformed data that listProjects() or
// consumers would crash on.
function isSalvageableGraph(graph: unknown): graph is ProjectGraph {
  if (!graphProjectId(graph)) return false;
  try {
    validateProjectGraph(graph);
    return true;
  } catch {
    return false;
  }
}

// Normalize a v1 record to a ProjectExportFile, or null if it carries
// no identifiable project graph and cannot be salvaged. The migrated
// record is keyed by graph.project.id, so a record whose graph lacks
// a non-blank project id is skipped instead of throwing on the key
// lookup (or putting under an undefined key) and bricking the DB.
function toExportFile(value: unknown): ProjectExportFile | null {
  if (!isRecord(value)) return null;
  if (isRecord(value.graph)) {
    if (!isSalvageableGraph(value.graph)) return null;
    return {
      format: EXPORT_FORMAT,
      formatVersion: 1,
      exportedAt: isString(value.exportedAt)
        ? value.exportedAt
        : new Date().toISOString(),
      graph: value.graph,
    };
  }
  if (isRecord(value.project)) {
    const { id: _legacyKey, ...graph } = value;
    if (!isSalvageableGraph(graph)) return null;
    return {
      format: EXPORT_FORMAT,
      formatVersion: 1,
      exportedAt: new Date().toISOString(),
      graph,
    };
  }
  return null;
}

let dbPromise: ReturnType<typeof openDB> | undefined;

// Open (or reuse) the database connection. First run creates the
// out-of-line-key store; opening a v1 database migrates its records
// into the v2 store before any other operation sees the database.
export async function openDBConn() {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade: async (db, oldVersion, _newVersion, transaction) => {
        if (oldVersion === 0) {
          db.createObjectStore(STORE_NAME);
          return;
        }
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
          return;
        }
        const oldStore = transaction.objectStore(STORE_NAME);
        const values = await oldStore.getAll();
        db.deleteObjectStore(STORE_NAME);
        const store = db.createObjectStore(STORE_NAME);
        for (let i = 0; i < values.length; i++) {
          const file = toExportFile(values[i]);
          if (file) await store.put(file, file.graph.project.id);
        }
      },
    }).catch((err: unknown) => {
      dbPromise = undefined;
      throw err;
    });
  }
  return dbPromise;
}

export async function listProjects(): Promise<Project[]> {
  const db = await openDBConn();
  const files = (await db.getAll(STORE_NAME)) as ProjectExportFile[];
  return files
    .map((file) => file.graph.project)
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function loadProject(id: Id): Promise<ProjectGraph | null> {
  const db = await openDBConn();
  const file = (await db.get(STORE_NAME, id)) as ProjectExportFile | undefined;
  return file?.graph ?? null;
}

export async function saveProject(graph: ProjectGraph): Promise<void> {
  const db = await openDBConn();
  const validGraph = assertSaveableGraph(graph);
  const exportFile: ProjectExportFile = {
    format: EXPORT_FORMAT,
    formatVersion: 1,
    exportedAt: new Date().toISOString(),
    graph: validGraph,
  };
  await db.put(STORE_NAME, exportFile, validGraph.project.id);
}

export async function deleteProject(id: Id): Promise<void> {
  const db = await openDBConn();
  await db.delete(STORE_NAME, id);
}

export async function exportProject(id: Id): Promise<ProjectExportFile | null> {
  const db = await openDBConn();
  const file = (await db.get(STORE_NAME, id)) as ProjectExportFile | undefined;
  return file ?? null;
}

function assertSaveableGraph(graph: ProjectGraph): ProjectGraph {
  return validateProjectGraph(graph);
}

export async function importProject(file: ProjectExportFile): Promise<ProjectGraph> {
  if (!isRecord(file) || file.format !== EXPORT_FORMAT) {
    throw new Error(
      `Invalid export file: format must be "${EXPORT_FORMAT}"`,
    );
  }
  if (file.formatVersion !== 1) {
    throw new Error("Invalid export file: formatVersion must be 1");
  }
  if (!isString(file.exportedAt)) {
    throw new Error("Invalid export file: exportedAt must be a string");
  }
  const graph = validateProjectGraph(file.graph);
  const db = await openDBConn();
  await db.put(STORE_NAME, file, graph.project.id);
  return graph;
}

// Compile-time conformance check against ctr:graph@v2 ProjectStore.
const _projectStoreCheck: ProjectStore = {
  listProjects,
  loadProject,
  saveProject,
  deleteProject,
  exportProject,
  importProject,
};
void _projectStoreCheck;

export { SEEDED_EDGE_TYPES };
