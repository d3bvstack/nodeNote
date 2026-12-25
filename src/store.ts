// IndexedDB wrapper for ProjectStore (matches ctr:graph@v1 ProjectStore interface)
// Dependency: idb npm package (v7 API)
// Imports types from ./contracts

import type {
  Id,
  Project,
  ProjectGraph,
  ProjectExportFile,
  ProjectStore,
} from "./contracts";
import { SEEDED_EDGE_TYPES } from "./contracts";

// The `idb` package exports `openDB` directly at module level.
import { openDB } from "idb";
// imports from ./contracts handled via tsconfig paths below

// DB name and store name constants
const DB_NAME = "node-graph-v1";
const STORE_NAME = "projects";

// Open (or create) the database and return the open connection.
// We call this once at app init and keep the connection alive.
async function openDBConn() {
  return await openDB(DB_NAME, 1, {
    upgrade(db) {
      db.createObjectStore(STORE_NAME, { keyPath: "id" });
      // No indexes needed for v1 MVP; add later if queries require them.
    },
  });
}

export async function listProjects(): Promise<Project[]> {
  const db = await openDBConn();
  const all = await db.getAll(STORE_NAME);
  return all.sort((a, b) => a.name.localeCompare(b.name));
}

export async function loadProject(id: Id): Promise<ProjectGraph | null> {
  const db = await openDBConn();
  const proj = await db.get(STORE_NAME, id);
  if (!proj) return null;
  // proj is stored as ProjectExportFile; extract the graph
  return proj?.graph;
}

export async function saveProject(graph: ProjectGraph): Promise<void> {
  const db = await openDBConn();
  const exportFile: ProjectExportFile = {
    format: "node-graph/project",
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
  const proj = await db.get(STORE_NAME, id);
  if (!proj) return null;
  return proj; // Already a ProjectExportFile
}

export async function importProject(file: ProjectExportFile): Promise<ProjectGraph> {
  // Validate format + formatVersion
  if (file.format !== "node-graph/project" || file.formatVersion !== 1) {
    throw new Error("Invalid export format or version");
  }
  const db = await openDBConn();
  // Store under the project's id from the file
  await db.put(STORE_NAME, file, file.graph.project.id);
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

// Convenience: seeded edge types
export { SEEDED_EDGE_TYPES };

// Exported as openDB for main.ts compatibility
export { openDBConn };