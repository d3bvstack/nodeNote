// @vitest-environment happy-dom
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectExportFile, ProjectGraph } from "./contracts";
import { SEEDED_EDGE_TYPES } from "./contracts";

const ACTIVE_PROJECT_KEY = "node-graph:active-project-id";

function makeGraph(id: string, name = `Project ${id}`): ProjectGraph {
  const now = "2026-01-01T00:00:00.000Z";
  return {
    project: { id, name, createdAt: now, updatedAt: now },
    nodes: [],
    edges: [],
    edgeTypes: [...SEEDED_EDGE_TYPES],
    frames: [],
  };
}

async function resetDb(): Promise<void> {
  try {
    const store = await import("./store");
    const db = await store.openDBConn();
    db.close();
  } catch {
    // no open db
  }
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase("node-graph-v1");
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => resolve();
  });
}

async function loadModules() {
  const workspace = await import("./workspace");
  const store = await import("./store");
  return { createWorkspace: workspace.createWorkspace, store };
}

describe("workspace additional edge cases for coverage", () => {
  beforeEach(async () => {
    await resetDb();
    vi.resetModules();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it("covers readActiveId exception handling (line 55)", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("localStorage disabled");
    });
    const { createWorkspace } = await loadModules();
    const ws = createWorkspace();
    await ws.init();
    expect(ws.getState().activeProjectId).toBeNull();
  });

  it("covers loadIfPresent exception handling (line 117)", async () => {
    const { createWorkspace, store } = await loadModules();
    const g1 = makeGraph("p1", "One");
    await store.saveProject(g1);
    localStorage.setItem(ACTIVE_PROJECT_KEY, "p1");

    vi.spyOn(store, "loadProject").mockRejectedValue(new Error("load failed"));

    const ws = createWorkspace();
    await ws.init();
    expect(ws.getState().activeProjectId).toBeNull();
  });

  it("covers exportProject failure branch (lines 258-259)", async () => {
    const { createWorkspace, store } = await loadModules();
    const g1 = makeGraph("p1", "One");
    await store.saveProject(g1);
    localStorage.setItem(ACTIVE_PROJECT_KEY, "p1");

    const ws = createWorkspace();
    await ws.init();

    vi.spyOn(store, "exportProject").mockResolvedValue(null);
    const file = await ws.exportActiveProject();
    expect(file).toBeNull();
    expect(ws.getState().alert?.kind).toBe("error");
  });

  it("covers confirmImport catch branch when importProject throws (lines 317-318)", async () => {
    const { createWorkspace, store } = await loadModules();
    const g1 = makeGraph("p1", "One");
    await store.saveProject(g1);

    const incoming: ProjectExportFile = {
      format: "node-graph/project",
      formatVersion: 1,
      exportedAt: "2026-01-01T00:00:00.000Z",
      graph: { ...g1, project: { ...g1.project, name: "One Updated" } },
    };

    const ws = createWorkspace();
    await ws.init();
    await ws.importJsonText(JSON.stringify(incoming));
    expect(ws.getState().pendingImport).not.toBeNull();

    vi.spyOn(store, "importProject").mockRejectedValue(new Error("bad import"));
    await ws.confirmImport();
    expect(ws.getState().pendingImport).toBeNull();
    expect(ws.getState().alert?.kind).toBe("error");
    expect(ws.getState().alert?.message).toContain("bad import");
  });
});
