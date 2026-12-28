// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { SEEDED_EDGE_TYPES } from "./contracts";
import type { ProjectGraph } from "./contracts";
import { createOutlineView } from "./outline";

function makeGraph(overrides: Partial<ProjectGraph> = {}): ProjectGraph {
  return {
    project: {
      id: "p1", name: "Test World",
      createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
    },
    nodes: [
      {
        id: "n1", projectId: "p1", title: "Aria", presetType: "character",
        properties: {}, tags: [], status: "canon", bodyMarkdown: "", x: 0, y: 0,
      },
      {
        id: "n2", projectId: "p1", title: "Maren", presetType: null,
        properties: {}, tags: [], status: "draft", bodyMarkdown: "", x: 10, y: 0,
      },
    ],
    edges: [
      {
        id: "e1", projectId: "p1", sourceId: "n1", targetId: "n2",
        typeId: "causes", directed: true, properties: { note: "sparks" },
      },
      {
        id: "e2", projectId: "p1", sourceId: "n2", targetId: "n1",
        typeId: "allied-with", directed: false, properties: {},
      },
    ],
    edgeTypes: [
      ...SEEDED_EDGE_TYPES,
      { id: "owes-debt", name: "owes debt", directedByDefault: true, builtin: false },
    ],
    frames: [],
    ...overrides,
  };
}

function edgeInspector(element: HTMLElement): HTMLElement {
  return element.querySelector<HTMLElement>(".edge-inspector")!;
}

function byId(box: HTMLElement, id: string): HTMLElement {
  return box.querySelector<HTMLElement>(`#${id}`)!;
}

function selectById(box: HTMLElement, id: string): HTMLSelectElement {
  return byId(box, id) as HTMLSelectElement;
}

function setSelect(box: HTMLElement, id: string, value: string): void {
  const select = selectById(box, id);
  select.value = value;
  select.dispatchEvent(new Event("change", { bubbles: true }));
}

function checked(box: HTMLElement, id: string): HTMLInputElement {
  return byId(box, id) as HTMLInputElement;
}

function button(box: HTMLElement, cls: string): HTMLButtonElement {
  return box.querySelector<HTMLButtonElement>(cls)!;
}

