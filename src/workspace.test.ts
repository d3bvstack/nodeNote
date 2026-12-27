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
  // Close any open connection held by the store module singleton, then delete.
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

describe("workspace", () => {
  beforeEach(async () => {
    await resetDb();
    vi.resetModules();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it("initializes empty when no projects exist", async () => {
    const { createWorkspace } = await loadModules();
    const ws = createWorkspace();
    await ws.init();
    expect(ws.getState()).toMatchObject({
      projects: [],
      activeProjectId: null,
      activeGraph: null,
      pendingImport: null,
      pendingDeleteId: null,
      alert: null,
    });
  });

  it("creates a project, activates it, and persists active id", async () => {
    const { createWorkspace, store } = await loadModules();
    const ws = createWorkspace();
    await ws.init();
    await ws.createProject("My World");

    const state = ws.getState();
    expect(state.activeProjectId).toBeTruthy();
    expect(state.activeGraph?.project.name).toBe("My World");
    expect(state.projects).toHaveLength(1);
    expect(state.activeGraph?.edgeTypes).toEqual(SEEDED_EDGE_TYPES);
    expect(localStorage.getItem(ACTIVE_PROJECT_KEY)).toBe(state.activeProjectId);
    expect(state.alert?.kind).toBe("status");

    const stored = await store.loadProject(state.activeProjectId!);
    expect(stored?.project.name).toBe("My World");
  });

  it("creates a default-named project when name is blank", async () => {
    const { createWorkspace } = await loadModules();
    const ws = createWorkspace();
    await ws.init();
    await ws.createProject("   ");
    const state = ws.getState();
    expect(state.activeGraph?.project.name).toMatch(/^Project [0-9a-f]{8}$/);
  });

  it("reloads stored active project on init", async () => {
    const { store } = await loadModules();
    const g1 = makeGraph("p1", "One");
    const g2 = makeGraph("p2", "Two");
    await store.saveProject(g1);
    await store.saveProject(g2);
    localStorage.setItem(ACTIVE_PROJECT_KEY, "p2");

    const { createWorkspace } = await loadModules();
    const ws = createWorkspace();
    await ws.init();

    expect(ws.getState().activeProjectId).toBe("p2");
    expect(ws.getState().activeGraph?.project.name).toBe("Two");
    expect(ws.getState().projects.map((p) => p.id)).toEqual(["p1", "p2"]);
  });

  it("falls back to first project when stored active id is stale", async () => {
    const { store } = await loadModules();
    const g1 = makeGraph("p1", "One");
    await store.saveProject(g1);
    localStorage.setItem(ACTIVE_PROJECT_KEY, "missing");

    const { createWorkspace } = await loadModules();
    const ws = createWorkspace();
    await ws.init();

    expect(ws.getState().activeProjectId).toBe("p1");
    expect(localStorage.getItem(ACTIVE_PROJECT_KEY)).toBe("p1");
  });

  it("handles localStorage errors gracefully", async () => {
    const { store } = await loadModules();
    const g1 = makeGraph("p1", "One");
    await store.saveProject(g1);
    const original = Storage.prototype.getItem;
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });

    const { createWorkspace } = await loadModules();
    const ws = createWorkspace();
    await ws.init();
    expect(ws.getState().activeProjectId).toBe("p1");
    await ws.createProject("Ok");
    expect(ws.getState().activeGraph?.project.name).toBe("Ok");

    Storage.prototype.getItem = original;
  });

  it("switches project and persists active id", async () => {
    const { store } = await loadModules();
    const g1 = makeGraph("p1", "One");
    const g2 = makeGraph("p2", "Two");
    await store.saveProject(g1);
    await store.saveProject(g2);

    const { createWorkspace } = await loadModules();
    const ws = createWorkspace();
    await ws.init();
    await ws.switchProject("p2");

    expect(ws.getState().activeProjectId).toBe("p2");
    expect(ws.getState().activeGraph?.project.name).toBe("Two");
    expect(localStorage.getItem(ACTIVE_PROJECT_KEY)).toBe("p2");
    expect(ws.getState().alert).toBeNull();
  });

  it("sets error when switching to unknown project", async () => {
    const { store } = await loadModules();
    const g1 = makeGraph("p1", "One");
    await store.saveProject(g1);
    const { createWorkspace } = await loadModules();
    const ws = createWorkspace();
    await ws.init();

    await ws.switchProject("missing");
    expect(ws.getState().activeProjectId).toBe("p1");
    expect(ws.getState().alert).toEqual({ kind: "error", message: "Project not found." });
  });

  it("requests, cancels, and confirms delete for active project", async () => {
    const { store } = await loadModules();
    const g1 = makeGraph("p1", "One");
    const g2 = makeGraph("p2", "Two");
    await store.saveProject(g1);
    await store.saveProject(g2);
    localStorage.setItem(ACTIVE_PROJECT_KEY, "p1");

    const { createWorkspace } = await loadModules();
    const ws = createWorkspace();
    await ws.init();
    await ws.requestDelete("p1");
    expect(ws.getState().pendingDeleteId).toBe("p1");

    ws.cancelDelete();
    expect(ws.getState().pendingDeleteId).toBeNull();

    await ws.requestDelete("p1");
    await ws.confirmDelete();

    expect(ws.getState().pendingDeleteId).toBeNull();
    expect(ws.getState().projects.map((p) => p.id)).toEqual(["p2"]);
    expect(ws.getState().activeProjectId).toBe("p2");
    expect(await store.loadProject("p1")).toBeNull();
    expect(ws.getState().alert?.kind).toBe("status");
  });

  it("deletes non-active project without changing active", async () => {
    const { store } = await loadModules();
    const g1 = makeGraph("p1", "One");
    const g2 = makeGraph("p2", "Two");
    await store.saveProject(g1);
    await store.saveProject(g2);
    localStorage.setItem(ACTIVE_PROJECT_KEY, "p1");
    const { createWorkspace } = await loadModules();
    const ws = createWorkspace();
    await ws.init();

    await ws.requestDelete("p2");
    await ws.confirmDelete();

    expect(ws.getState().activeProjectId).toBe("p1");
    expect(ws.getState().projects.map((p) => p.id)).toEqual(["p1"]);
  });

  it("clears active state when last project is deleted", async () => {
    const { store } = await loadModules();
    const g1 = makeGraph("p1", "One");
    await store.saveProject(g1);
    const { createWorkspace } = await loadModules();
    const ws = createWorkspace();
    await ws.init();

    await ws.requestDelete("p1");
    await ws.confirmDelete();

    expect(ws.getState().activeProjectId).toBeNull();
    expect(ws.getState().activeGraph).toBeNull();
    expect(localStorage.getItem(ACTIVE_PROJECT_KEY)).toBeNull();
  });

  it("errors on delete request for unknown project", async () => {
    const { createWorkspace } = await loadModules();
    const ws = createWorkspace();
    await ws.init();
    await ws.requestDelete("missing");
    expect(ws.getState().pendingDeleteId).toBeNull();
    expect(ws.getState().alert?.kind).toBe("error");
  });

  it("exports active project", async () => {
    const { store } = await loadModules();
    const g1 = makeGraph("p1", "One");
    await store.saveProject(g1);
    localStorage.setItem(ACTIVE_PROJECT_KEY, "p1");
    const { createWorkspace } = await loadModules();
    const ws = createWorkspace();
    await ws.init();

    const file = await ws.exportActiveProject();
    expect(file?.format).toBe("node-graph/project");
    expect(file?.formatVersion).toBe(1);
    expect(file?.graph.project.id).toBe("p1");
    expect(ws.getState().alert?.kind).toBe("status");
  });

  it("errors when exporting with no active project", async () => {
    const { createWorkspace } = await loadModules();
    const ws = createWorkspace();
    await ws.init();
    const file = await ws.exportActiveProject();
    expect(file).toBeNull();
    expect(ws.getState().alert?.kind).toBe("error");
  });

  it("imports new project and activates it", async () => {
    const { store } = await loadModules();
    const g1 = makeGraph("p1", "One");
    const file: ProjectExportFile = {
      format: "node-graph/project",
      formatVersion: 1,
      exportedAt: "2026-01-01T00:00:00.000Z",
      graph: g1,
    };

    const { createWorkspace } = await loadModules();
    const ws = createWorkspace();
    await ws.init();
    await ws.importJsonText(JSON.stringify(file));

    expect(ws.getState().activeProjectId).toBe("p1");
    expect(ws.getState().projects).toHaveLength(1);
    expect(ws.getState().pendingImport).toBeNull();
    expect(await store.loadProject("p1")).not.toBeNull();
    expect(ws.getState().alert?.kind).toBe("status");
  });

  it("sets pending import on collision and confirm overwrites", async () => {
    const { store } = await loadModules();
    const g1 = makeGraph("p1", "One");
    await store.saveProject(g1);
    const incoming: ProjectExportFile = {
      format: "node-graph/project",
      formatVersion: 1,
      exportedAt: "2026-01-01T00:00:00.000Z",
      graph: { ...g1, project: { ...g1.project, name: "One Updated" } },
    };

    const { createWorkspace } = await loadModules();
    const ws = createWorkspace();
    await ws.init();
    await ws.importJsonText(JSON.stringify(incoming));

    expect(ws.getState().pendingImport?.graph.project.name).toBe("One Updated");
    expect((await store.loadProject("p1"))?.project.name).toBe("One");

    await ws.confirmImport();
    expect(ws.getState().pendingImport).toBeNull();
    expect(ws.getState().activeProjectId).toBe("p1");
    expect((await store.loadProject("p1"))?.project.name).toBe("One Updated");
  });

  it("cancelImport clears pending import without writing", async () => {
    const { store } = await loadModules();
    const g1 = makeGraph("p1", "One");
    await store.saveProject(g1);
    const incoming: ProjectExportFile = {
      format: "node-graph/project",
      formatVersion: 1,
      exportedAt: "2026-01-01T00:00:00.000Z",
      graph: { ...g1, project: { ...g1.project, name: "One Updated" } },
    };
    const { createWorkspace } = await loadModules();
    const ws = createWorkspace();
    await ws.init();
    await ws.importJsonText(JSON.stringify(incoming));
    ws.cancelImport();
    expect(ws.getState().pendingImport).toBeNull();
    expect((await store.loadProject("p1"))?.project.name).toBe("One");
  });

  it("reports invalid JSON and invalid format without changing state", async () => {
    const { store } = await loadModules();
    const g1 = makeGraph("p1", "One");
    await store.saveProject(g1);
    const { createWorkspace } = await loadModules();
    const ws = createWorkspace();
    await ws.init();

    await ws.importJsonText("{not json");
    expect(ws.getState().alert?.kind).toBe("error");
    expect(ws.getState().activeProjectId).toBe("p1");

    await ws.importJsonText(JSON.stringify({ format: "nope" }));
    expect(ws.getState().alert?.message).toContain("format is invalid");
    expect(ws.getState().pendingImport).toBeNull();
  });

  it("reports store validation error for structurally bad graph", async () => {
    const bad = {
      format: "node-graph/project",
      formatVersion: 1,
      exportedAt: "2026-01-01T00:00:00.000Z",
      graph: {
        project: { id: "p1", name: "Bad", createdAt: "x", updatedAt: "x" },
        nodes: "nope",
        edges: [],
        edgeTypes: [],
        frames: [],
      },
    };
    const { createWorkspace } = await loadModules();
    const ws = createWorkspace();
    await ws.init();
    await ws.importJsonText(JSON.stringify(bad));
    expect(ws.getState().alert?.kind).toBe("error");
    expect(ws.getState().alert?.message).toContain("Import failed:");
    expect(ws.getState().activeGraph).toBeNull();
  });

  it("notifies subscribers and supports unsubscribe", async () => {
    const { createWorkspace } = await loadModules();
    const ws = createWorkspace();
    const seen: string[] = [];
    const unsub = ws.subscribe((s) => seen.push(String(s.projects.length)));
    await ws.init();
    await ws.createProject("A");
    unsub();
    await ws.createProject("B");
    expect(seen).toEqual(["0", "1"]);
    expect(ws.getState().projects).toHaveLength(2);
  });

  it("dismissAlert clears alert", async () => {
    const { createWorkspace } = await loadModules();
    const ws = createWorkspace();
    await ws.init();
    await ws.switchProject("missing");
    expect(ws.getState().alert).not.toBeNull();
    ws.dismissAlert();
    expect(ws.getState().alert).toBeNull();
  });
});
