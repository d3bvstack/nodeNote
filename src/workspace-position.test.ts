// @vitest-environment happy-dom
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Workspace } from "./workspace";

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
  await ws.createProject("Position World");
  return { ws, store };
}

function nodeAt(ws: Workspace, id: string) {
  return ws.getState().activeGraph!.nodes.find((node) => node.id === id)!;
}

describe("workspace Node position operations", () => {
  beforeEach(async () => {
    await resetDb();
    vi.resetModules();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it("moves a Node, persists the position, and preserves all other fields and Edges", async () => {
    const { ws, store } = await workspaceWithProject();
    const projectId = ws.getState().activeProjectId!;
    const first = (await ws.createNode({
      title: "Alpha",
      presetType: "character",
      properties: { age: 29 },
      tags: ["sailor"],
      bodyMarkdown: "Foremast.",
    }))!;
    const second = (await ws.createNode({ title: "Beta" }))!;
    const edgeId = (await ws.createEdge({
      sourceId: first,
      targetId: second,
      typeId: "causes",
    }))!;
    const before = nodeAt(ws, first);
    const otherBefore = nodeAt(ws, second);
    const edgesBefore = ws.getState().activeGraph!.edges;

    await expect(ws.moveNode(first, -40.5, 1234)).resolves.toBe(true);

    const moved = nodeAt(ws, first);
    expect([moved.x, moved.y]).toEqual([-40.5, 1234]);
    expect({ ...moved, x: before.x, y: before.y }).toEqual(before);
    expect(nodeAt(ws, second)).toEqual(otherBefore);
    expect(ws.getState().activeGraph!.edges).toEqual(edgesBefore);
    expect(ws.getState().activeGraph!.edges[0].id).toBe(edgeId);
    expect(ws.getState().canUndo).toBe(true);

    const persisted = await store.loadProject(projectId);
    expect(persisted?.nodes.find((node) => node.id === first)).toEqual(moved);
    expect(persisted?.edges).toEqual(edgesBefore);
  });

  it("undoes and redoes a move, persisting each step", async () => {
    const { ws, store } = await workspaceWithProject();
    const projectId = ws.getState().activeProjectId!;
    const id = (await ws.createNode({ title: "Movable" }))!;
    const original = nodeAt(ws, id);

    await expect(ws.moveNode(id, 300, -75)).resolves.toBe(true);
    expect([nodeAt(ws, id).x, nodeAt(ws, id).y]).toEqual([300, -75]);

    await ws.undoNodeChange();
    expect([nodeAt(ws, id).x, nodeAt(ws, id).y]).toEqual([original.x, original.y]);
    expect(ws.getState()).toMatchObject({ canUndo: true, canRedo: true });
    const persistedAfterUndo = await store.loadProject(projectId);
    expect([
      persistedAfterUndo?.nodes.find((node) => node.id === id)?.x,
      persistedAfterUndo?.nodes.find((node) => node.id === id)?.y,
    ]).toEqual([original.x, original.y]);

    await ws.redoNodeChange();
    expect([nodeAt(ws, id).x, nodeAt(ws, id).y]).toEqual([300, -75]);
    expect((await store.loadProject(projectId))?.nodes.find((node) => node.id === id)).toMatchObject({
      x: 300,
      y: -75,
    });
    expect(ws.getState()).toMatchObject({ canRedo: false });
  });

  it("clears redo when a new move follows an undo", async () => {
    const { ws } = await workspaceWithProject();
    const id = (await ws.createNode({ title: "Movable" }))!;

    await ws.moveNode(id, 100, 100);
    await ws.undoNodeChange();
    expect(ws.getState().canRedo).toBe(true);

    await expect(ws.moveNode(id, 200, 50)).resolves.toBe(true);
    expect(ws.getState()).toMatchObject({ canUndo: true, canRedo: false });
    expect([nodeAt(ws, id).x, nodeAt(ws, id).y]).toEqual([200, 50]);
  });

  it("treats a move to the current position as no command and no history entry", async () => {
    const { ws } = await workspaceWithProject();
    const id = (await ws.createNode({ title: "Still" }))!;
    const node = nodeAt(ws, id);

    await expect(ws.moveNode(id, node.x, node.y)).resolves.toBe(false);
    expect(ws.getState()).toMatchObject({ canUndo: true, canRedo: false });

    // Only the create is on the undo stack.
    await ws.undoNodeChange();
    expect(ws.getState().activeGraph?.nodes).toEqual([]);
    expect(ws.getState().canUndo).toBe(false);
  });

  it("errors on unknown Nodes and non-finite positions without changing the graph", async () => {
    const { ws, store } = await workspaceWithProject();
    const projectId = ws.getState().activeProjectId!;
    const id = (await ws.createNode({ title: "Kept" }))!;
    const before = ws.getState().activeGraph;

    await expect(ws.moveNode("missing", 10, 10)).resolves.toBe(false);
    expect(ws.getState().activeGraph).toBe(before);
    expect(ws.getState().alert?.message).toContain("not found");

    for (const [x, y] of [
      [Number.NaN, 10],
      [10, Number.POSITIVE_INFINITY],
      [Number.NEGATIVE_INFINITY, 10],
    ] as const) {
      await expect(ws.moveNode(id, x, y)).resolves.toBe(false);
      expect(ws.getState().activeGraph).toBe(before);
      expect(ws.getState().alert?.message).toContain("finite");
    }

    const persisted = await store.loadProject(projectId);
    expect(persisted?.nodes).toEqual(before?.nodes);

    // Only the create is on the undo stack despite the rejected moves.
    await ws.undoNodeChange();
    expect(ws.getState().activeGraph?.nodes).toEqual([]);
  });

  it("errors when moving a Node with no active Project", async () => {
    const { createWorkspace } = await loadModules();
    const ws = createWorkspace();
    await ws.init();
    await expect(ws.moveNode("missing", 10, 10)).resolves.toBe(false);
    expect(ws.getState().alert?.message).toContain("No active project");
  });

  it("serializes concurrent moves so the last queued position wins and consecutive moves coalesce into one undo step", async () => {
    const { ws, store } = await workspaceWithProject();
    const projectId = ws.getState().activeProjectId!;
    const id = (await ws.createNode({ title: "Queued" }))!;
    const original = nodeAt(ws, id);

    const [first, second] = await Promise.all([
      ws.moveNode(id, 10, 10),
      ws.moveNode(id, 20, 20),
    ]);
    expect([first, second]).toEqual([true, true]);
    expect([nodeAt(ws, id).x, nodeAt(ws, id).y]).toEqual([20, 20]);
    expect((await store.loadProject(projectId))?.nodes[0]).toMatchObject({ x: 20, y: 20 });

    // Consecutive moves of the same node coalesce into one history entry.
    await ws.undoNodeChange();
    expect([nodeAt(ws, id).x, nodeAt(ws, id).y]).toEqual([original.x, original.y]);
    await ws.undoNodeChange();
    expect(ws.getState().activeGraph?.nodes).toEqual([]);
  });

  it("resets move history when switching Projects", async () => {
    const { ws } = await workspaceWithProject();
    const firstProjectId = ws.getState().activeProjectId!;
    const id = (await ws.createNode({ title: "In first" }))!;
    await ws.moveNode(id, 500, 500);
    expect(ws.getState().canUndo).toBe(true);

    await ws.createProject("Second World");
    expect(ws.getState()).toMatchObject({ canUndo: false, canRedo: false });

    await ws.switchProject(firstProjectId);
    expect(ws.getState()).toMatchObject({ canUndo: false, canRedo: false });
    expect([nodeAt(ws, id).x, nodeAt(ws, id).y]).toEqual([500, 500]);

    await ws.undoNodeChange();
    expect([nodeAt(ws, id).x, nodeAt(ws, id).y]).toEqual([500, 500]);
  });
});
