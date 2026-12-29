// @vitest-environment happy-dom
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { GraphEdge } from "./contracts";
import { editableFieldsOf, type NodeEditFields } from "./nodes";
import { MENTIONS_EDGE_TYPE_ID } from "./wiki-links";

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

async function workspaceWithNodes() {
  const { createWorkspace } = await import("./workspace");
  const store = await import("./store");
  const ws = createWorkspace();
  await ws.init();
  await ws.createProject("Wiki World");
  const aria = (await ws.createNode({ title: "Aria" }))!;
  const maren = (await ws.createNode({ title: "Maren" }))!;
  const porto = (await ws.createNode({ title: "Porto" }))!;
  return { ws, store, aria, maren, porto };
}

function fieldsOf(ws: Awaited<ReturnType<typeof workspaceWithNodes>>["ws"], id: string): NodeEditFields {
  return editableFieldsOf(ws.getState().activeGraph!.nodes.find((node) => node.id === id)!);
}

function edgesOf(ws: Awaited<ReturnType<typeof workspaceWithNodes>>["ws"]): GraphEdge[] {
  return ws.getState().activeGraph!.edges;
}

describe("workspace wiki-links integration", () => {
  beforeEach(async () => {
    await resetDb();
    vi.resetModules();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it("saves prose, resolved mentions Edges, and state in one undoable command", async () => {
    const { ws, store, aria, maren, porto } = await workspaceWithNodes();
    const graphBefore = ws.getState().activeGraph!;
    const saveSpy = vi.spyOn(store, "saveProject");
    const listener = vi.fn();
    ws.subscribe(listener);

    const saved = await ws.updateNode(aria, {
      ...fieldsOf(ws, aria),
      bodyMarkdown: "[[Maren]] met [[Porto]] near [[Aria]].",
    });
    expect(saved).toBe(true);
    expect(saveSpy).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledTimes(1);

    const state = ws.getState();
    expect(state.activeGraph!.nodes.find((node) => node.id === aria)?.bodyMarkdown).toBe(
      "[[Maren]] met [[Porto]] near [[Aria]].",
    );
    expect(state.activeGraph!.nodes).toHaveLength(3);
    expect(state.canUndo).toBe(true);
    expect(state.canUndoEdges).toBe(true);
    expect(state.activeGraph!.edgeTypes).toEqual(graphBefore.edgeTypes);
    expect(state.activeGraph!.frames).toEqual(graphBefore.frames);
    expect(edgesOf(ws).map((edge) => [edge.sourceId, edge.targetId, edge.typeId])).toEqual([
      [aria, maren, MENTIONS_EDGE_TYPE_ID],
      [aria, porto, MENTIONS_EDGE_TYPE_ID],
    ]);
    expect(edgesOf(ws).every((edge) => edge.directed)).toBe(true);
    expect(await store.loadProject(state.activeProjectId!)).toEqual(state.activeGraph);

    // One Edge history entry covers both new mentions Edges.
    await ws.undoEdgeChange();
    expect(edgesOf(ws)).toEqual([]);
    expect(ws.getState().activeGraph!.nodes.find((node) => node.id === aria)?.bodyMarkdown).toBe(
      "[[Maren]] met [[Porto]] near [[Aria]].",
    );
    await ws.redoEdgeChange();
    expect(edgesOf(ws)).toHaveLength(2);

    // One Node history entry covers the body edit.
    await ws.undoNodeChange();
    expect(ws.getState().activeGraph!.nodes.find((node) => node.id === aria)?.bodyMarkdown).toBe("");
  });

  it("refuses unresolved links without explicit confirmation, then creates confirmed Nodes and Edges", async () => {
    const { ws, store, aria, maren } = await workspaceWithNodes();
    const body = "[[Maren]] and [[New Place]] and [[Another]]";

    expect(await ws.updateNode(aria, { ...fieldsOf(ws, aria), bodyMarkdown: body })).toBe(false);
    expect(ws.getState().alert?.kind).toBe("error");
    expect(ws.getState().alert?.message).toContain("New Place");
    expect(ws.getState().alert?.message).toContain("Another");
    expect(ws.getState().alert?.message).toContain("Confirm");
    expect(ws.getState().activeGraph!.nodes).toHaveLength(3);
    expect(edgesOf(ws)).toEqual([]);
    expect(await store.loadProject(ws.getState().activeProjectId!)).toEqual(ws.getState().activeGraph);

    // Partial confirmation is still refused.
    expect(
      await ws.updateNode(aria, { ...fieldsOf(ws, aria), bodyMarkdown: body }, ["New Place"]),
    ).toBe(false);
    expect(ws.getState().alert?.message).toContain("Another");
    expect(ws.getState().activeGraph!.nodes).toHaveLength(3);

    expect(
      await ws.updateNode(
        aria,
        { ...fieldsOf(ws, aria), bodyMarkdown: body },
        ["New Place", "Another"],
      ),
    ).toBe(true);
    const state = ws.getState();
    const created = state.activeGraph!.nodes.filter(
      (node) => node.title === "New Place" || node.title === "Another",
    );
    expect(created).toHaveLength(2);
    expect(created.every((node) => node.projectId === state.activeProjectId && node.status === "draft")).toBe(true);
    expect(edgesOf(ws).map((edge) => edge.targetId)).toEqual([
      maren,
      created.find((node) => node.title === "New Place")!.id,
      created.find((node) => node.title === "Another")!.id,
    ]);
    expect(edgesOf(ws).every((edge) => edge.typeId === MENTIONS_EDGE_TYPE_ID)).toBe(true);
    expect(created.map((node) => ({ x: node.x, y: node.y }))).toEqual([
      { x: 72, y: 72 },
      { x: 96, y: 96 },
    ]);
    expect(await store.loadProject(state.activeProjectId!)).toEqual(state.activeGraph);
  });

  it("keeps author-edited mentions Edges and never deletes Edges when link text is removed", async () => {
    const { ws, store, aria, maren, porto } = await workspaceWithNodes();
    await ws.updateNode(aria, { ...fieldsOf(ws, aria), bodyMarkdown: "[[Maren]]" });
    const mentionsId = edgesOf(ws)[0].id;
    expect(await ws.updateEdge(mentionsId, {
      sourceId: aria,
      targetId: maren,
      typeId: MENTIONS_EDGE_TYPE_ID,
      directed: false,
      properties: { strength: "strong" },
    })).toBe(true);
    const authored = edgesOf(ws)[0];

    // Repeated links do not duplicate the existing mentions Edge or alter it.
    await ws.updateNode(aria, {
      ...fieldsOf(ws, aria),
      bodyMarkdown: "[[Maren]] and [[Maren]]",
    });
    expect(edgesOf(ws)).toEqual([authored]);

    // Removing the link text is a no-op on Edges; adding a new link only adds its Edge.
    await ws.updateNode(aria, { ...fieldsOf(ws, aria), bodyMarkdown: "[[Porto]]" });
    expect(edgesOf(ws)[0]).toEqual(authored);
    expect(edgesOf(ws)).toHaveLength(2);
    expect(edgesOf(ws)[1]).toMatchObject({
      sourceId: aria,
      targetId: porto,
      typeId: MENTIONS_EDGE_TYPE_ID,
    });
    expect(await store.loadProject(ws.getState().activeProjectId!)).toEqual(ws.getState().activeGraph);

    // The link-removal save pushed no Edge history: undoing the Porto Edge
    // creation then the authored edit leaves the original mentions Edge intact.
    await ws.undoEdgeChange();
    expect(edgesOf(ws).map((edge) => edge.targetId)).toEqual([maren]);
    expect(edgesOf(ws)[0]).toEqual(authored);
    await ws.undoEdgeChange();
    expect(edgesOf(ws)).toHaveLength(1);
    expect(edgesOf(ws)[0]).toMatchObject({ directed: true, properties: {} });
  });

  it("surfaces an explicit error when the mentions Edge type is unavailable", async () => {
    const { ws, store, aria } = await workspaceWithNodes();
    const graph = ws.getState().activeGraph!;
    const projectId = graph.project.id;
    await store.saveProject({
      ...graph,
      edgeTypes: graph.edgeTypes.filter((type) => type.id !== MENTIONS_EDGE_TYPE_ID),
      edges: graph.edges.filter((edge) => edge.typeId !== MENTIONS_EDGE_TYPE_ID),
    });
    await ws.switchProject(projectId);

    expect(
      await ws.updateNode(aria, { ...fieldsOf(ws, aria), bodyMarkdown: "[[Maren]]" }),
    ).toBe(false);
    expect(ws.getState().alert?.message).toContain("Edge type not found: mentions");
    expect(ws.getState().activeGraph!.edgeTypes.map((type) => type.id)).not.toContain(
      MENTIONS_EDGE_TYPE_ID,
    );
  });

  it("refuses unchanged unresolved imported body and names titles before no-op", async () => {
    const { ws, store, aria } = await workspaceWithNodes();
    const graph = ws.getState().activeGraph!;
    await store.saveProject({
      ...graph,
      nodes: graph.nodes.map((node) =>
        node.id === aria ? { ...node, bodyMarkdown: "[[Ghost]]" } : node,
      ),
    });
    await ws.switchProject(graph.project.id);

    expect(await ws.updateNode(aria, fieldsOf(ws, aria))).toBe(false);
    expect(ws.getState().alert?.kind).toBe("error");
    expect(ws.getState().alert?.message).toContain("Ghost");
    expect(ws.getState().alert?.message).toContain("Confirm");
    expect(edgesOf(ws)).toEqual([]);
    expect(ws.getState().canUndo).toBe(false);
  });

  it("recreates a missing mentions Edge on no-op field save without pushing node history", async () => {
    const { ws, store, aria, maren } = await workspaceWithNodes();
    expect(await ws.updateNode(aria, { ...fieldsOf(ws, aria), bodyMarkdown: "[[Maren]]" })).toBe(
      true,
    );
    await ws.undoEdgeChange(); // remove mentions edge; body remains
    expect(edgesOf(ws)).toEqual([]);
    expect(ws.getState().canUndo).toBe(true);

    const nodeHistoryBefore = ws.getState().canUndo;
    expect(await ws.updateNode(aria, fieldsOf(ws, aria))).toBe(true);
    expect(edgesOf(ws).map((edge) => [edge.sourceId, edge.targetId, edge.typeId])).toEqual([
      [aria, maren, MENTIONS_EDGE_TYPE_ID],
    ]);
    expect(ws.getState().canUndoEdges).toBe(true);
    // No new node-history entry: undo still goes to the original body edit.
    expect(ws.getState().canUndo).toBe(nodeHistoryBefore);
    await ws.undoEdgeChange();
    expect(edgesOf(ws)).toEqual([]);
    expect(await store.loadProject(ws.getState().activeProjectId!)).toEqual(ws.getState().activeGraph);
  });
});
