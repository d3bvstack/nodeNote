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
    vi.doUnmock("./edges");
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

  it("rejects non-record and bad-shape import payloads", async () => {
    const { createWorkspace } = await loadModules();
    const ws = createWorkspace();
    await ws.init();

    await ws.importJsonText(JSON.stringify("just a string"));
    expect(ws.getState().alert?.message).toContain("format is invalid");

    await ws.importJsonText(
      JSON.stringify({
        format: "node-graph/project",
        formatVersion: 2,
        graph: { project: { id: "x" } },
      }),
    );
    expect(ws.getState().alert?.message).toContain("format is invalid");

    await ws.importJsonText(
      JSON.stringify({ format: "node-graph/project", formatVersion: 1, graph: null }),
    );
    expect(ws.getState().alert?.message).toContain("format is invalid");

    await ws.importJsonText(
      JSON.stringify({
        format: "node-graph/project",
        formatVersion: 1,
        graph: { project: null },
      }),
    );
    expect(ws.getState().alert?.message).toContain("format is invalid");
  });

  it("does not apply a queued update after project switch (stale commit)", async () => {
    const { createWorkspace, store } = await loadModules();
    const g1 = makeGraph("p1", "One");
    const g2 = makeGraph("p2", "Two");
    g1.nodes.push({
      id: "n1",
      projectId: "p1",
      title: "Original",
      presetType: null,
      properties: {},
      tags: [],
      status: "draft",
      bodyMarkdown: "",
      x: 0,
      y: 0,
    });
    await store.saveProject(g1);
    await store.saveProject(g2);
    localStorage.setItem(ACTIVE_PROJECT_KEY, "p1");

    const ws = createWorkspace();
    await ws.init();

    const realSave = store.saveProject;
    let releaseSave!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseSave = resolve;
    });
    vi.spyOn(store, "saveProject").mockImplementationOnce(async (graph) => {
      await gate;
      return realSave(graph);
    });

    const firstPending = ws.createNode({ title: "Gate" });
    const queuedPending = ws.updateNode("n1", {
      title: "Updated",
      presetType: null,
      properties: {},
      tags: [],
      status: "draft",
      bodyMarkdown: "",
    });
    await ws.switchProject("p2");
    releaseSave();

    await firstPending;
    expect(await queuedPending).toBe(false);
    expect(ws.getState().activeProjectId).toBe("p2");
    expect((await store.loadProject("p2"))?.nodes).toEqual([]);
    const p1 = await store.loadProject("p1");
    expect(p1?.nodes.find((node) => node.id === "n1")?.title).toBe("Original");
  });

  it("does not apply a queued move after project switch (stale commit)", async () => {
    const { createWorkspace, store } = await loadModules();
    const g1 = makeGraph("p1", "One");
    const g2 = makeGraph("p2", "Two");
    g1.nodes.push({
      id: "n1",
      projectId: "p1",
      title: "Original",
      presetType: null,
      properties: {},
      tags: [],
      status: "draft",
      bodyMarkdown: "",
      x: 0,
      y: 0,
    });
    await store.saveProject(g1);
    await store.saveProject(g2);
    localStorage.setItem(ACTIVE_PROJECT_KEY, "p1");

    const ws = createWorkspace();
    await ws.init();

    const realSave = store.saveProject;
    let releaseSave!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseSave = resolve;
    });
    vi.spyOn(store, "saveProject").mockImplementationOnce(async (graph) => {
      await gate;
      return realSave(graph);
    });

    const firstPending = ws.createNode({ title: "Gate" });
    const queuedPending = ws.moveNode("n1", 99, 88);
    await ws.switchProject("p2");
    releaseSave();

    await firstPending;
    expect(await queuedPending).toBe(false);
    expect(ws.getState().activeProjectId).toBe("p2");
    const p1 = await store.loadProject("p1");
    expect(p1?.nodes.find((node) => node.id === "n1")).toMatchObject({ x: 0, y: 0 });
  });

  it("does not apply queued undo/redo after project switch (stale commit)", async () => {
    const { createWorkspace, store } = await loadModules();
    const g1 = makeGraph("p1", "One");
    const g2 = makeGraph("p2", "Two");
    await store.saveProject(g1);
    await store.saveProject(g2);
    localStorage.setItem(ACTIVE_PROJECT_KEY, "p1");

    const ws = createWorkspace();
    await ws.init();
    await ws.createNode({ title: "Undo me" });
    expect(ws.getState().canUndo).toBe(true);

    const realSave = store.saveProject;
    let releaseSave!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseSave = resolve;
    });
    vi.spyOn(store, "saveProject").mockImplementationOnce(async (graph) => {
      await gate;
      return realSave(graph);
    });

    const firstPending = ws.createNode({ title: "Gate" });
    const queuedUndo = ws.undoNodeChange();
    await ws.switchProject("p2");
    releaseSave();

    await firstPending;
    await queuedUndo;
    expect(ws.getState().activeProjectId).toBe("p2");
    expect(ws.getState().activeGraph?.nodes).toEqual([]);

    // Prepare redo case: build a redo entry on p1 then queue redo behind a gated save.
    await ws.switchProject("p1");
    await ws.createNode({ title: "Redo me" });
    await ws.undoNodeChange();
    expect(ws.getState().canRedo).toBe(true);

    let releaseSave2!: () => void;
    const gate2 = new Promise<void>((resolve) => {
      releaseSave2 = resolve;
    });
    vi.spyOn(store, "saveProject").mockImplementationOnce(async (graph) => {
      await gate2;
      return realSave(graph);
    });

    const gatePending2 = ws.createNode({ title: "Gate2" });
    const queuedRedo = ws.redoNodeChange();
    await ws.switchProject("p2");
    releaseSave2();

    await gatePending2;
    await queuedRedo;
    expect(ws.getState().activeProjectId).toBe("p2");
    expect(ws.getState().activeGraph?.nodes).toEqual([]);
  });

  it("surfaces fallback message when an edge operation throws a non-Error", async () => {
    vi.resetModules();
    vi.doMock("./edges", async () => {
      const actual = await vi.importActual<typeof import("./edges")>("./edges");
      return {
        ...actual,
        createGraphEdge: () => {
          throw "boom";
        },
      };
    });
    const { createWorkspace } = await loadModules();
    const ws = createWorkspace();
    await ws.init();
    await ws.createProject("Edge Error");

    await expect(
      ws.createEdge({ sourceId: "a", targetId: "b", typeId: "causes" }),
    ).resolves.toBeNull();
    expect(ws.getState().alert?.message).toBe("Edge change could not be saved.");

    vi.doUnmock("./edges");
    vi.resetModules();
  });
});
