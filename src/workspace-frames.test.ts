// @vitest-environment happy-dom
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectGraph } from "./contracts";
import { SEEDED_EDGE_TYPES } from "./contracts";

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

describe("workspace frames", () => {
  beforeEach(async () => {
    await resetDb();
    vi.resetModules();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it("returns safe defaults when there is no active project", async () => {
    const { createWorkspace } = await loadModules();
    const ws = createWorkspace();
    await ws.init();
    expect(await ws.createFrame()).toBeNull();
    expect(await ws.renameFrame("f1", "x")).toBe(false);
    expect(await ws.moveFrame("f1", 0, 0)).toBe(false);
    expect(await ws.resizeFrame("f1", { x: 0, y: 0, width: 10, height: 10 })).toBe(false);
    await ws.undoEdgeChange();
    await ws.redoEdgeChange();
  });

  it("creates, renames, moves, and resizes frames with persistence", async () => {
    const { createWorkspace, store } = await loadModules();
    const ws = createWorkspace();
    await ws.init();
    await ws.createProject("Frames");

    const frameId = await ws.createFrame();
    expect(frameId).toBeTruthy();
    let graph = ws.getState().activeGraph!;
    expect(graph.frames).toHaveLength(1);
    expect(graph.frames[0]).toMatchObject({ name: "Frame" });

    expect(await ws.renameFrame(frameId!, "Act 1")).toBe(true);
    expect(await ws.moveFrame(frameId!, 120, 80)).toBe(true);
    expect(await ws.resizeFrame(frameId!, { x: 120, y: 80, width: 400, height: 260 })).toBe(true);

    graph = ws.getState().activeGraph!;
    expect(graph.frames[0]).toMatchObject({
      id: frameId,
      name: "Act 1",
      x: 120,
      y: 80,
      width: 400,
      height: 260,
    });

    const stored = await store.loadProject(graph.project.id);
    expect(stored?.frames[0]).toMatchObject({ id: frameId, name: "Act 1", x: 120, y: 80, width: 400, height: 260 });
  });

  it("returns false for frame operations on unknown ids", async () => {
    const { createWorkspace } = await loadModules();
    const ws = createWorkspace();
    await ws.init();
    await ws.createProject("Frames");
    await ws.createFrame();

    expect(await ws.renameFrame("missing", "x")).toBe(false);
    expect(await ws.moveFrame("missing", 0, 0)).toBe(false);
    expect(await ws.resizeFrame("missing", { x: 0, y: 0, width: 10, height: 10 })).toBe(false);
  });

  it("covers frame operations when multiple frames exist", async () => {
    const { createWorkspace } = await loadModules();
    const ws = createWorkspace();
    await ws.init();
    await ws.createProject("Frames");

    const f1 = await ws.createFrame();
    // Move f1 away so second frame doesn't nest.
    expect(await ws.moveFrame(f1!, 0, 0)).toBe(true);
    const f2 = await ws.createFrame();
    expect(f1).toBeTruthy();
    expect(f2).toBeTruthy();
    expect(ws.getState().activeGraph!.frames).toHaveLength(2);

    expect(await ws.renameFrame(f1!, "Renamed")).toBe(true);
    expect(await ws.moveFrame(f1!, 200, 200)).toBe(true);
    expect(await ws.resizeFrame(f1!, { x: 200, y: 200, width: 300, height: 200 })).toBe(true);

    const graph = ws.getState().activeGraph!;
    expect(graph.frames.find((f) => f.id === f1)?.name).toBe("Renamed");
    expect(graph.frames.find((f) => f.id === f2)?.name).toBe("Frame");
  });

  it("move frame moves contained nodes and undo/redo restores frame + node positions atomically (AC3)", async () => {
    const { createWorkspace } = await loadModules();
    const ws = createWorkspace();
    await ws.init();
    await ws.createProject("Frames");

    const insideId = await ws.createNode({ title: "Inside" });
    const outsideId = await ws.createNode({ title: "Outside" });
    expect(insideId).toBeTruthy();
    expect(outsideId).toBeTruthy();

    // Place nodes deterministically.
    expect(await ws.moveNode(insideId!, 20, 20)).toBe(true);
    expect(await ws.moveNode(outsideId!, 600, 600)).toBe(true);

    const frameId = await ws.createFrame();
    expect(frameId).toBeTruthy();
    // Make frame cover the inside node (default 40,40 280x180 covers 20,20 node with 180x72 card => center 110,56).
    // Move frame by delta +100,+50.
    const before = ws.getState().activeGraph!;
    const beforeFrame = before.frames.find((f) => f.id === frameId)!;
    const beforeInside = before.nodes.find((n) => n.id === insideId)!;
    const beforeOutside = before.nodes.find((n) => n.id === outsideId)!;

    expect(await ws.moveFrame(frameId!, beforeFrame.x + 100, beforeFrame.y + 50)).toBe(true);

    let graph = ws.getState().activeGraph!;
    expect(graph.frames.find((f) => f.id === frameId)).toMatchObject({
      x: beforeFrame.x + 100,
      y: beforeFrame.y + 50,
    });
    expect(graph.nodes.find((n) => n.id === insideId)).toMatchObject({
      x: beforeInside.x + 100,
      y: beforeInside.y + 50,
    });
    expect(graph.nodes.find((n) => n.id === outsideId)).toMatchObject({
      x: beforeOutside.x,
      y: beforeOutside.y,
    });

    await ws.undoNodeChange();
    graph = ws.getState().activeGraph!;
    expect(graph.frames.find((f) => f.id === frameId)).toMatchObject({
      x: beforeFrame.x,
      y: beforeFrame.y,
    });
    expect(graph.nodes.find((n) => n.id === insideId)).toMatchObject({
      x: beforeInside.x,
      y: beforeInside.y,
    });
    expect(graph.nodes.find((n) => n.id === outsideId)).toMatchObject({
      x: beforeOutside.x,
      y: beforeOutside.y,
    });

    await ws.redoNodeChange();
    graph = ws.getState().activeGraph!;
    expect(graph.frames.find((f) => f.id === frameId)).toMatchObject({
      x: beforeFrame.x + 100,
      y: beforeFrame.y + 50,
    });
    expect(graph.nodes.find((n) => n.id === insideId)).toMatchObject({
      x: beforeInside.x + 100,
      y: beforeInside.y + 50,
    });
  });

  it("auto-layout runs only on explicit request and is undoable (AC2)", async () => {
    const { createWorkspace, store } = await loadModules();
    const ws = createWorkspace();
    await ws.init();
    await ws.createProject("Layout");

    const a = await ws.createNode({ title: "A" });
    const b = await ws.createNode({ title: "B" });
    expect(a).toBeTruthy();
    expect(b).toBeTruthy();
    await ws.moveNode(a!, 500, 500);
    await ws.moveNode(b!, 400, 400);

    const before = structuredClone(ws.getState().activeGraph!);

    // No implicit auto-layout: just switching state/read should not change positions.
    const unchanged = ws.getState().activeGraph!;
    expect(unchanged.nodes.map((n) => ({ id: n.id, x: n.x, y: n.y }))).toEqual(
      before.nodes.map((n) => ({ id: n.id, x: n.x, y: n.y })),
    );

    expect(await ws.autoLayout()).toBe(true);
    const after = ws.getState().activeGraph!;
    expect(after.nodes.map((n) => ({ id: n.id, x: n.x, y: n.y }))).not.toEqual(
      before.nodes.map((n) => ({ id: n.id, x: n.x, y: n.y })),
    );

    const stored = await store.loadProject(after.project.id);
    expect(stored?.nodes.map((n) => ({ id: n.id, x: n.x, y: n.y }))).toEqual(
      after.nodes.map((n) => ({ id: n.id, x: n.x, y: n.y })),
    );

    // Undo restores saved positions.
    await ws.undoNodeChange();
    const undone = ws.getState().activeGraph!;
    expect(undone.nodes.map((n) => ({ id: n.id, x: n.x, y: n.y }))).toEqual(
      before.nodes.map((n) => ({ id: n.id, x: n.x, y: n.y })),
    );
  });

  it("auto-layout no-ops when already laid out and is explicit only", async () => {
    const { createWorkspace } = await loadModules();
    const ws = createWorkspace();
    await ws.init();
    await ws.createProject("Layout");

    await ws.createNode({ title: "A" });
    expect(await ws.autoLayout()).toBe(true);
    const afterFirst = structuredClone(ws.getState().activeGraph!);
    const canUndoBefore = ws.getState().canUndo;

    expect(await ws.autoLayout()).toBe(false);
    const afterSecond = ws.getState().activeGraph!;
    expect(afterSecond.nodes.map((n) => ({ id: n.id, x: n.x, y: n.y }))).toEqual(
      afterFirst.nodes.map((n) => ({ id: n.id, x: n.x, y: n.y })),
    );
    expect(ws.getState().canUndo).toBe(canUndoBefore);
  });

  it("resets frame history on project switch", async () => {
    const { createWorkspace } = await loadModules();
    const ws = createWorkspace();
    await ws.init();
    await ws.createProject("A");
    const aId = ws.getState().activeProjectId!;
    await ws.createFrame();
    expect(ws.getState().canUndo).toBe(true);

    // create second project
    const bGraph = makeGraph("p-b", "B");
    const store = await import("./store");
    await store.saveProject(bGraph);
    await ws.switchProject("p-b");
    expect(ws.getState().canUndo).toBe(false);

    await ws.switchProject(aId);
    expect(ws.getState().canUndo).toBe(false);
  });

  it("handles frame op no-ops and errors", async () => {
    const { createWorkspace } = await loadModules();
    const ws = createWorkspace();
    await ws.init();

    expect(await ws.createFrame()).toBeNull();
    expect(await ws.renameFrame("missing", "x")).toBe(false);
    expect(await ws.moveFrame("missing", 0, 0)).toBe(false);
    expect(await ws.resizeFrame("missing", { x: 0, y: 0, width: 10, height: 10 })).toBe(false);
    expect(await ws.autoLayout()).toBe(false);

    await ws.createProject("Frames");
    const id = (await ws.createFrame())!;
    expect(await ws.renameFrame(id, "Frame")).toBe(false); // unchanged default name
    expect(await ws.moveFrame(id, 999, 999)).toBe(true);
    expect(await ws.moveFrame(id, 999, 999)).toBe(false); // no-op
    expect(await ws.resizeFrame(id, { x: 999, y: 999, width: 280, height: 180 })).toBe(false); // unchanged
    expect(await ws.renameFrame("missing", "x")).toBe(false);
    expect(await ws.moveFrame("missing", 0, 0)).toBe(false);
    expect(await ws.resizeFrame("missing", { x: 0, y: 0, width: 10, height: 10 })).toBe(false);

    // invalid resize triggers error path
    const created = (await ws.createFrame())!;
    expect(await ws.resizeFrame(created, { x: 0, y: 0, width: 1, height: 1 })).toBe(false);
    expect(ws.getState().alert?.kind).toBe("error");
  });

  it("rejects frame move/resize that would nest frames", async () => {
    const { createWorkspace } = await loadModules();
    const ws = createWorkspace();
    await ws.init();
    await ws.createProject("Frames");

    const a = (await ws.createFrame())!;
    expect(await ws.resizeFrame(a, { x: 0, y: 0, width: 400, height: 300 })).toBe(true);
    const b = (await ws.createFrame())!;
    expect(await ws.resizeFrame(b, { x: 500, y: 500, width: 160, height: 120 })).toBe(true);

    // move b fully inside a -> rejected
    expect(await ws.moveFrame(b, 20, 20)).toBe(false);
    expect(ws.getState().alert?.message).toMatch(/cannot nest/);

    // resize b to fully contain a -> rejected
    expect(await ws.resizeFrame(b, { x: -10, y: -10, width: 500, height: 400 })).toBe(false);
    expect(ws.getState().alert?.message).toMatch(/cannot nest/);

    const graph = ws.getState().activeGraph!;
    const frameB = graph.frames.find((f) => f.id === b)!;
    expect(frameB).toMatchObject({ x: 500, y: 500, width: 160, height: 120 });
  });
});
