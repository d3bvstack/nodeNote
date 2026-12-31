// @vitest-environment happy-dom
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { GraphEdge } from "./contracts";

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

async function workspaceWithNodes() {
  const { createWorkspace, store } = await loadModules();
  const ws = createWorkspace();
  await ws.init();
  await ws.createProject("Edge World");
  const first = await ws.createNode({ title: "Aria" });
  const second = await ws.createNode({ title: "Maren" });
  return { ws, store, first: first!, second: second! };
}

function edgesOf(ws: { getState(): { activeGraph: { edges: GraphEdge[] } | null } }): GraphEdge[] {
  return ws.getState().activeGraph?.edges ?? [];
}

describe("workspace Edge operations", () => {
  beforeEach(async () => {
    await resetDb();
    vi.resetModules();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it("starts with empty Edge history flags", async () => {
    const { createWorkspace } = await loadModules();
    const ws = createWorkspace();
    await ws.init();
    await ws.createProject("Flags");
    expect(ws.getState()).toMatchObject({ canUndoEdges: false, canRedoEdges: false });
  });

  it("errors when creating an Edge with no active Project", async () => {
    const { createWorkspace } = await loadModules();
    const ws = createWorkspace();
    await ws.init();
    await expect(
      ws.createEdge({ sourceId: "n1", targetId: "n2", typeId: "causes" }),
    ).resolves.toBeNull();
    expect(ws.getState().alert?.message).toContain("No active project");
  });

  it("creates two Edges between the same pair plus a custom-typed Edge and persists them", async () => {
    const { ws, store, first, second } = await workspaceWithNodes();
    const e1 = await ws.createEdge({ sourceId: first, targetId: second, typeId: "causes" });
    const e2 = await ws.createEdge({ sourceId: first, targetId: second, typeId: "allied-with" });
    const typeId = await ws.createEdgeType({ name: "Owes debt", directedByDefault: true });
    const e3 = await ws.createEdge({ sourceId: first, targetId: second, typeId: typeId! });

    expect(e1 && e2 && e3).toBeTruthy();
    expect(e1).not.toBe(e2);
    const edges = edgesOf(ws);
    expect(edges).toHaveLength(3);
    expect(edges.find((e) => e.id === e1)).toMatchObject({ typeId: "causes", directed: true });
    expect(edges.find((e) => e.id === e2)).toMatchObject({ typeId: "allied-with", directed: false });
    expect(edges.find((e) => e.id === e3)).toMatchObject({ typeId: "owes-debt", directed: true });

    const persisted = await store.loadProject(ws.getState().activeProjectId!);
    expect(persisted?.edges).toHaveLength(3);
    expect(persisted?.edgeTypes.map((t) => t.id)).toContain("owes-debt");
    expect(ws.getState().canUndoEdges).toBe(true);
  });

  it("edits, reverses and deletes an Edge, with undo/redo persisting each step", async () => {
    const { ws, store, first, second } = await workspaceWithNodes();
    const id = (await ws.createEdge({
      sourceId: first, targetId: second, typeId: "causes", properties: { note: "a" },
    }))!;

    await expect(ws.updateEdge(id, {
      sourceId: first, targetId: second, typeId: "precedes", directed: false,
      properties: { note: "b" },
    })).resolves.toBe(true);
    expect(edgesOf(ws)[0]).toMatchObject({ typeId: "precedes", directed: false, properties: { note: "b" } });

    await expect(ws.reverseEdge(id)).resolves.toBe(true);
    expect(edgesOf(ws)[0]).toMatchObject({ sourceId: second, targetId: first });

    await ws.undoEdgeChange();
    expect(edgesOf(ws)[0]).toMatchObject({ sourceId: first, targetId: second });
    await ws.redoEdgeChange();
    expect(edgesOf(ws)[0]).toMatchObject({ sourceId: second, targetId: first });

    await expect(ws.deleteEdge(id)).resolves.toBe(true);
    expect(edgesOf(ws)).toEqual([]);
    const persisted = await store.loadProject(ws.getState().activeProjectId!);
    expect(persisted?.edges).toEqual([]);

    await ws.undoEdgeChange();
    expect(edgesOf(ws)).toHaveLength(1);
    expect(ws.getState().canRedoEdges).toBe(true);
  });

  it("rejects a cross-Project Edge and leaves graph and storage untouched", async () => {
    const { ws, store, first } = await workspaceWithNodes();
    await store.saveProject({
      project: {
        id: "other-project", name: "Other", createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
      nodes: [{
        id: "foreign", projectId: "other-project", title: "Outsider", presetType: null,
        properties: {}, tags: [], status: "draft", bodyMarkdown: "", x: 0, y: 0,
      }],
      edges: [],
      edgeTypes: ws.getState().activeGraph!.edgeTypes,
      frames: [],
    });

    const result = await ws.createEdge({ sourceId: first, targetId: "foreign", typeId: "causes" });
    expect(result).toBeNull();
    expect(ws.getState().alert?.message).toContain("not found");
    expect(edgesOf(ws)).toEqual([]);
    const persisted = await store.loadProject(ws.getState().activeProjectId!);
    expect(persisted?.edges).toEqual([]);
    expect(ws.getState().canUndoEdges).toBe(false);
  });

  it("rejects editing a missing Edge and unknown types without changing state", async () => {
    const { ws, first, second } = await workspaceWithNodes();
    await expect(ws.updateEdge("missing", {
      sourceId: first, targetId: second, typeId: "causes", directed: true, properties: {},
    })).resolves.toBe(false);
    expect(ws.getState().alert?.message).toContain("Edge not found");

    const id = (await ws.createEdge({ sourceId: first, targetId: second, typeId: "causes" }))!;
    await expect(ws.updateEdge(id, {
      sourceId: first, targetId: second, typeId: "ghost", directed: true, properties: {},
    })).resolves.toBe(false);
    expect(ws.getState().alert?.message).toContain("Edge type not found");
    expect(edgesOf(ws)[0]?.typeId).toBe("causes");
  });

  it("custom type lifecycle: edit/delete, builtin protection, in-use deletion blocked", async () => {
    const { ws, first, second } = await workspaceWithNodes();
    const typeId = (await ws.createEdgeType({ name: "Debt", directedByDefault: true }))!;
    const edgeId = (await ws.createEdge({ sourceId: first, targetId: second, typeId }))!;

    await expect(ws.updateEdgeType("causes", { name: "Nope", directedByDefault: false })).resolves.toBe(false);
    await expect(ws.deleteEdgeType(typeId)).resolves.toBe(false);
    expect(ws.getState().alert?.message).toContain("still in use");

    await expect(ws.updateEdgeType(typeId, { name: "Owed Debt", directedByDefault: false })).resolves.toBe(true);
    expect(ws.getState().activeGraph?.edgeTypes.find((t) => t.id === typeId)).toMatchObject({
      name: "Owed Debt", directedByDefault: false,
    });
    // Existing Edge keeps its own directed flag.
    expect(edgesOf(ws).find((e) => e.id === edgeId)?.directed).toBe(true);
    expect(edgesOf(ws).find((e) => e.id === edgeId)?.typeId).toBe(typeId);

    await expect(ws.deleteEdge(edgeId)).resolves.toBe(true);
    await expect(ws.deleteEdgeType(typeId)).resolves.toBe(true);
    expect(ws.getState().activeGraph?.edgeTypes.map((t) => t.id)).not.toContain(typeId);

    // Undoing the type deletion restores the type (slice history).
    await ws.undoEdgeChange();
    expect(ws.getState().activeGraph?.edgeTypes.map((t) => t.id)).toContain(typeId);
  });

  it("Node undo that would orphan an Edge is refused with an explicit message, then succeeds after Edge undo", async () => {
    const { ws, store, first, second } = await workspaceWithNodes();
    const edgeId = (await ws.createEdge({ sourceId: first, targetId: second, typeId: "causes" }))!;

    // Undoing the second Node's creation would remove Maren under the Edge.
    await ws.undoNodeChange();
    expect(ws.getState().alert?.message).toContain(edgeId);
    expect(ws.getState().alert?.message).toContain("Undo the Edge change first");
    expect(ws.getState().activeGraph?.nodes.map((n) => n.id)).toContain(second);
    expect(edgesOf(ws).map((e) => e.id)).toContain(edgeId);
    expect(ws.getState().canUndo).toBe(true);
    const persisted = await store.loadProject(ws.getState().activeProjectId!);
    expect(persisted?.nodes.map((n) => n.id)).toContain(second);
    expect(persisted?.edges.map((e) => e.id)).toContain(edgeId);

    // Undo the Edge change first; the Node undo then lands cleanly.
    await ws.undoEdgeChange();
    expect(edgesOf(ws)).toEqual([]);
    await ws.undoNodeChange();
    expect(ws.getState().activeGraph?.nodes.map((n) => n.id)).not.toContain(second);
    expect(ws.getState().activeGraph?.nodes.map((n) => n.id)).toContain(first);
    const persistedAfter = await store.loadProject(ws.getState().activeProjectId!);
    expect(persistedAfter?.edges).toEqual([]);
  });

  it("renaming a custom Edge type onto another type's name is rejected", async () => {
    const { ws } = await workspaceWithNodes();
    const typeId = (await ws.createEdgeType({ name: "Debt", directedByDefault: true }))!;
    await expect(ws.updateEdgeType(typeId, { name: "causes", directedByDefault: true })).resolves.toBe(false);
    expect(ws.getState().alert?.message).toContain("already exists");
    await expect(ws.updateEdgeType(typeId, { name: "  MENTIONS ", directedByDefault: true })).resolves.toBe(false);
    expect(ws.getState().activeGraph?.edgeTypes.find((t) => t.id === typeId)?.name).toBe("Debt");
  });

  it("creates a Unicode-named custom Edge type and an Edge using it", async () => {
    const { ws, first, second } = await workspaceWithNodes();
    const typeId = await ws.createEdgeType({ name: "敌对", directedByDefault: false });
    expect(typeId).toBeTruthy();
    expect(ws.getState().activeGraph?.edgeTypes.find((t) => t.id === typeId)).toMatchObject({
      name: "敌对", directedByDefault: false, builtin: false,
    });
    const edgeId = await ws.createEdge({ sourceId: first, targetId: second, typeId: typeId! });
    expect(edgeId).toBeTruthy();
    expect(edgesOf(ws)[0]).toMatchObject({ typeId, directed: false });
  });

  it("Edge edit with only property key order changed is a no-op", async () => {
    const { ws, first, second } = await workspaceWithNodes();
    const id = (await ws.createEdge({
      sourceId: first, targetId: second, typeId: "causes",
      properties: { a: 1, nested: { x: 1, y: 2 } },
    }))!;
    await expect(ws.updateEdge(id, {
      sourceId: first, targetId: second, typeId: "causes", directed: true,
      properties: { nested: { y: 2, x: 1 }, a: 1 },
    })).resolves.toBe(false);
    // Exactly one undo step exists (the create): one undo empties the graph.
    await ws.undoEdgeChange();
    expect(edgesOf(ws)).toEqual([]);
    expect(ws.getState().canUndoEdges).toBe(false);
  });

  it("no-op Edge edit returns false and does not push history", async () => {
    const { ws, first, second } = await workspaceWithNodes();
    const id = (await ws.createEdge({ sourceId: first, targetId: second, typeId: "causes" }))!;
    await expect(ws.updateEdge(id, {
      sourceId: first, targetId: second, typeId: "causes", directed: true, properties: {},
    })).resolves.toBe(false);
    // Exactly one undo step exists (the create): one undo empties the graph.
    await ws.undoEdgeChange();
    expect(edgesOf(ws)).toEqual([]);
    expect(ws.getState().canUndoEdges).toBe(false);
  });

  it("Edge history resets on project switch", async () => {
    const { ws, first, second } = await workspaceWithNodes();
    await ws.createEdge({ sourceId: first, targetId: second, typeId: "causes" });
    expect(ws.getState().canUndoEdges).toBe(true);
    const otherId = ws.getState().activeProjectId!;
    await ws.createProject("Second World");
    await ws.switchProject(otherId);
    expect(ws.getState().canUndoEdges).toBe(false);
    expect(edgesOf(ws)).toHaveLength(1);
  });

  it("self-loop Edge persists", async () => {
    const { ws, store, first } = await workspaceWithNodes();
    const id = await ws.createEdge({ sourceId: first, targetId: first, typeId: "mentions" });
    expect(id).toBeTruthy();
    const persisted = await store.loadProject(ws.getState().activeProjectId!);
    expect(persisted?.edges[0]).toMatchObject({ sourceId: first, targetId: first });
  });

  it("errors for every Edge operation when no Project is active, and undo/redo are no-ops", async () => {
    const { createWorkspace } = await loadModules();
    const ws = createWorkspace();
    await ws.init();
    const fields = { sourceId: "a", targetId: "b", typeId: "causes" };
    await expect(ws.createEdge(fields)).resolves.toBeNull();
    expect(ws.getState().alert?.message).toContain("No active project");
    await expect(ws.updateEdge("e1", { ...fields, directed: true, properties: {} })).resolves.toBe(false);
    expect(ws.getState().alert?.message).toContain("No active project");
    await expect(ws.deleteEdge("e1")).resolves.toBe(false);
    expect(ws.getState().alert?.message).toContain("No active project");
    await expect(ws.reverseEdge("e1")).resolves.toBe(false);
    expect(ws.getState().alert?.message).toContain("No active project");
    await expect(ws.createEdgeType({ name: "X", directedByDefault: true })).resolves.toBeNull();
    expect(ws.getState().alert?.message).toContain("No active project");
    await expect(ws.updateEdgeType("x", { name: "Y", directedByDefault: true })).resolves.toBe(false);
    expect(ws.getState().alert?.message).toContain("No active project");
    await expect(ws.deleteEdgeType("x")).resolves.toBe(false);
    expect(ws.getState().alert?.message).toContain("No active project");
    await ws.undoEdgeChange();
    await ws.redoEdgeChange();
    expect(ws.getState().activeGraph).toBeNull();
  });

  it("missing Edge/type and invalid type errors leave state untouched", async () => {
    const { ws, first, second } = await workspaceWithNodes();
    await expect(ws.deleteEdge("missing")).resolves.toBe(false);
    expect(ws.getState().alert?.message).toContain("Edge not found");
    await expect(ws.reverseEdge("missing")).resolves.toBe(false);
    expect(ws.getState().alert?.message).toContain("Edge not found");
    await expect(ws.updateEdgeType("ghost", { name: "Y", directedByDefault: true })).resolves.toBe(false);
    expect(ws.getState().alert?.message).toContain("Edge type not found");
    await expect(ws.deleteEdgeType("ghost")).resolves.toBe(false);
    expect(ws.getState().alert?.message).toContain("not found");
    await expect(ws.deleteEdgeType("causes")).resolves.toBe(false);
    expect(ws.getState().alert?.message).toContain("Built-in");
    await expect(ws.createEdgeType({ name: "Causes", directedByDefault: true })).resolves.toBeNull();
    expect(ws.getState().alert?.message).toContain("already exists");
    await expect(ws.createEdgeType({ name: "  ", directedByDefault: true })).resolves.toBeNull();
    expect(ws.getState().alert?.message).toContain("must not be empty");
    await expect(ws.createEdge({ sourceId: first, targetId: second, typeId: "ghost" })).resolves.toBeNull();
    expect(ws.getState().alert?.message).toContain("Edge type not found");
    await expect(ws.createEdge({ sourceId: first, targetId: "ghost", typeId: "causes" })).resolves.toBeNull();
    expect(ws.getState().alert?.message).toContain("not found");
    expect(edgesOf(ws)).toEqual([]);
    expect(ws.getState().canUndoEdges).toBe(false);

    const typeId = (await ws.createEdgeType({ name: "Debt", directedByDefault: true }))!;
    await expect(ws.updateEdgeType(typeId, { name: "", directedByDefault: true })).resolves.toBe(false);
    expect(ws.getState().alert?.message).toContain("must not be empty");
    // No-op type edit: same name/default.
    await expect(ws.updateEdgeType(typeId, { name: "Debt", directedByDefault: true })).resolves.toBe(false);
  });

  it("reversing a self-loop is a no-op", async () => {
    const { ws, first } = await workspaceWithNodes();
    const id = (await ws.createEdge({ sourceId: first, targetId: first, typeId: "mentions" }))!;
    await expect(ws.reverseEdge(id)).resolves.toBe(false);
    expect(edgesOf(ws)).toHaveLength(1);
  });

  it("reports a save failure and leaves state and history untouched", async () => {
    const { ws, store, first, second } = await workspaceWithNodes();
    vi.spyOn(store, "saveProject").mockRejectedValueOnce(new Error("disk full"));
    await expect(
      ws.createEdge({ sourceId: first, targetId: second, typeId: "causes" }),
    ).resolves.toBeNull();
    expect(ws.getState().alert?.message).toContain("could not be saved");
    expect(edgesOf(ws)).toEqual([]);
    expect(ws.getState().canUndoEdges).toBe(false);
  });

  it("does not land a queued Edge commit in a newly switched Project", async () => {
    const { ws, store, first, second } = await workspaceWithNodes();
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

    const firstPending = ws.createEdge({ sourceId: first, targetId: second, typeId: "causes" });
    const queuedPending = ws.createEdge({ sourceId: second, targetId: first, typeId: "precedes" });
    await ws.switchProject(secondProjectId);
    releaseSave();

    expect(await firstPending).toBeTruthy();
    expect(await queuedPending).toBeNull();
    expect(ws.getState().activeGraph?.edges).toEqual([]);
    expect((await store.loadProject(secondProjectId))?.edges).toEqual([]);
    expect((await store.loadProject(firstProjectId))?.edges).toHaveLength(1);
  });

  it("editing or reversing one Edge leaves sibling Edges unchanged", async () => {
    const { ws, first, second } = await workspaceWithNodes();
    const keep = (await ws.createEdge({ sourceId: first, targetId: second, typeId: "causes" }))!;
    const change = (await ws.createEdge({ sourceId: second, targetId: first, typeId: "mentions" }))!;

    await expect(ws.updateEdge(change, {
      sourceId: second, targetId: first, typeId: "precedes", directed: true, properties: {},
    })).resolves.toBe(true);
    expect(edgesOf(ws).find((e) => e.id === keep)).toMatchObject({ typeId: "causes", directed: true });
    expect(edgesOf(ws).find((e) => e.id === change)).toMatchObject({ typeId: "precedes" });

    await expect(ws.reverseEdge(change)).resolves.toBe(true);
    expect(edgesOf(ws).find((e) => e.id === keep)).toMatchObject({ sourceId: first, targetId: second });
    expect(edgesOf(ws).find((e) => e.id === change)).toMatchObject({ sourceId: first, targetId: second });
  });

  it("save failures for Node and Edge-type creation return null/false cleanly", async () => {
    const { ws, store } = await workspaceWithNodes();
    vi.spyOn(store, "saveProject").mockRejectedValueOnce(new Error("disk full"));
    await expect(ws.createNode({ title: "Doomed" })).resolves.toBeNull();
    expect(ws.getState().alert?.message).toContain("could not be saved");

    vi.spyOn(store, "saveProject").mockRejectedValueOnce(new Error("disk full"));
    await expect(
      ws.createEdgeType({ name: "Debt", directedByDefault: true }),
    ).resolves.toBeNull();
    expect(ws.getState().alert?.message).toContain("could not be saved");
    expect(ws.getState().activeGraph?.edgeTypes.map((t) => t.id)).not.toContain("debt");
  });

  it("surfaces the fallback message when import failures are not Error objects", async () => {
    const { ws, store } = await workspaceWithNodes();
    const graph = ws.getState().activeGraph!;
    const text = JSON.stringify({
      format: "node-graph/project", formatVersion: 1,
      exportedAt: "2026-01-01T00:00:00.000Z", graph,
    });

    // Direct import path (no collision): store throws a non-Error.
    const freshGraph = {
      ...graph,
      project: { ...graph.project, id: "brand-new-project" },
    };
    vi.spyOn(store, "importProject").mockRejectedValueOnce("boom");
    await ws.importJsonText(JSON.stringify({
      format: "node-graph/project", formatVersion: 1,
      exportedAt: "2026-01-01T00:00:00.000Z", graph: freshGraph,
    }));
    expect(ws.getState().alert?.message).toBe("Import failed: Invalid project file.");

    // Confirm-import path (collision sets pendingImport first).
    vi.restoreAllMocks();
    await ws.importJsonText(text);
    expect(ws.getState().pendingImport).not.toBeNull();
    vi.spyOn(store, "importProject").mockRejectedValueOnce("boom");
    await ws.confirmImport();
    expect(ws.getState().alert?.message).toBe("Import failed: Invalid project file.");
    expect(ws.getState().pendingImport).toBeNull();
  });

  it("Node undo that would orphan an Edge is refused until the Edge change is undone first", async () => {
    const { ws, store, first, second } = await workspaceWithNodes();
    await ws.createEdge({ sourceId: first, targetId: second, typeId: "causes" });

    // Undoing the second Node's creation would orphan the Edge: refused
    // with an explicit message, nothing changes.
    await ws.undoNodeChange();
    expect(ws.getState().alert?.message).toContain("Undo the Edge change first");
    expect(ws.getState().activeGraph?.nodes).toHaveLength(2);
    expect(edgesOf(ws)).toHaveLength(1);

    // Undo the Edge creation first, then the Node undo lands.
    await ws.undoEdgeChange();
    expect(edgesOf(ws)).toEqual([]);
    await ws.undoNodeChange();
    expect(ws.getState().activeGraph?.nodes).toHaveLength(1);

    // Symmetric guard: redoing the Edge create is fine (Node restored by
    // redo), but undoing the Edge creation while the Node is gone via a
    // second removal path is blocked in queuedCommitEdgeChange. Restore the
    // Node, delete the Edge through history, remove the Node again via
    // undo, then try to undo the Edge deletion (restores the Edge).
    await ws.redoNodeChange();
    expect(ws.getState().activeGraph?.nodes).toHaveLength(2);
    await ws.redoEdgeChange();
    expect(edgesOf(ws)).toHaveLength(1);
    await ws.deleteEdge(edgesOf(ws)[0].id);
    await ws.undoNodeChange();
    expect(ws.getState().activeGraph?.nodes).toHaveLength(1);
    await ws.undoEdgeChange();
    expect(ws.getState().alert?.message).toContain("Edge change blocked");
    // The missing Node was removed by Node Undo, so it sits in the redo
    // stack: the instruction must say Redo, not Undo.
    expect(ws.getState().alert?.message).toContain("Redo the Node change first");
    expect(edgesOf(ws)).toEqual([]);

    // Redoing the Node change restores Maren; the same Edge undo then lands.
    await ws.redoNodeChange();
    expect(ws.getState().activeGraph?.nodes).toHaveLength(2);
    await ws.undoEdgeChange();
    expect(edgesOf(ws)).toHaveLength(1);

    await ws.deleteEdge(edgesOf(ws)[0].id);
    const persisted = await store.loadProject(ws.getState().activeProjectId!);
    expect(persisted?.edges).toEqual([]);
  });

  it("blocked Edge undo says the entry cannot be applied when Node redo is no longer available", async () => {
    const { ws, first, second } = await workspaceWithNodes();
    const edgeId = (await ws.createEdge({ sourceId: first, targetId: second, typeId: "causes" }))!;
    await ws.deleteEdge(edgeId);
    await ws.undoNodeChange();
    expect(ws.getState().activeGraph?.nodes).toHaveLength(1);

    // Creating a new Node clears the Node redo entry that would restore
    // the second Node, so the blocked Edge entry can no longer apply.
    await ws.createNode({ title: "Replacement" });
    await ws.undoEdgeChange();
    expect(ws.getState().alert?.message).toContain("Edge change blocked");
    expect(ws.getState().alert?.message).toContain("Restore the missing Node first");
    expect(ws.getState().alert?.message).toContain("cannot be applied");
    expect(edgesOf(ws)).toEqual([]);
  });

  it("pending-confirmation guards are no-ops when nothing is pending", async () => {
    const { ws } = await workspaceWithNodes();
    const before = ws.getState().activeGraph;
    await ws.confirmDelete();
    ws.cancelDelete();
    ws.cancelImport();
    await ws.confirmImport();
    expect(ws.getState().activeGraph).toBe(before);
    // First dismiss clears the status alert; the second is a no-op.
    ws.dismissAlert();
    expect(ws.getState().alert).toBeNull();
    ws.dismissAlert();
    expect(ws.getState().alert).toBeNull();
  });

  it("queued Edge operations behind a gated save do not land after a project switch", async () => {
    const { ws, store, first, second } = await workspaceWithNodes();
    const firstProjectId = ws.getState().activeProjectId!;
    const typeId = (await ws.createEdgeType({ name: "Debt", directedByDefault: true }))!;
    const edgeId = (await ws.createEdge({ sourceId: first, targetId: second, typeId: "causes" }))!;
    await ws.createProject("Second World");
    const secondProjectId = ws.getState().activeProjectId!;

    const realSave = store.saveProject;
    async function runStalePhase(op: () => Promise<unknown>): Promise<unknown> {
      await ws.switchProject(firstProjectId);
      let releaseSave!: () => void;
      const gate = new Promise<void>((resolve) => {
        releaseSave = resolve;
      });
      vi.spyOn(store, "saveProject").mockImplementationOnce(async (g) => {
        await gate;
        return realSave(g);
      });
      const gatePending = ws.createNode({ title: "Gate Node" });
      const opPending = op();
      await ws.switchProject(secondProjectId);
      releaseSave();
      await gatePending;
      return opPending;
    }

    await expect(runStalePhase(() => ws.updateEdge(edgeId, {
      sourceId: first, targetId: second, typeId: "precedes", directed: true, properties: {},
    }))).resolves.toBe(false);
    await expect(runStalePhase(() => ws.deleteEdge(edgeId))).resolves.toBe(false);
    await expect(runStalePhase(() => ws.reverseEdge(edgeId))).resolves.toBe(false);
    await expect(runStalePhase(() =>
      ws.createEdgeType({ name: "Queued Type", directedByDefault: true }),
    )).resolves.toBeNull();
    await expect(runStalePhase(() =>
      ws.updateEdgeType(typeId, { name: "Changed", directedByDefault: false }),
    )).resolves.toBe(false);
    await expect(runStalePhase(() => ws.deleteEdgeType(typeId))).resolves.toBe(false);

    // Undo queued behind the gate: needs a fresh history entry on the
    // first Project (switching resets history).
    await ws.switchProject(firstProjectId);
    await ws.createEdge({ sourceId: second, targetId: first, typeId: "mentions" });
    await expect(runStalePhase(() => ws.undoEdgeChange())).resolves.toBeUndefined();

    // Redo queued behind the gate: build a redo entry first.
    await ws.switchProject(firstProjectId);
    const redoEdgeId = (await ws.createEdge({ sourceId: first, targetId: first, typeId: "opposes" }))!;
    await ws.deleteEdge(redoEdgeId);
    await ws.undoEdgeChange();
    await expect(runStalePhase(() => ws.redoEdgeChange())).resolves.toBeUndefined();

    // Nothing landed in the second Project; first Project is untouched by
    // the queued operations (only Gate Nodes added).
    expect((await store.loadProject(secondProjectId))?.edges).toEqual([]);
    const persistedFirst = await store.loadProject(firstProjectId);
    expect(persistedFirst?.edges.map((e) => e.id)).toContain(edgeId);
    expect(persistedFirst?.edgeTypes.map((t) => t.id)).toContain("debt");
    expect(persistedFirst?.edgeTypes.find((t) => t.id === "debt")?.name).toBe("Debt");
  });
});
