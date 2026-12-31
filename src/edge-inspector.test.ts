// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { SEEDED_EDGE_TYPES } from "./contracts";
import type { ProjectGraph } from "./contracts";
import { createEdgeInspector } from "./edge-inspector";

function makeGraph(): ProjectGraph {
  return {
    project: {
      id: "p1",
      name: "Test World",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    },
    nodes: [
      {
        id: "n1",
        projectId: "p1",
        title: "Aria",
        presetType: "character",
        properties: {},
        tags: [],
        status: "canon",
        bodyMarkdown: "",
        x: 0,
        y: 0,
      },
      {
        id: "n2",
        projectId: "p1",
        title: "Maren",
        presetType: null,
        properties: {},
        tags: [],
        status: "draft",
        bodyMarkdown: "",
        x: 10,
        y: 0,
      },
    ],
    edges: [],
    edgeTypes: [...SEEDED_EDGE_TYPES],
    frames: [],
  };
}

describe("createEdgeInspector", () => {
  it("marks the form dirty on input so a same-selection sync preserves edits", () => {
    const inspector = createEdgeInspector();
    document.body.append(inspector.element);
    const graph = makeGraph();
    inspector.sync(graph, { kind: "node", id: "n1" });

    const nameInput = inspector.element.querySelector<HTMLInputElement>("#edge-type-name")!;
    nameInput.value = "typed";
    nameInput.dispatchEvent(new Event("input", { bubbles: true }));

    inspector.sync(graph, { kind: "node", id: "n1" });
    expect(inspector.element.querySelector<HTMLInputElement>("#edge-type-name")!.value).toBe(
      "typed",
    );
  });

  it("preserves anchors and bend when saving an edited edge", async () => {
    const onSaveEdge = vi.fn(async () => true);
    const inspector = createEdgeInspector({ onSaveEdge });
    document.body.append(inspector.element);
    const graph = makeGraph();
    graph.edges = [
      {
        id: "e1",
        projectId: "p1",
        sourceId: "n1",
        targetId: "n2",
        typeId: "causes",
        directed: true,
        properties: {},
        sourceAnchor: { side: "right", t: 0.25 },
        targetAnchor: { side: "left", t: 0.75 },
        bend: 0.4,
      },
    ];

    inspector.sync(graph, { kind: "edge", id: "e1" });
    inspector.element.querySelector<HTMLButtonElement>(".outline-save-edge")!.click();

    await vi.waitFor(() => expect(onSaveEdge).toHaveBeenCalled());
    expect(onSaveEdge).toHaveBeenCalledWith(
      "e1",
      expect.objectContaining({
        sourceAnchor: { side: "right", t: 0.25 },
        targetAnchor: { side: "left", t: 0.75 },
        bend: 0.4,
      }),
    );
  });

  it("covers type-change fallback, property collection, and no-op action guards", async () => {
    const onCreateEdge = vi.fn(async () => null);
    const onSaveEdge = vi.fn(async () => false);
    const onDeleteEdge = vi.fn();
    const onReverseEdge = vi.fn();
    const onCreateEdgeType = vi.fn(async () => null);
    const onSaveEdgeType = vi.fn();
    const onDeleteEdgeType = vi.fn();
    const inspector = createEdgeInspector({
      onCreateEdge,
      onSaveEdge,
      onDeleteEdge,
      onReverseEdge,
      onCreateEdgeType,
      onSaveEdgeType,
      onDeleteEdgeType,
    });
    document.body.append(inspector.element);

    const graph = makeGraph();
    // Start in create mode for a node.
    inspector.sync(graph, { kind: "node", id: "n1" });

    // Type change to unknown value hits the "type not found" branch (no reset).
    const typeSelect = inspector.element.querySelector<HTMLSelectElement>("#edge-type")!;
    const directed = inspector.element.querySelector<HTMLInputElement>("#edge-directed")!;
    directed.checked = false;
    typeSelect.value = "missing-type";
    typeSelect.dispatchEvent(new Event("change", { bubbles: true }));
    expect(directed.checked).toBe(false);

    // Add a property row and also leave a blank-key row to hit continue branch.
    inspector.element.querySelector<HTMLButtonElement>(".outline-add-edge-property")!.click();
    inspector.element.querySelector<HTMLButtonElement>(".outline-add-edge-property")!.click();
    inspector.element.querySelector<HTMLButtonElement>(".outline-add-edge-property")!.click();
    const rows = inspector.element.querySelectorAll<HTMLElement>(".edge-property-row");
    (rows[0].querySelector(".property-key") as HTMLInputElement).value = "weight";
    (rows[0].querySelector(".property-value") as HTMLInputElement).value = "3";
    (rows[1].querySelector(".property-key") as HTMLInputElement).value = "  ";
    (rows[1].querySelector(".property-value") as HTMLInputElement).value = "ignored";
    // Remove third row to cover remove handler.
    (rows[2].querySelector(".edge-property-remove") as HTMLButtonElement).click();

    // createEdge returns null -> dirty stays true (else branch).
    inspector.element.querySelector<HTMLButtonElement>(".outline-create-edge")!.click();
    await vi.waitFor(() => expect(onCreateEdge).toHaveBeenCalled());
    expect((onCreateEdge.mock.calls as unknown[][])[0][0]).toMatchObject({
      properties: { weight: 3 },
    });

    // save/delete/reverse while no edge selected are no-ops.
    inspector.element.querySelector<HTMLButtonElement>(".outline-save-edge")!.click();
    inspector.element.querySelector<HTMLButtonElement>(".outline-delete-edge")!.click();
    inspector.element.querySelector<HTMLButtonElement>(".outline-reverse-edge")!.click();
    expect(onSaveEdge).not.toHaveBeenCalled();
    expect(onDeleteEdge).not.toHaveBeenCalled();
    expect(onReverseEdge).not.toHaveBeenCalled();

    // createEdgeType returns falsy -> inputs are not cleared.
    const newTypeName = inspector.element.querySelector<HTMLInputElement>("#edge-type-name")!;
    const newTypeDirected = inspector.element.querySelector<HTMLInputElement>("#edge-type-directed-default")!;
    newTypeName.value = "Temp";
    newTypeDirected.checked = true;
    inspector.element.querySelector<HTMLButtonElement>(".outline-create-edge-type")!.click();
    await vi.waitFor(() => expect(onCreateEdgeType).toHaveBeenCalled());
    expect(newTypeName.value).toBe("Temp");
    expect(newTypeDirected.checked).toBe(true);

    // No custom type selected => save/delete type handlers return early.
    const editTypeSelect = inspector.element.querySelector<HTMLSelectElement>("#edge-type-edit-select")!;
    editTypeSelect.value = "";
    editTypeSelect.dispatchEvent(new Event("change", { bubbles: true }));
    const saveTypeBtn = inspector.element.querySelector<HTMLButtonElement>(".outline-save-edge-type")!;
    const deleteTypeBtn = inspector.element.querySelector<HTMLButtonElement>(".outline-delete-edge-type")!;
    saveTypeBtn.disabled = false;
    deleteTypeBtn.disabled = false;
    saveTypeBtn.click();
    deleteTypeBtn.click();
    expect(onSaveEdgeType).not.toHaveBeenCalled();
    expect(onDeleteEdgeType).not.toHaveBeenCalled();
  });

  it("covers create-mode fallbacks with empty graph and create/save result branches", async () => {
    const onCreateEdge = vi.fn()
      .mockResolvedValueOnce("e-new")
      .mockResolvedValueOnce(undefined);
    const onSelect = vi.fn();
    const onSaveEdge = vi.fn(async () => true);
    const inspector = createEdgeInspector({ onCreateEdge, onSelect, onSaveEdge });
    document.body.append(inspector.element);

    const emptyGraph: ProjectGraph = {
      project: {
        id: "p1",
        name: "Empty",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
      nodes: [],
      edges: [],
      edgeTypes: [],
      frames: [],
    };

    // Create mode with no nodes/types exercises fallback defaults.
    inspector.sync(emptyGraph, { kind: "node", id: "ghost" });
    expect((inspector.element.querySelector<HTMLSelectElement>("#edge-source")!).value).toBe("");
    expect((inspector.element.querySelector<HTMLSelectElement>("#edge-target")!).value).toBe("");
    expect((inspector.element.querySelector<HTMLSelectElement>("#edge-type")!).value).toBe("");

    // First create returns an id => selects new edge.
    inspector.element.querySelector<HTMLButtonElement>(".outline-create-edge")!.click();
    await vi.waitFor(() => expect(onSelect).toHaveBeenCalledWith({ kind: "edge", id: "e-new" }));

    // Second create returns undefined => dirty cleared when no new edits.
    inspector.sync(emptyGraph, { kind: "node", id: "ghost" });
    inspector.element.querySelector<HTMLButtonElement>(".outline-create-edge")!.click();
    await vi.waitFor(() => expect(onCreateEdge).toHaveBeenCalledTimes(2));

    // Save path: sync an actual edge, save succeeds.
    const graph = makeGraph();
    graph.edges = [{
      id: "e1",
      projectId: "p1",
      sourceId: "n1",
      targetId: "n2",
      typeId: "causes",
      directed: true,
      properties: { note: "hi" },
    }];
    inspector.sync(graph, { kind: "edge", id: "e1" });
    // edit then save to exercise dirty-vs-editSeq logic
    const target = inspector.element.querySelector<HTMLSelectElement>("#edge-target")!;
    target.value = "n1";
    target.dispatchEvent(new Event("change", { bubbles: true }));
    inspector.element.querySelector<HTMLButtonElement>(".outline-save-edge")!.click();
    await vi.waitFor(() => expect(onSaveEdge).toHaveBeenCalled());
    expect((onSaveEdge.mock.calls as unknown[][])[0][0]).toBe("e1");
  });

  it("covers custom type edit/delete success paths and reverse/delete edge actions", async () => {
    const onSaveEdgeType = vi.fn(async () => true);
    const onDeleteEdgeType = vi.fn(async () => true);
    const onDeleteEdge = vi.fn(async () => true);
    const onReverseEdge = vi.fn(async () => true);
    const inspector = createEdgeInspector({ onSaveEdgeType, onDeleteEdgeType, onDeleteEdge, onReverseEdge });
    document.body.append(inspector.element);

    const graph = makeGraph();
    graph.edgeTypes = [
      ...graph.edgeTypes,
      { id: "custom-1", name: "Mentors", directedByDefault: true, builtin: false },
    ];
    graph.edges = [{
      id: "e1",
      projectId: "p1",
      sourceId: "n1",
      targetId: "n2",
      typeId: "custom-1",
      directed: true,
      properties: {},
    }];

    inspector.sync(graph, { kind: "edge", id: "e1" });

    // Edit-select change loads the custom type.
    const editSelect = inspector.element.querySelector<HTMLSelectElement>("#edge-type-edit-select")!;
    editSelect.value = "custom-1";
    editSelect.dispatchEvent(new Event("change", { bubbles: true }));
    const editName = inspector.element.querySelector<HTMLInputElement>("#edge-type-edit-name")!;
    expect(editName.value).toBe("Mentors");

    editName.value = "Mentored";
    inspector.element.querySelector<HTMLButtonElement>(".outline-save-edge-type")!.click();
    await vi.waitFor(() => expect(onSaveEdgeType).toHaveBeenCalledWith("custom-1", { name: "Mentored", directedByDefault: true }));

    inspector.element.querySelector<HTMLButtonElement>(".outline-delete-edge-type")!.click();
    await vi.waitFor(() => expect(onDeleteEdgeType).toHaveBeenCalledWith("custom-1"));

    // delete/reverse edge actions with a selected edge.
    inspector.element.querySelector<HTMLButtonElement>(".outline-reverse-edge")!.click();
    inspector.element.querySelector<HTMLButtonElement>(".outline-delete-edge")!.click();
    await vi.waitFor(() => expect(onReverseEdge).toHaveBeenCalledWith("e1"));
    await vi.waitFor(() => expect(onDeleteEdge).toHaveBeenCalledWith("e1"));
  });

  it("covers create-mode with node but no edge types and missing value input fallback", async () => {
    const onCreateEdge = vi.fn(async () => "e2");
    const inspector = createEdgeInspector({ onCreateEdge });
    document.body.append(inspector.element);

    const graph = makeGraph();
    graph.edgeTypes = [];
    // Node exists so create-mode is allowed; missing edge types hit fallbacks.
    inspector.sync(graph, { kind: "node", id: "n1" });
    expect((inspector.element.querySelector<HTMLSelectElement>("#edge-type")!).value).toBe("");
    expect((inspector.element.querySelector<HTMLInputElement>("#edge-directed")!).checked).toBe(false);

    // Key exists but value input missing -> rawValue fallback.
    inspector.element.querySelector<HTMLButtonElement>(".outline-add-edge-property")!.click();
    const row = inspector.element.querySelector<HTMLElement>(".edge-property-row")!;
    (row.querySelector(".property-key") as HTMLInputElement).value = "k";
    row.querySelector(".property-value")!.remove();
    inspector.element.querySelector<HTMLButtonElement>(".outline-create-edge")!.click();
    await vi.waitFor(() => expect(onCreateEdge).toHaveBeenCalled());
    const firstCall = (onCreateEdge.mock.calls[0] as unknown[])[0] as { properties: Record<string, unknown> };
    expect(firstCall.properties).toEqual({ k: "" });
  });

  it("covers property-row key fallback when key input is missing", async () => {
    const onCreateEdge = vi.fn(async () => "e3");
    const inspector = createEdgeInspector({ onCreateEdge });
    document.body.append(inspector.element);

    const graph = makeGraph();
    inspector.sync(graph, { kind: "node", id: "n1" });
    inspector.element.querySelector<HTMLButtonElement>(".outline-add-edge-property")!.click();
    const row = inspector.element.querySelector<HTMLElement>(".edge-property-row")!;
    row.querySelector(".property-key")!.remove();
    inspector.element.querySelector<HTMLButtonElement>(".outline-create-edge")!.click();
    await vi.waitFor(() => expect(onCreateEdge).toHaveBeenCalled());
    const payload = (onCreateEdge.mock.calls[0] as unknown[])[0] as { properties: Record<string, unknown> };
    expect(payload.properties).toEqual({});
  });
});
