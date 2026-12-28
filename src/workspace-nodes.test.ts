// @vitest-environment happy-dom
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectGraph } from "./contracts";
import { editableFieldsOf } from "./nodes";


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

async function workspaceWithProject() {
  const { createWorkspace, store } = await loadModules();
  const ws = createWorkspace();
  await ws.init();
  await ws.createProject("Node World");
  return { ws, store };
}

describe("workspace Node operations", () => {
  beforeEach(async () => {
    await resetDb();
    vi.resetModules();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it("starts with empty Node history flags", async () => {
    const { createWorkspace } = await loadModules();
    const ws = createWorkspace();
    await ws.init();
    expect(ws.getState()).toMatchObject({ canUndo: false, canRedo: false });
  });

  it("errors when creating or editing a Node with no active Project", async () => {
    const { createWorkspace } = await loadModules();
    const ws = createWorkspace();
    await ws.init();
    await expect(ws.createNode()).resolves.toBeNull();
    expect(ws.getState().alert?.message).toContain("No active project");
    await expect(
      ws.updateNode("missing", {
        title: "X",
        presetType: null,
        properties: {},
        tags: [],
        status: "draft",
        bodyMarkdown: "",
      }),
    ).resolves.toBe(false);
  });

  it("creates a draft Node, persists it, and enables undo", async () => {
    const { ws, store } = await workspaceWithProject();
    const id = await ws.createNode();
    expect(id).toBeTruthy();

    const state = ws.getState();
    expect(state.canUndo).toBe(true);
    expect(state.canRedo).toBe(false);
    const node = state.activeGraph?.nodes.find((candidate) => candidate.id === id);
    expect(node).toMatchObject({
      title: "Untitled Node",
      presetType: null,
      properties: {},
      tags: [],
      status: "draft",
      bodyMarkdown: "",
    });

    const persisted = await store.loadProject(state.activeProjectId!);
    expect(persisted?.nodes).toEqual(state.activeGraph?.nodes);

    const exported = await store.exportProject(state.activeProjectId!);
    expect(exported?.graph.nodes[0].status).toBe("draft");
  });

  it("applies a full edit as one undoable, persisted command", async () => {
    const { ws, store } = await workspaceWithProject();
    const id = (await ws.createNode())!;

    const saved = await ws.updateNode(id, {
      title: "Porto",
      presetType: "location",
      properties: { founded: 812, walled: true, districts: ["old", "new"] },
      tags: ["harbour", "south"],
      status: "canon",
      bodyMarkdown: "A walled harbour city.",
    });
    expect(saved).toBe(true);

    const node = ws.getState().activeGraph?.nodes.find((candidate) => candidate.id === id);
    expect(node).toMatchObject({
      title: "Porto",
      presetType: "location",
      properties: { founded: 812, walled: true, districts: ["old", "new"] },
      tags: ["harbour", "south"],
      status: "canon",
      bodyMarkdown: "A walled harbour city.",
    });
    const persisted = await store.loadProject(ws.getState().activeProjectId!);
    expect(persisted?.nodes[0]).toEqual(node);
  });

  it("re-typing via update preserves properties, tags, body, and Status", async () => {
    const { ws } = await workspaceWithProject();
    const id = (await ws.createNode())!;
    await ws.updateNode(id, {
      title: "Aria",
      presetType: "character",
      properties: { age: 29 },
      tags: ["protagonist"],
      status: "canon",
      bodyMarkdown: "Foremast sailor.",
    });
    const before = ws.getState().activeGraph!.nodes[0];

    await ws.updateNode(id, { ...editableFieldsOf(before), presetType: "event" });
    const after = ws.getState().activeGraph!.nodes[0];
    expect(after.presetType).toBe("event");
    expect(after.properties).toEqual({ age: 29 });
    expect(after.tags).toEqual(["protagonist"]);
    expect(after.bodyMarkdown).toBe("Foremast sailor.");
    expect(after.status).toBe("canon");
    expect([after.x, after.y]).toEqual([before.x, before.y]);
  });

  it("preserves Edges and position when a Node is edited", async () => {
    const { ws, store } = await workspaceWithProject();
    const first = (await ws.createNode({ title: "Alpha" }))!;
    const second = (await ws.createNode({ title: "Beta" }))!;
    const graph = ws.getState().activeGraph!;
    const withEdge: ProjectGraph = {
      ...graph,
      edges: [
        {
          id: "e1",
          projectId: graph.project.id,
          sourceId: first,
          targetId: second,
          typeId: "mentions",
          directed: true,
          properties: {},
        },
      ],
    };
    await store.saveProject(withEdge);
    await ws.switchProject(graph.project.id);

    const nodeBefore = ws.getState().activeGraph!.nodes.find((n) => n.id === first)!;
    await ws.updateNode(first, {
      ...editableFieldsOf(nodeBefore),
      title: "Alpha Renamed",
      status: "canon",
    });

    const state = ws.getState();
    expect(state.activeGraph?.edges).toEqual(withEdge.edges);
    const nodeAfter = state.activeGraph!.nodes.find((n) => n.id === first)!;
    expect([nodeAfter.x, nodeAfter.y]).toEqual([nodeBefore.x, nodeBefore.y]);
    const persisted = await store.loadProject(graph.project.id);
    expect(persisted?.edges).toEqual(withEdge.edges);
  });

  it("keeps Status author-set only: new Nodes are draft and edits keep Status unless the author changes it", async () => {
    const { ws } = await workspaceWithProject();
    const id = (await ws.createNode({ title: "Fresh" }))!;
    expect(ws.getState().activeGraph?.nodes[0].status).toBe("draft");

    const created = ws.getState().activeGraph!.nodes[0];
    await ws.updateNode(id, { ...editableFieldsOf(created), title: "Fresh, renamed" });
    expect(ws.getState().activeGraph?.nodes[0].status).toBe("draft");

    const renamed = ws.getState().activeGraph!.nodes[0];
    await ws.updateNode(id, { ...editableFieldsOf(renamed), presetType: "lore" });
    expect(ws.getState().activeGraph?.nodes[0].status).toBe("draft");

    const current = ws.getState().activeGraph!.nodes[0];
    await ws.updateNode(id, { ...editableFieldsOf(current), status: "conflict" });
    expect(ws.getState().activeGraph?.nodes[0].status).toBe("conflict");
  });

  it("undoes and redoes create and edit, persisting each step", async () => {
    const { ws, store } = await workspaceWithProject();
    const projectId = ws.getState().activeProjectId!;
    const id = (await ws.createNode())!;
    await ws.updateNode(id, {
      ...editableFieldsOf(ws.getState().activeGraph!.nodes[0]),
      title: "Once",
      status: "canon",
    });

    await ws.undoNodeChange();
    let node = ws.getState().activeGraph?.nodes[0];
    expect(node).toMatchObject({ title: "Untitled Node", status: "draft" });
    expect((await store.loadProject(projectId))?.nodes[0]?.title).toBe("Untitled Node");
    expect(ws.getState()).toMatchObject({ canUndo: true, canRedo: true });

    await ws.undoNodeChange();
    expect(ws.getState().activeGraph?.nodes).toEqual([]);
    expect((await store.loadProject(projectId))?.nodes).toEqual([]);
    expect(ws.getState()).toMatchObject({ canUndo: false, canRedo: true });

    await ws.redoNodeChange();
    node = ws.getState().activeGraph?.nodes[0];
    expect(node?.id).toBe(id);
    await ws.redoNodeChange();
    node = ws.getState().activeGraph?.nodes[0];
    expect(node).toMatchObject({ title: "Once", status: "canon" });
    expect((await store.loadProject(projectId))?.nodes[0].title).toBe("Once");
    expect(ws.getState()).toMatchObject({ canUndo: true, canRedo: false });
  });

  it("clears redo when a new edit follows an undo", async () => {
    const { ws } = await workspaceWithProject();
    const id = (await ws.createNode())!;
    await ws.undoNodeChange();
    expect(ws.getState().canRedo).toBe(true);

    const newId = await ws.createNode({ title: "Replacement" });
    expect(newId).toBeTruthy();
    expect(ws.getState()).toMatchObject({ canUndo: true, canRedo: false });
    expect(ws.getState().activeGraph?.nodes[0].title).toBe("Replacement");
    expect(id).not.toBe(newId);
  });

  it("treats a no-op update as no command and no history entry", async () => {
    const { ws } = await workspaceWithProject();
    const id = (await ws.createNode())!;
    const node = ws.getState().activeGraph!.nodes[0];
    await expect(ws.updateNode(id, editableFieldsOf(node))).resolves.toBe(false);

    // Only the create is on the undo stack.
    await ws.undoNodeChange();
    expect(ws.getState().activeGraph?.nodes).toEqual([]);
    expect(ws.getState().canUndo).toBe(false);
  });

  it("errors on updating an unknown Node without changing the graph", async () => {
    const { ws } = await workspaceWithProject();
    await ws.createNode({ title: "Kept" });
    const before = ws.getState().activeGraph;
    await expect(
      ws.updateNode("missing", {
        title: "Nope",
        presetType: null,
        properties: {},
        tags: [],
        status: "draft",
        bodyMarkdown: "",
      }),
    ).resolves.toBe(false);
    expect(ws.getState().activeGraph).toBe(before);
    expect(ws.getState().alert?.message).toContain("not found");
  });

  it("resets Node history when switching Projects", async () => {
    const { ws } = await workspaceWithProject();
    const firstProjectId = ws.getState().activeProjectId!;
    await ws.createNode({ title: "In first" });
    expect(ws.getState().canUndo).toBe(true);

    await ws.createProject("Second World");
    expect(ws.getState()).toMatchObject({ canUndo: false, canRedo: false });
    const secondProjectId = ws.getState().activeProjectId!;

    await ws.createNode({ title: "In second" });
    await ws.switchProject(firstProjectId);
    expect(ws.getState()).toMatchObject({ canUndo: false, canRedo: false });

    await ws.undoNodeChange();
    expect(ws.getState().activeGraph?.nodes[0].title).toBe("In first");

    await ws.switchProject(secondProjectId);
    expect(ws.getState()).toMatchObject({ canUndo: false, canRedo: false });
  });

  it("undo/redo with empty history are no-ops", async () => {
    const { ws } = await workspaceWithProject();
    const before = ws.getState().activeGraph;
    await ws.undoNodeChange();
    await ws.redoNodeChange();
    expect(ws.getState().activeGraph).toBe(before);
  });

  it("serializes concurrent creates so both Nodes persist", async () => {
    const { ws, store } = await workspaceWithProject();
    const projectId = ws.getState().activeProjectId!;

    const [firstId, secondId] = await Promise.all([
      ws.createNode({ title: "Concurrent A" }),
      ws.createNode({ title: "Concurrent B" }),
    ]);
    expect(firstId).toBeTruthy();
    expect(secondId).toBeTruthy();
    expect(firstId).not.toBe(secondId);

    const titles = ws.getState().activeGraph?.nodes.map((node) => node.title);
    expect(titles).toEqual(["Concurrent A", "Concurrent B"]);
    const persisted = await store.loadProject(projectId);
    expect(persisted?.nodes.map((node) => node.title)).toEqual([
      "Concurrent A",
      "Concurrent B",
    ]);

    // Both creates are on the history stack, in order.
    await ws.undoNodeChange();
    expect(ws.getState().activeGraph?.nodes.map((node) => node.title)).toEqual([
      "Concurrent A",
    ]);
    await ws.undoNodeChange();
    expect(ws.getState().activeGraph?.nodes).toEqual([]);
  });

  it("does not resurrect the previous Project when switching during a pending save", async () => {
    const { ws, store } = await workspaceWithProject();
    const firstProjectId = ws.getState().activeProjectId!;
    await ws.createProject("Second World");
    const secondProjectId = ws.getState().activeProjectId!;
    await ws.switchProject(firstProjectId);

    // Defer only the next saveProject call (the Node create below).
    const realSave = store.saveProject;
    let releaseSave!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseSave = resolve;
    });
    const saveProjectMock = vi.spyOn(store, "saveProject").mockImplementationOnce(async (graph) => {
      await gate;
      return realSave(graph);
    });
    const callsBefore = saveProjectMock.mock.calls.length;

    const pending = ws.createNode({ title: "Stale-commit Node" });
    await vi.waitFor(() => {
      expect(saveProjectMock.mock.calls.length).toBeGreaterThan(callsBefore);
    });

    await ws.switchProject(secondProjectId);
    releaseSave();
    const createdId = await pending;
    expect(createdId).toBeTruthy();

    // Stale commit persisted under the first Project but did not apply to
    // the now-active second Project's graph or history.
    expect(ws.getState().activeProjectId).toBe(secondProjectId);
    expect(ws.getState().activeGraph?.nodes).toEqual([]);
    expect(ws.getState()).toMatchObject({ canUndo: false, canRedo: false });
    const persistedFirst = await store.loadProject(firstProjectId);
    expect(persistedFirst?.nodes.map((node) => node.title)).toEqual([
      "Stale-commit Node",
    ]);

    await ws.switchProject(firstProjectId);
    expect(ws.getState().activeGraph?.nodes.map((node) => node.title)).toEqual([
      "Stale-commit Node",
    ]);
    expect(ws.getState()).toMatchObject({ canUndo: false, canRedo: false });
  });

  it("does not land a queued-behind-save commit in the newly switched Project", async () => {
    const { ws, store } = await workspaceWithProject();
    const firstProjectId = ws.getState().activeProjectId!;
    await ws.createProject("Second World");
    const secondProjectId = ws.getState().activeProjectId!;
    await ws.switchProject(firstProjectId);

    const realSave = store.saveProject;
    let releaseSave!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseSave = resolve;
    });
    vi.spyOn(store, "saveProject").mockImplementationOnce(async (graph) => {
      await gate;
      return realSave(graph);
    });

    const firstPending = ws.createNode({ title: "Saving Node" });
    // Queued behind the deferred save; enqueued against the first Project.
    const queuedPending = ws.createNode({ title: "Queued Node" });

    await ws.switchProject(secondProjectId);
    releaseSave();

    const firstId = await firstPending;
    const queuedId = await queuedPending;
    expect(firstId).toBeTruthy();
    expect(queuedId).toBeNull();

    // The queued create never landed in the second Project...
    expect(ws.getState().activeProjectId).toBe(secondProjectId);
    expect(ws.getState().activeGraph?.nodes).toEqual([]);
    expect((await store.loadProject(secondProjectId))?.nodes).toEqual([]);

    // ...and only the saving Node persisted under the first Project.
    const persistedFirst = await store.loadProject(firstProjectId);
    expect(persistedFirst?.nodes.map((node) => node.title)).toEqual(["Saving Node"]);
  });
});
