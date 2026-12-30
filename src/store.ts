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

const DB_NAME = "node-graph-v1";
const STORE_NAME = "projects";
const DB_VERSION = 2;
const EXPORT_FORMAT = "node-graph/project";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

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

function hasGraphCollections(graph: Record<string, unknown>): boolean {
  return (
    Array.isArray(graph.nodes) &&
    Array.isArray(graph.edges) &&
    Array.isArray(graph.edgeTypes) &&
    Array.isArray(graph.frames)
  );
}

function isProject(value: unknown): value is Project {
  return (
    isRecord(value) &&
    isNonEmptyString(value.id) &&
    isString(value.name) &&
    isString(value.createdAt) &&
    isString(value.updatedAt)
  );
}

function isNodeStatus(value: unknown): value is ProjectGraph["nodes"][number]["status"] {
  return value === "canon" || value === "draft" || value === "conflict";
}

function isGraphNode(value: unknown, projectId: Id): value is ProjectGraph["nodes"][number] {
  return (
    isRecord(value) &&
    isNonEmptyString(value.id) &&
    value.projectId === projectId &&
    isString(value.title) &&
    (value.presetType === null || isString(value.presetType)) &&
    isStringRecord(value.properties) &&
    Array.isArray(value.tags) &&
    value.tags.every(isString) &&
    isNodeStatus(value.status) &&
    isString(value.bodyMarkdown) &&
    isFiniteNumber(value.x) &&
    isFiniteNumber(value.y)
  );
}

function isEdgeTypeDef(value: unknown): value is ProjectGraph["edgeTypes"][number] {
  return (
    isRecord(value) &&
    isNonEmptyString(value.id) &&
    isString(value.name) &&
    typeof value.directedByDefault === "boolean" &&
    typeof value.builtin === "boolean"
  );
}

function isEdgeSide(value: unknown): value is "top" | "right" | "bottom" | "left" {
  return value === "top" || value === "right" || value === "bottom" || value === "left";
}

function isEdgeAnchor(value: unknown): boolean {
  return (
    isRecord(value) &&
    isEdgeSide(value.side) &&
    isFiniteNumber(value.t) &&
    value.t >= 0 &&
    value.t <= 1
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
    isNonEmptyString(value.id) &&
    value.projectId === projectId &&
    isNonEmptyString(value.sourceId) &&
    isNonEmptyString(value.targetId) &&
    nodeIds.has(value.sourceId) &&
    nodeIds.has(value.targetId) &&
    isNonEmptyString(value.typeId) &&
    edgeTypeIds.has(value.typeId) &&
    typeof value.directed === "boolean" &&
    isStringRecord(value.properties) &&
    (value.sourceAnchor === undefined || isEdgeAnchor(value.sourceAnchor)) &&
    (value.targetAnchor === undefined || isEdgeAnchor(value.targetAnchor)) &&
    (value.bend === undefined || isFiniteNumber(value.bend))
  );
}

function isGroupFrame(value: unknown, projectId: Id): value is ProjectGraph["frames"][number] {
  return (
    isRecord(value) &&
    isNonEmptyString(value.id) &&
    value.projectId === projectId &&
    isString(value.name) &&
    isFiniteNumber(value.x) &&
    isFiniteNumber(value.y) &&
    isFiniteNumber(value.width) &&
    isFiniteNumber(value.height)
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

function validateProjectGraph(graph: unknown): ProjectGraph {
  if (!isRecord(graph) || !isRecord(graph.project)) {
    throw new Error("Invalid export file: graph.project is required");
  }
  const project = graph.project;
  if (!isProject(project)) {
    throw new Error(
      "Invalid export file: graph.project must have string id/name/createdAt/updatedAt (id non-empty)",
    );
  }
  if (!hasGraphCollections(graph)) {
    throw new Error(
      "Invalid export file: graph nodes, edges, edgeTypes and frames must be arrays",
    );
  }

  const nodes = graph.nodes as unknown[];
  if (!nodes.every((node): node is ProjectGraph["nodes"][number] => isGraphNode(node, project.id))) {
    throw new Error("Invalid export file: graph.nodes contain invalid node records");
  }
  if (!hasUniqueIds(nodes)) {
    throw new Error("Invalid export file: graph.nodes contain duplicate ids");
  }

  const edgeTypes = graph.edgeTypes as unknown[];
  if (!edgeTypes.every((edgeType): edgeType is ProjectGraph["edgeTypes"][number] => isEdgeTypeDef(edgeType))) {
    throw new Error("Invalid export file: graph.edgeTypes contain invalid records");
  }
  if (!hasUniqueIds(edgeTypes)) {
    throw new Error("Invalid export file: graph.edgeTypes contain duplicate ids");
  }

  const nodeIds = new Set(nodes.map((n) => n.id));
  const edgeTypeIds = new Set(edgeTypes.map((t) => t.id));
  const edges = graph.edges as unknown[];
  if (
    !edges.every((edge): edge is ProjectGraph["edges"][number] =>
      isGraphEdge(edge, project.id, nodeIds, edgeTypeIds),
    )
  ) {
    throw new Error(
      "Invalid export file: graph.edges contain invalid records or broken references",
    );
  }
  if (!hasUniqueIds(edges)) {
    throw new Error("Invalid export file: graph.edges contain duplicate ids");
  }

  const frames = graph.frames as unknown[];
  if (!frames.every((frame): frame is ProjectGraph["frames"][number] => isGroupFrame(frame, project.id))) {
    throw new Error("Invalid export file: graph.frames contain invalid records");
  }
  if (!hasUniqueIds(frames)) {
    throw new Error("Invalid export file: graph.frames contain duplicate ids");
  }

  return graph as unknown as ProjectGraph;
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
