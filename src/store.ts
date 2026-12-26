// IndexedDB wrapper for the ctr:graph@v1 ProjectStore interface.
//
// Records are stored verbatim as ProjectExportFile values under
// out-of-line keys (the project's id), so an exported file survives
// export -> import -> export unchanged, including exportedAt. Storing
// under an inline keyPath cannot work here: ProjectExportFile has no
// top-level id, which is why the v1 scaffold store rejected every put.

import type {
  Id,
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

function isNonBlankString(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

function hasGraphCollections(graph: Record<string, unknown>): boolean {
  return (
    Array.isArray(graph.nodes) &&
    Array.isArray(graph.edges) &&
    Array.isArray(graph.edgeTypes) &&
    Array.isArray(graph.frames)
  );
}

// True when graph carries a project with a non-blank id. Narrows graph so
// callers can read graph.project.
function graphProjectId(graph: unknown): graph is {
  project: Record<string, unknown>;
} {
  return (
    isRecord(graph) &&
    isRecord(graph.project) &&
    isNonBlankString(graph.project.id)
  );
}

// Minimal graph shape a salvaged v1 record must carry, mirroring the
// import validation in importProject: non-blank project id/name/
// createdAt/updatedAt strings, plus array nodes/edges/edgeTypes/frames.
// Unsalvageable records are skipped instead of persisting malformed data
// that listProjects() or consumers would crash on.
function isSalvageableGraph(graph: unknown): graph is ProjectGraph {
  if (!graphProjectId(graph)) return false;
  const project = graph.project;
  return (
    isNonBlankString(project.name) &&
    isNonBlankString(project.createdAt) &&
    isNonBlankString(project.updatedAt) &&
    hasGraphCollections(graph)
  );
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
      exportedAt: isNonBlankString(value.exportedAt)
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
  const exportFile: ProjectExportFile = {
    format: EXPORT_FORMAT,
    formatVersion: 1,
    exportedAt: new Date().toISOString(),
    graph,
  };
  await db.put(STORE_NAME, exportFile, graph.project.id);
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

export async function importProject(file: ProjectExportFile): Promise<ProjectGraph> {
  if (!isRecord(file) || file.format !== EXPORT_FORMAT) {
    throw new Error(
      `Invalid export file: format must be "${EXPORT_FORMAT}"`,
    );
  }
  if (file.formatVersion !== 1) {
    throw new Error("Invalid export file: formatVersion must be 1");
  }
  if (!isNonBlankString(file.exportedAt)) {
    throw new Error("Invalid export file: exportedAt is required");
  }
  const graph: unknown = file.graph;
  if (!isRecord(graph) || !isRecord(graph.project)) {
    throw new Error("Invalid export file: graph.project.id is required");
  }
  const project = graph.project;
  const projectId = project.id;
  if (!isNonBlankString(projectId)) {
    throw new Error("Invalid export file: graph.project.id is required");
  }
  if (
    !isNonBlankString(project.name) ||
    !isNonBlankString(project.createdAt) ||
    !isNonBlankString(project.updatedAt)
  ) {
    throw new Error(
      "Invalid export file: graph.project name, createdAt and updatedAt are required",
    );
  }
  if (!hasGraphCollections(graph)) {
    throw new Error(
      "Invalid export file: graph nodes, edges, edgeTypes and frames must be arrays",
    );
  }
  const db = await openDBConn();
  await db.put(STORE_NAME, file, projectId);
  return file.graph;
}

// Compile-time conformance check against ctr:graph@v1 ProjectStore.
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
