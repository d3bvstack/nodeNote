// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { SEEDED_EDGE_TYPES } from "./contracts";
import type { ProjectGraph } from "./contracts";
import { createOutlineView } from "./outline";
import type { NodeEditFields } from "./nodes";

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
        properties: { age: 29, alive: true, motto: "hold fast" },
        tags: ["protagonist", "north"],
        status: "canon",
        bodyMarkdown: "She sails north.",
        x: 0,
        y: 0,
      },
      {
        id: "n2",
        projectId: "p1",
        title: "Maren",
        presetType: "custom-preset",
        properties: {},
        tags: [],
        status: "draft",
        bodyMarkdown: "",
        x: 10,
        y: 20,
      },
    ],
    edges: [],
    edgeTypes: [...SEEDED_EDGE_TYPES],
    frames: [],
  };
}

function inspector(element: HTMLElement): HTMLElement {
  return element.querySelector<HTMLElement>(".node-inspector")!;
}

function inputById(element: HTMLElement, id: string): HTMLInputElement {
  return element.querySelector<HTMLInputElement>(`#${id}`)!;
}

function propertyRows(box: HTMLElement): HTMLElement[] {
  return Array.from(box.querySelectorAll<HTMLElement>(".property-row"));
}

function rowKeys(box: HTMLElement): string[] {
  return propertyRows(box).map(
    (r) => r.querySelector<HTMLInputElement>(".property-key")?.value ?? "",
  );
}

function setPresetSelect(box: HTMLElement, value: string): void {
  const preset = inputById(box, "node-preset") as unknown as HTMLSelectElement;
  preset.value = value;
  preset.dispatchEvent(new Event("change", { bubbles: true }));
}