describe("Outline Edge inspector", () => {
  it("is hidden without a Node/Edge selection", () => {
    const view = createOutlineView();
    view.render(makeGraph(), null);
    expect(edgeInspector(view.element).hidden).toBe(true);
    view.render(makeGraph(), { kind: "edge", id: "missing" });
    expect(edgeInspector(view.element).hidden).toBe(true);
  });

  it("for a selected Node, defaults source=Node, target=other Node, type=first seeded with its directed default", () => {
    const view = createOutlineView();
    view.render(makeGraph(), { kind: "node", id: "n2" });
    const box = edgeInspector(view.element);
    expect(box.hidden).toBe(false);
    expect(selectById(box, "edge-source").value).toBe("n2");
    expect(selectById(box, "edge-target").value).toBe("n1");
    expect(selectById(box, "edge-type").value).toBe("causes");
    expect(checked(box, "edge-directed").checked).toBe(true);
    // Nodes options carry titles, types carry seeded + custom.
    expect(Array.from(selectById(box, "edge-source").options).map((o) => o.text)).toEqual(["Aria", "Maren"]);
    expect(Array.from(selectById(box, "edge-type").options).map((o) => o.value)).toContain("owes-debt");
    // Create affordance only.
    expect(button(box, ".outline-create-edge").hidden).toBe(false);
    expect(button(box, ".outline-save-edge").hidden).toBe(true);
    expect(button(box, ".outline-delete-edge").hidden).toBe(true);
  });

  it("changing the type flips Directed to the new type default, overridable afterwards", () => {
    const view = createOutlineView();
    view.render(makeGraph(), { kind: "node", id: "n1" });
    const box = edgeInspector(view.element);
    setSelect(box, "edge-type", "allied-with");
    expect(checked(box, "edge-directed").checked).toBe(false);
    setSelect(box, "edge-type", "owes-debt");
    expect(checked(box, "edge-directed").checked).toBe(true);
    checked(box, "edge-directed").checked = false;
    expect(checked(box, "edge-directed").checked).toBe(false);
  });

  it("creates an Edge from the form, collecting properties, and selects the new Edge", async () => {
    const onCreateEdge = vi.fn(async () => "e-new");
    const onSelect = vi.fn();
    const view = createOutlineView(onSelect, { onCreateEdge });
    view.render(makeGraph(), { kind: "node", id: "n1" });
    const box = edgeInspector(view.element);

    button(box, ".outline-add-edge-property").click();
    const row = box.querySelector<HTMLElement>(".edge-property-row")!;
    row.querySelector<HTMLInputElement>(".property-key")!.value = "since";
    row.querySelector<HTMLInputElement>(".property-value")!.value = "1900";
    setSelect(box, "edge-target", "n2");

    button(box, ".outline-create-edge").click();
    await vi.waitFor(() => expect(onCreateEdge).toHaveBeenCalled());
    expect(onCreateEdge).toHaveBeenCalledWith({
      sourceId: "n1", targetId: "n2", typeId: "causes", directed: true,
      properties: { since: 1900 },
    });
    expect(onSelect).toHaveBeenCalledWith({ kind: "edge", id: "e-new" });
  });

  it("for a selected Edge, populates fields and Save/Delete/Reverse call the handlers", async () => {
    const onSaveEdge = vi.fn(async () => true);
    const onDeleteEdge = vi.fn(async () => true);
    const onReverseEdge = vi.fn(async () => true);
    const view = createOutlineView(undefined, { onSaveEdge, onDeleteEdge, onReverseEdge });
    view.render(makeGraph(), { kind: "edge", id: "e1" });
    const box = edgeInspector(view.element);
    expect(box.hidden).toBe(false);
    expect(selectById(box, "edge-source").value).toBe("n1");
    expect(selectById(box, "edge-target").value).toBe("n2");
    expect(selectById(box, "edge-type").value).toBe("causes");
    expect(checked(box, "edge-directed").checked).toBe(true);
    const rows = Array.from(box.querySelectorAll<HTMLElement>(".edge-property-row"));
    expect(rows.map((r) => r.querySelector<HTMLInputElement>(".property-key")?.value)).toEqual(["note"]);
    expect(rows.map((r) => r.querySelector<HTMLInputElement>(".property-value")?.value)).toEqual(["sparks"]);
    expect(button(box, ".outline-create-edge").hidden).toBe(true);
    expect(button(box, ".outline-reverse-edge").disabled).toBe(false);

    setSelect(box, "edge-type", "precedes");
    button(box, ".outline-save-edge").click();
    await vi.waitFor(() => expect(onSaveEdge).toHaveBeenCalled());
    expect(onSaveEdge).toHaveBeenCalledWith("e1", expect.objectContaining({ typeId: "precedes" }));

    button(box, ".outline-reverse-edge").click();
    expect(onReverseEdge).toHaveBeenCalledWith("e1");

    button(box, ".outline-delete-edge").click();
    expect(onDeleteEdge).toHaveBeenCalledWith("e1");
  });

  it("disables Reverse for an undirected Edge", () => {
    const view = createOutlineView(undefined, { onReverseEdge: vi.fn() });
    view.render(makeGraph(), { kind: "edge", id: "e2" });
    const box = edgeInspector(view.element);
    expect(checked(box, "edge-directed").checked).toBe(false);
    expect(button(box, ".outline-reverse-edge").disabled).toBe(true);
  });

  it("does not clobber dirty create-form edits on re-render, but refreshes options", () => {
    const view = createOutlineView();
    view.render(makeGraph(), { kind: "node", id: "n1" });
    const box = edgeInspector(view.element);
    setSelect(box, "edge-target", "n1"); // self-loop choice while creating
    checked(box, "edge-directed").checked = false;

    const withThird = makeGraph({
      nodes: [
        ...makeGraph().nodes,
        {
          id: "n3", projectId: "p1", title: "Tobin", presetType: null,
          properties: {}, tags: [], status: "draft", bodyMarkdown: "", x: 5, y: 5,
        },
      ],
    });
    view.render(withThird, { kind: "node", id: "n1" });
    const boxAfter = edgeInspector(view.element);
    expect(selectById(boxAfter, "edge-target").value).toBe("n1");
    expect(checked(boxAfter, "edge-directed").checked).toBe(false);
    expect(Array.from(selectById(boxAfter, "edge-target").options).map((o) => o.value)).toContain("n3");
  });

  it("custom type create/save/delete flows call handlers; builtins are not offered for edit", async () => {
    const onCreateEdgeType = vi.fn(async () => "new-type");
    const onSaveEdgeType = vi.fn(async () => true);
    const onDeleteEdgeType = vi.fn(async () => true);
    const view = createOutlineView(undefined, { onCreateEdgeType, onSaveEdgeType, onDeleteEdgeType });
    view.render(makeGraph(), { kind: "node", id: "n1" });
    const box = edgeInspector(view.element);

    const editSelect = selectById(box, "edge-type-edit-select");
    expect(Array.from(editSelect.options).map((o) => o.value)).toEqual(["owes-debt"]);
    expect((byId(box, "edge-type-edit-name") as HTMLInputElement).value).toBe("owes debt");
    expect(checked(box, "edge-type-edit-directed").checked).toBe(true);

    (byId(box, "edge-type-name") as HTMLInputElement).value = "Rival of";
    checked(box, "edge-type-directed-default").checked = false;
    button(box, ".outline-create-edge-type").click();
    await vi.waitFor(() => expect(onCreateEdgeType).toHaveBeenCalled());
    expect(onCreateEdgeType).toHaveBeenCalledWith({ name: "Rival of", directedByDefault: false });
    expect((byId(box, "edge-type-name") as HTMLInputElement).value).toBe("");

    (byId(box, "edge-type-edit-name") as HTMLInputElement).value = "Owed";
    button(box, ".outline-save-edge-type").click();
    expect(onSaveEdgeType).toHaveBeenCalledWith("owes-debt", { name: "Owed", directedByDefault: true });

    button(box, ".outline-delete-edge-type").click();
    expect(onDeleteEdgeType).toHaveBeenCalledWith("owes-debt");
  });

  it("disables custom-type edit controls when no custom type exists", () => {
    const view = createOutlineView();
    view.render(makeGraph({ edgeTypes: [...SEEDED_EDGE_TYPES] }), { kind: "node", id: "n1" });
    const box = edgeInspector(view.element);
    expect(selectById(box, "edge-type-edit-select").disabled).toBe(true);
    expect(button(box, ".outline-save-edge-type").disabled).toBe(true);
    expect(button(box, ".outline-delete-edge-type").disabled).toBe(true);
  });

  it("edge undo/redo buttons follow render options and handlers", () => {
    const onUndoEdge = vi.fn();
    const onRedoEdge = vi.fn();
    const view = createOutlineView(undefined, { onUndoEdge, onRedoEdge });
    view.render(makeGraph(), { kind: "edge", id: "e1" }, { canUndoEdges: false, canRedoEdges: false });
    let box = edgeInspector(view.element);
    expect(button(box, ".outline-undo-edge").disabled).toBe(true);
    expect(button(box, ".outline-redo-edge").disabled).toBe(true);

    view.render(makeGraph(), { kind: "edge", id: "e1" }, { canUndoEdges: true, canRedoEdges: true });
    box = edgeInspector(view.element);
    expect(button(box, ".outline-undo-edge").disabled).toBe(false);
    box.querySelector<HTMLButtonElement>(".outline-undo-edge")!.click();
    box.querySelector<HTMLButtonElement>(".outline-redo-edge")!.click();
    expect(onUndoEdge).toHaveBeenCalled();
    expect(onRedoEdge).toHaveBeenCalled();
  });

  it("removing an Edge property row drops it from the collected fields", async () => {
    const onSaveEdge = vi.fn(async () => true);
    const view = createOutlineView(undefined, { onSaveEdge });
    view.render(makeGraph(), { kind: "edge", id: "e1" });
    const box = edgeInspector(view.element);
    box.querySelector<HTMLButtonElement>(".edge-property-remove")!.click();
    expect(box.querySelectorAll(".edge-property-row")).toHaveLength(0);
    button(box, ".outline-save-edge").click();
    await vi.waitFor(() => expect(onSaveEdge).toHaveBeenCalled());
    expect(onSaveEdge).toHaveBeenCalledWith("e1", expect.objectContaining({ properties: {} }));
  });

  it("switching the custom-type edit select loads that type's fields", () => {
    const graph = makeGraph({
      edgeTypes: [
        ...SEEDED_EDGE_TYPES,
        { id: "owes-debt", name: "owes debt", directedByDefault: true, builtin: false },
        { id: "rivals", name: "rivals", directedByDefault: false, builtin: false },
      ],
    });
    const view = createOutlineView();
    view.render(graph, { kind: "node", id: "n1" });
    const box = edgeInspector(view.element);
    setSelect(box, "edge-type-edit-select", "rivals");
    expect((byId(box, "edge-type-edit-name") as HTMLInputElement).value).toBe("rivals");
    expect(checked(box, "edge-type-edit-directed").checked).toBe(false);
  });

  it("a null create result keeps the form dirty and does not select anything", async () => {
    const onCreateEdge = vi.fn(async () => null);
    const onSelect = vi.fn();
    const view = createOutlineView(onSelect, { onCreateEdge });
    view.render(makeGraph(), { kind: "node", id: "n1" });
    const box = edgeInspector(view.element);
    setSelect(box, "edge-target", "n1");
    button(box, ".outline-create-edge").click();
    await vi.waitFor(() => expect(onCreateEdge).toHaveBeenCalled());
    expect(onSelect).not.toHaveBeenCalled();
    // Still dirty: a re-render with a new third Node must not reset target.
    view.render(makeGraph(), { kind: "node", id: "n1" });
    expect(selectById(edgeInspector(view.element), "edge-target").value).toBe("n1");
  });

  it("a failed Edge save keeps fields; blank property keys are skipped", async () => {
    const onSaveEdge = vi.fn(async () => false);
    const view = createOutlineView(undefined, { onSaveEdge });
    view.render(makeGraph(), { kind: "edge", id: "e1" });
    const box = edgeInspector(view.element);
    button(box, ".outline-add-edge-property").click();
    button(box, ".outline-save-edge").click();
    await vi.waitFor(() => expect(onSaveEdge).toHaveBeenCalled());
    // The blank-key row is skipped; the loaded "note" property remains.
    expect(onSaveEdge).toHaveBeenCalledWith("e1", expect.objectContaining({
      properties: { note: "sparks" },
    }));
  });

  it("with a single Node, the create form defaults target to the source (self-loop)", () => {
    const graph = makeGraph({
      nodes: [makeGraph().nodes[0]],
      edges: [],
    });
    const view = createOutlineView();
    view.render(graph, { kind: "node", id: "n1" });
    const box = edgeInspector(view.element);
    expect(selectById(box, "edge-source").value).toBe("n1");
    expect(selectById(box, "edge-target").value).toBe("n1");
  });

  it("with no Edge types at all, selects stay empty and create is a safe no-op path", async () => {
    const onCreateEdge = vi.fn(async () => null);
    const view = createOutlineView(undefined, { onCreateEdge });
    view.render(makeGraph({ edgeTypes: [] }), { kind: "node", id: "n1" });
    const box = edgeInspector(view.element);
    expect(selectById(box, "edge-type").value).toBe("");
    expect(checked(box, "edge-directed").checked).toBe(false);
    button(box, ".outline-create-edge").click();
    await vi.waitFor(() => expect(onCreateEdge).toHaveBeenCalled());
  });

  it("edit buttons are safe no-ops in create mode (no Edge id loaded)", () => {
    const view = createOutlineView();
    view.render(makeGraph(), { kind: "node", id: "n1" });
    const box = edgeInspector(view.element);
    expect(() => {
      button(box, ".outline-save-edge").click();
      button(box, ".outline-delete-edge").click();
      button(box, ".outline-reverse-edge").click();
      button(box, ".outline-save-edge-type").click();
      button(box, ".outline-delete-edge-type").click();
    }).not.toThrow();
  });

  it("a null custom-type create result keeps the typed name", async () => {
    const onCreateEdgeType = vi.fn(async () => null);
    const view = createOutlineView(undefined, { onCreateEdgeType });
    view.render(makeGraph(), { kind: "node", id: "n1" });
    const box = edgeInspector(view.element);
    (byId(box, "edge-type-name") as HTMLInputElement).value = "Rival of";
    button(box, ".outline-create-edge-type").click();
    await vi.waitFor(() => expect(onCreateEdgeType).toHaveBeenCalled());
    expect((byId(box, "edge-type-name") as HTMLInputElement).value).toBe("Rival of");
  });

  it("hides both inspectors for a Node selection that no longer exists", () => {
    const view = createOutlineView();
    view.render(makeGraph(), { kind: "node", id: "ghost" });
    expect(edgeInspector(view.element).hidden).toBe(true);
    expect(view.element.querySelector<HTMLElement>(".node-inspector")!.hidden).toBe(true);
  });

  it("a void create handler (undefined result) does not select and resets cleanly", async () => {
    const onCreateEdge = vi.fn();
    const onSelect = vi.fn();
    const view = createOutlineView(onSelect, { onCreateEdge });
    view.render(makeGraph(), { kind: "node", id: "n1" });
    const box = edgeInspector(view.element);
    button(box, ".outline-create-edge").click();
    await vi.waitFor(() => expect(onCreateEdge).toHaveBeenCalled());
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("save/delete edge-type buttons without a selected custom type are no-ops", () => {
    const onSaveEdgeType = vi.fn();
    const onDeleteEdgeType = vi.fn();
    const view = createOutlineView(undefined, { onSaveEdgeType, onDeleteEdgeType });
    const graph = makeGraph({ edgeTypes: [...SEEDED_EDGE_TYPES] });
    view.render(graph, { kind: "node", id: "n1" });
    // Re-render unchanged: the edit-select fallback stays stable.
    view.render(graph, { kind: "node", id: "n1" });
    const box = edgeInspector(view.element);
    // Buttons are disabled with no custom type; re-enable to exercise the
    // handler guard itself.
    const save = button(box, ".outline-save-edge-type");
    const del = button(box, ".outline-delete-edge-type");
    save.disabled = false;
    del.disabled = false;
    save.click();
    del.click();
    expect(onSaveEdgeType).not.toHaveBeenCalled();
    expect(onDeleteEdgeType).not.toHaveBeenCalled();
  });

  it("loads an Edge whose type is missing from edgeTypes with the first type selected", () => {
    const graph = makeGraph({
      edges: [{
        id: "e9", projectId: "p1", sourceId: "n1", targetId: "n2",
        typeId: "ghost-type", directed: false, properties: {},
      }],
    });
    const view = createOutlineView();
    view.render(graph, { kind: "edge", id: "e9" });
    const box = edgeInspector(view.element);
    // Refresh falls back to the first type; the loaded directed flag wins.
    expect(selectById(box, "edge-type").value).toBe("causes");
    expect(checked(box, "edge-directed").checked).toBe(false);
  });
});