describe("Outline Node inspector", () => {
  it("is hidden without a Node selection and shown populated for a selected Node", () => {
    const view = createOutlineView();
    view.render(makeGraph(), null);
    expect(inspector(view.element).hidden).toBe(true);

    view.render(makeGraph(), { kind: "node", id: "n1" });
    const box = inspector(view.element);
    expect(box.hidden).toBe(false);
    expect(box.getAttribute("role")).toBe("complementary");
    expect(inputById(box, "node-title").value).toBe("Aria");
    expect(inputById(box, "node-preset").value).toBe("character");
    expect(inputById(box, "node-custom-preset").value).toBe("");
    expect(inputById(box, "node-status").value).toBe("canon");
    expect(inputById(box, "node-tags").value).toBe("protagonist, north");
    expect(inputById(box, "node-body").value).toBe("She sails north.");

    const rows = Array.from(box.querySelectorAll<HTMLElement>(".property-row"));
    expect(rows.map((r) => r.querySelector<HTMLInputElement>(".property-key")?.value)).toEqual([
      "age",
      "alive",
      "motto",
    ]);
    expect(rows.map((r) => r.querySelector<HTMLInputElement>(".property-value")?.value)).toEqual([
      "29",
      "true",
      "hold fast",
    ]);
  });

  it("shows a custom preset in the custom input and keeps it re-savable", () => {
    const onSaveNode = vi.fn();
    const view = createOutlineView(undefined, { onSaveNode });
    view.render(makeGraph(), { kind: "node", id: "n2" });
    const box = inspector(view.element);
    expect(inputById(box, "node-custom-preset").value).toBe("custom-preset");
    expect(inputById(box, "node-preset").value).toBe("");

    box.querySelector<HTMLButtonElement>(".outline-save-node")!.click();
    expect(onSaveNode).toHaveBeenCalledWith("n2", expect.objectContaining({ presetType: "custom-preset" }));
  });

  it("re-types a custom-preset Node to a seeded preset via the select", () => {
    const onSaveNode = vi.fn();
    const view = createOutlineView(undefined, { onSaveNode });
    view.render(makeGraph(), { kind: "node", id: "n2" });
    const box = inspector(view.element);
    expect(inputById(box, "node-custom-preset").value).toBe("custom-preset");

    const preset = inputById(box, "node-preset") as unknown as HTMLSelectElement;
    preset.value = "event";
    preset.dispatchEvent(new Event("change", { bubbles: true }));

    box.querySelector<HTMLButtonElement>(".outline-save-node")!.click();
    expect(onSaveNode).toHaveBeenCalledWith("n2", expect.objectContaining({ presetType: "event" }));
  });

  it("seeds missing starter property rows live when a seeded preset is selected", () => {
    const onSaveNode = vi.fn();
    const view = createOutlineView(undefined, { onSaveNode });
    view.render(makeGraph(), { kind: "node", id: "n1" });
    const box = inspector(view.element);
    expect(rowKeys(box)).toEqual(["age", "alive", "motto"]);

    setPresetSelect(box, "scene");
    expect(rowKeys(box)).toEqual(["age", "alive", "motto", "setting", "mood"]);
    const seededValues = propertyRows(box)
      .slice(-2)
      .map((r) => r.querySelector<HTMLInputElement>(".property-value")?.value);
    expect(seededValues).toEqual(["", ""]);

    box.querySelector<HTMLButtonElement>(".outline-save-node")!.click();
    const fields = onSaveNode.mock.calls[0][1] as NodeEditFields;
    expect(fields.presetType).toBe("scene");
    expect(fields.properties).toEqual({
      age: 29,
      alive: true,
      motto: "hold fast",
      setting: "",
      mood: "",
    });
  });

  it("does not duplicate seed keys already present and honors deleting a seeded row before Save", () => {
    const onSaveNode = vi.fn();
    const view = createOutlineView(undefined, { onSaveNode });
    view.render(makeGraph(), { kind: "node", id: "n1" });
    const box = inspector(view.element);

    setPresetSelect(box, "scene");
    const moodRow = propertyRows(box).find(
      (r) => r.querySelector<HTMLInputElement>(".property-key")?.value === "mood",
    )!;
    moodRow.querySelector<HTMLInputElement>(".property-value")!.value = "calm";

    // Re-selecting another preset: empty auto-seeded 'setting' (previous preset) is removed,
    // filled 'mood' is preserved, new preset seeds are added without duplicating mood.
    setPresetSelect(box, "location");
    expect(rowKeys(box).filter((key) => key === "mood")).toHaveLength(1);
    expect(rowKeys(box)).toEqual(["age", "alive", "motto", "mood", "region", "features"]);

    // Manually deleting a seeded row before Save means it stays deleted.
    const regionRow = propertyRows(box).find(
      (r) => r.querySelector<HTMLInputElement>(".property-key")?.value === "region",
    )!;
    regionRow.querySelector<HTMLButtonElement>(".property-remove")!.click();

    box.querySelector<HTMLButtonElement>(".outline-save-node")!.click();
    const fields = onSaveNode.mock.calls[0][1] as NodeEditFields;
    expect(fields.presetType).toBe("location");
    expect(fields.properties).toEqual({
      age: 29,
      alive: true,
      motto: "hold fast",
      mood: "calm",
      features: "",
    });
  });

  it("seeds starter rows when a seeded preset name is typed in the custom preset field", () => {
    const onSaveNode = vi.fn();
    const view = createOutlineView(undefined, { onSaveNode });
    view.render(makeGraph(), { kind: "node", id: "n2" });
    const box = inspector(view.element);

    const custom = inputById(box, "node-custom-preset");
    custom.value = "lore";
    custom.dispatchEvent(new Event("input", { bubbles: true }));
    expect(rowKeys(box)).toEqual(["definition", "origin"]);

    box.querySelector<HTMLButtonElement>(".outline-save-node")!.click();
    const fields = onSaveNode.mock.calls[0][1] as NodeEditFields;
    expect(fields.presetType).toBe("lore");
    expect(fields.properties).toEqual({ definition: "", origin: "" });
  });

  it("removes empty auto-seeded rows from the previous preset on preset change, preserves manual/filled rows", () => {
    const onSaveNode = vi.fn();
    const view = createOutlineView(undefined, { onSaveNode });
    const graph = makeGraph();
    // n1 is character with manual properties age/alive/motto (non-empty).
    // Simulate it also having auto-seeded empty character keys.
    graph.nodes[0] = {
      ...graph.nodes[0],
      presetType: "character",
      properties: { age: 29, role: "", traits: "", motto: "hold fast" },
    };
    view.render(graph, { kind: "node", id: "n1" });
    const box = inspector(view.element);
    expect(rowKeys(box)).toEqual(["age", "role", "traits", "motto"]);

    setPresetSelect(box, "scene");
    // role/traits were auto-seeded empty for character -> removed; scene seeds added.
    expect(rowKeys(box)).toEqual(["age", "motto", "setting", "mood"]);
    // manual/filled preserved
    const age = propertyRows(box).find(r => r.querySelector<HTMLInputElement>(".property-key")!.value === "age");
    expect(age?.querySelector<HTMLInputElement>(".property-value")!.value).toBe("29");

    box.querySelector<HTMLButtonElement>(".outline-save-node")!.click();
    const fields = onSaveNode.mock.calls[0][1] as NodeEditFields;
    expect(fields.presetType).toBe("scene");
    expect(fields.properties).toEqual({ age: 29, motto: "hold fast", setting: "", mood: "" });
  });

  it("keeps auto-seeded rows when filled, even after preset change removes only empty ones", () => {
    const onSaveNode = vi.fn();
    const view = createOutlineView(undefined, { onSaveNode });
    view.render(makeGraph(), { kind: "node", id: "n1" });
    const box = inspector(view.element);
    setPresetSelect(box, "scene"); // adds setting,mood
    // fill setting (auto-seeded but now has value) then switch preset
    const settingRow = propertyRows(box).find(r => r.querySelector<HTMLInputElement>(".property-key")!.value === "setting")!;
    settingRow.querySelector<HTMLInputElement>(".property-value")!.value = "harbor";
    settingRow.querySelector<HTMLInputElement>(".property-value")!.dispatchEvent(new Event("input", { bubbles: true }));

    setPresetSelect(box, "event");
    // mood was empty auto-seeded for scene -> removed; setting was filled -> preserved; event seeds added
    expect(rowKeys(box)).toEqual(["age", "alive", "motto", "setting", "when", "outcome"]);

    box.querySelector<HTMLButtonElement>(".outline-save-node")!.click();
    const fields = onSaveNode.mock.calls[0][1] as NodeEditFields;
    expect(fields.properties).toEqual({ age: 29, alive: true, motto: "hold fast", setting: "harbor", when: "", outcome: "" });
  });

  it("keeps staged edits when onSaveNode resolves false", async () => {
    const onSaveNode = vi.fn(async () => false);
    const view = createOutlineView(undefined, { onSaveNode });
    const graph = makeGraph();
    view.render(graph, { kind: "node", id: "n1" });
    const box = inspector(view.element);
    const title = inputById(box, "node-title");
    title.value = "Staged title";
    title.dispatchEvent(new Event("input", { bubbles: true }));

    box.querySelector<HTMLButtonElement>(".outline-save-node")!.click();
    await new Promise((resolve) => setTimeout(resolve, 0));

    view.render(graph, { kind: "node", id: "n1" });
    expect(inputById(box, "node-title").value).toBe("Staged title");
  });

  it("keeps edits typed while a save is in flight instead of treating them as saved", async () => {
    let releaseSave!: (saved: boolean) => void;
    const onSaveNode = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          releaseSave = resolve;
        }),
    );
    const view = createOutlineView(undefined, { onSaveNode });
    const graph = makeGraph();
    view.render(graph, { kind: "node", id: "n1" });
    const box = inspector(view.element);
    const title = inputById(box, "node-title");
    title.value = "First edit";
    title.dispatchEvent(new Event("input", { bubbles: true }));

    box.querySelector<HTMLButtonElement>(".outline-save-node")!.click();
    title.value = "Typed during save";
    title.dispatchEvent(new Event("input", { bubbles: true }));
    releaseSave(true);
    await new Promise((resolve) => setTimeout(resolve, 0));

    view.render(graph, { kind: "node", id: "n1" });
    expect(inputById(box, "node-title").value).toBe("Typed during save");
  });

  it("saves staged edits only on Save, with JSON-aware properties, parsed tags, custom preset override, and author Status", () => {
    const onSaveNode = vi.fn();
    const view = createOutlineView(undefined, { onSaveNode });
    view.render(makeGraph(), { kind: "node", id: "n1" });
    const box = inspector(view.element);

    inputById(box, "node-title").value = "Aria the Bold";
    inputById(box, "node-status").value = "conflict";
    inputById(box, "node-custom-preset").value = " antihero ";
    inputById(box, "node-tags").value = " sailor, , sailor, north ";
    inputById(box, "node-body").value = "Updated body.";

    const firstRow = box.querySelector<HTMLElement>(".property-row")!;
    firstRow.querySelector<HTMLInputElement>(".property-value")!.value = "30";
    const mottoRow = Array.from(box.querySelectorAll<HTMLElement>(".property-row")).at(-1)!;
    mottoRow.querySelector<HTMLInputElement>(".property-value")!.value = '"hold very fast"';

    // Choosing values must not save anything by itself.
    expect(onSaveNode).not.toHaveBeenCalled();

    box.querySelector<HTMLButtonElement>(".outline-save-node")!.click();
    expect(onSaveNode).toHaveBeenCalledTimes(1);
    const [nodeId, fields] = onSaveNode.mock.calls[0] as [string, NodeEditFields];
    expect(nodeId).toBe("n1");
    expect(fields).toEqual({
      title: "Aria the Bold",
      presetType: "antihero",
      properties: { age: 30, alive: true, motto: "hold very fast" },
      tags: ["sailor", "north"],
      status: "conflict",
      bodyMarkdown: "Updated body.",
    });
  });

  it("uses the preset select when no custom preset is typed and supports adding/removing property rows", () => {
    const onSaveNode = vi.fn();
    const view = createOutlineView(undefined, { onSaveNode });
    view.render(makeGraph(), { kind: "node", id: "n1" });
    const box = inspector(view.element);

    inputById(box, "node-preset").value = "event";
    box.querySelector<HTMLButtonElement>(".outline-add-property")!.click();
    const rows = Array.from(box.querySelectorAll<HTMLElement>(".property-row"));
    const added = rows.at(-1)!;
    added.querySelector<HTMLInputElement>(".property-key")!.value = "ship";
    added.querySelector<HTMLInputElement>(".property-value")!.value = "Wavefarer";

    const aliveRow = rows[1];
    aliveRow.querySelector<HTMLButtonElement>(".property-remove")!.click();

    box.querySelector<HTMLButtonElement>(".outline-save-node")!.click();
    const fields = onSaveNode.mock.calls[0][1] as NodeEditFields;
    expect(fields.presetType).toBe("event");
    expect(fields.properties).toEqual({ age: 29, motto: "hold fast", ship: "Wavefarer" });
  });

  it("ignores property rows with a blank key on save", () => {
    const onSaveNode = vi.fn();
    const view = createOutlineView(undefined, { onSaveNode });
    view.render(makeGraph(), { kind: "node", id: "n1" });
    const box = inspector(view.element);
    box.querySelector<HTMLButtonElement>(".outline-add-property")!.click();
    box.querySelector<HTMLButtonElement>(".outline-save-node")!.click();
    const fields = onSaveNode.mock.calls[0][1] as NodeEditFields;
    expect(Object.keys(fields.properties)).toEqual(["age", "alive", "motto"]);
  });

  it("keeps staged edits across a re-render for the same Node, then reloads on selection change", () => {
    const view = createOutlineView();
    const graph = makeGraph();
    view.render(graph, { kind: "node", id: "n1" });
    const box = inspector(view.element);
    const title = inputById(box, "node-title");
    title.value = "Staged title";
    title.dispatchEvent(new Event("input", { bubbles: true }));

    view.render(graph, { kind: "node", id: "n1" });
    expect(inputById(box, "node-title").value).toBe("Staged title");

    view.render(graph, { kind: "node", id: "n2" });
    expect(inputById(box, "node-title").value).toBe("Maren");

    view.render(graph, { kind: "edge", id: "missing" });
    expect(inspector(view.element).hidden).toBe(true);
  });

  it("reloads fields from the graph after an external change when not dirty (e.g. undo)", () => {
    const view = createOutlineView();
    const graph = makeGraph();
    view.render(graph, { kind: "node", id: "n1" });
    const changed: ProjectGraph = {
      ...graph,
      nodes: graph.nodes.map((n) => (n.id === "n1" ? { ...n, title: "Undone title" } : n)),
    };
    view.render(changed, { kind: "node", id: "n1" });
    expect(inputById(inspector(view.element), "node-title").value).toBe("Undone title");
  });

  it("wires New Node / Undo / Redo buttons with disabled state from render options", () => {
    const handlers = {
      onCreateNode: vi.fn(),
      onUndo: vi.fn(),
      onRedo: vi.fn(),
      onSaveNode: vi.fn(),
    };
    const view = createOutlineView(undefined, handlers);
    const graph = makeGraph();

    view.render(null, null);
    expect(view.element.querySelector<HTMLButtonElement>(".outline-new-node")!.disabled).toBe(true);

    view.render(graph, null, { canUndo: false, canRedo: false });
    expect(view.element.querySelector<HTMLButtonElement>(".outline-new-node")!.disabled).toBe(false);
    expect(view.element.querySelector<HTMLButtonElement>(".outline-undo")!.disabled).toBe(true);
    expect(view.element.querySelector<HTMLButtonElement>(".outline-redo")!.disabled).toBe(true);

    view.render(graph, null, { canUndo: true, canRedo: true });
    view.element.querySelector<HTMLButtonElement>(".outline-new-node")!.click();
    view.element.querySelector<HTMLButtonElement>(".outline-undo")!.click();
    view.element.querySelector<HTMLButtonElement>(".outline-redo")!.click();
    expect(handlers.onCreateNode).toHaveBeenCalledTimes(1);
    expect(handlers.onUndo).toHaveBeenCalledTimes(1);
    expect(handlers.onRedo).toHaveBeenCalledTimes(1);
  });

  it("disables toolbar actions when no handlers are provided", () => {
    const view = createOutlineView();
    view.render(makeGraph(), null, { canUndo: true, canRedo: true });
    expect(view.element.querySelector<HTMLButtonElement>(".outline-new-node")!.disabled).toBe(true);
    expect(view.element.querySelector<HTMLButtonElement>(".outline-undo")!.disabled).toBe(true);
    expect(view.element.querySelector<HTMLButtonElement>(".outline-redo")!.disabled).toBe(true);
  });
});
