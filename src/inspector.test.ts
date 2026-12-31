// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { SEEDED_EDGE_TYPES, type ProjectGraph } from "./contracts";
import { createNodeInspector } from "./inspector";
import { createOutlineView } from "./outline";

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

function inputById(element: HTMLElement, id: string): HTMLInputElement {
  return element.querySelector<HTMLInputElement>(`#${id}`)!;
}

function setField(element: HTMLElement, id: string, value: string): void {
  const input = inputById(element, id);
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function saveButton(element: HTMLElement): HTMLButtonElement {
  return element.querySelector<HTMLButtonElement>(".outline-save-node")!;
}

describe("Node inspector", () => {
  it("shows populated fields when synced with a Node", () => {
    const inspector = createNodeInspector();
    expect(inspector.element.hidden).toBe(true);

    inspector.sync(makeGraph(), "n1");

    expect(inspector.element.hidden).toBe(false);
    expect(inspector.element.getAttribute("role")).toBe("complementary");
    expect(inputById(inspector.element, "node-title").value).toBe("Aria");
    expect(inputById(inspector.element, "node-preset").value).toBe("character");
    expect(inputById(inspector.element, "node-custom-preset").value).toBe("");
    expect(inputById(inspector.element, "node-status").value).toBe("canon");
    expect(inputById(inspector.element, "node-tags").value).toBe("protagonist, north");
    expect(inputById(inspector.element, "node-body").value).toBe("She sails north.");
  });

  it("hides when synced with null or an unknown Node", () => {
    const inspector = createNodeInspector();
    const graph = makeGraph();

    inspector.sync(graph, "n1");
    expect(inspector.element.hidden).toBe(false);

    inspector.sync(graph, null);
    expect(inspector.element.hidden).toBe(true);

    inspector.sync(graph, "n1");
    inspector.sync(graph, "missing");
    expect(inspector.element.hidden).toBe(true);

    inspector.sync(graph, "n1");
    inspector.sync(null, "n1");
    expect(inspector.element.hidden).toBe(true);
  });

  it("preserves dirty edits for the same Node and replaces fields for a different Node", () => {
    const inspector = createNodeInspector();
    const graph = makeGraph();
    inspector.sync(graph, "n1");
    setField(inspector.element, "node-title", "Staged title");

    const changed: ProjectGraph = {
      ...graph,
      nodes: graph.nodes.map((node) =>
        node.id === "n1" ? { ...node, title: "Externally changed" } : node,
      ),
    };
    inspector.sync(changed, "n1");
    expect(inputById(inspector.element, "node-title").value).toBe("Staged title");

    inspector.sync(graph, "n2");
    expect(inputById(inspector.element, "node-title").value).toBe("Maren");
  });

  it("calls onSaveNode once with collected fields and keeps dirty state when it resolves false", async () => {
    const onSaveNode = vi.fn(async () => false);
    const inspector = createNodeInspector({ onSaveNode });
    const graph = makeGraph();
    inspector.sync(graph, "n1");
    setField(inspector.element, "node-title", "Staged title");

    saveButton(inspector.element).click();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(onSaveNode).toHaveBeenCalledTimes(1);
    expect(onSaveNode).toHaveBeenCalledWith(
      "n1",
      expect.objectContaining({ title: "Staged title", status: "canon" }),
    );

    // Dirty is kept: re-syncing the same Node does not overwrite the edit.
    inspector.sync(graph, "n1");
    expect(inputById(inspector.element, "node-title").value).toBe("Staged title");

    // A successful save clears dirty, so the next sync reloads from the graph.
    onSaveNode.mockResolvedValue(true);
    saveButton(inspector.element).click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const changed: ProjectGraph = {
      ...graph,
      nodes: graph.nodes.map((node) =>
        node.id === "n1" ? { ...node, title: "Saved externally" } : node,
      ),
    };
    inspector.sync(changed, "n1");
    expect(inputById(inspector.element, "node-title").value).toBe("Saved externally");
  });

  it("asks for wiki-link confirmation before saving and confirms with the new titles", async () => {
    const onSaveNode = vi.fn().mockResolvedValue(true);
    const inspector = createNodeInspector({ onSaveNode });
    const graph = makeGraph();
    inspector.sync(graph, "n1");
    setField(inspector.element, "node-body", "See [[New Place]]");

    saveButton(inspector.element).click();

    const confirmation = inspector.element.querySelector<HTMLElement>(".node-wiki-confirm")!;
    expect(onSaveNode).not.toHaveBeenCalled();
    expect(confirmation.hidden).toBe(false);
    expect(confirmation.textContent).toContain("New Place");

    confirmation.querySelector<HTMLButtonElement>(".node-wiki-confirm-save")!.click();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(onSaveNode).toHaveBeenCalledTimes(1);
    expect(onSaveNode).toHaveBeenCalledWith(
      "n1",
      expect.objectContaining({ bodyMarkdown: "See [[New Place]]" }),
      ["New Place"],
    );
    expect(confirmation.hidden).toBe(true);
  });

  it("leaves an external inspector unplaced and unsynced in Outline until its owner syncs it", () => {
    const onSaveNode = vi.fn();
    const external = createNodeInspector({ onSaveNode });
    const view = createOutlineView(undefined, undefined, { nodeInspector: external });
    const graph = makeGraph();

    view.render(graph, { kind: "node", id: "n1" });

    expect(view.element.querySelector(".node-inspector")).toBeNull();
    expect(view.element.contains(external.element)).toBe(false);
    expect(external.element.hidden).toBe(true);

    external.sync(graph, "n1");
    expect(external.element.hidden).toBe(false);
    expect(inputById(external.element, "node-title").value).toBe("Aria");

    saveButton(external.element).click();
    expect(onSaveNode).toHaveBeenCalledWith(
      "n1",
      expect.objectContaining({ title: "Aria" }),
    );
  });

  it("seeds preset properties when selecting a preset and prunes empty auto-seeded rows on switch", () => {
    const onSaveNode = vi.fn().mockResolvedValue(true);
    const inspector = createNodeInspector({ onSaveNode });
    const graph = makeGraph();
    // n2 has custom-preset (not a seeded preset) and no properties.
    inspector.sync(graph, "n2");

    const presetSelect = inspector.element.querySelector<HTMLSelectElement>("#node-preset")!;
    const customPreset = inputById(inspector.element, "node-custom-preset");

    // Select a known seeded preset via dropdown.
    presetSelect.value = "character";
    presetSelect.dispatchEvent(new Event("change", { bubbles: true }));

    expect(customPreset.value).toBe("");
    const keysAfterCharacter = Array.from(
      inspector.element.querySelectorAll<HTMLInputElement>(".property-key"),
    ).map((i) => i.value);
    expect(keysAfterCharacter).toEqual(expect.arrayContaining(["role", "traits"]));
    // Auto-seeded rows are marked.
    const seededRows = Array.from(
      inspector.element.querySelectorAll<HTMLElement>(".property-row[data-seeded-by='character']"),
    );
    expect(seededRows.length).toBeGreaterThan(0);

    // Fill one seeded row to make it non-empty; it must survive a preset switch.
    const roleRow = seededRows.find(
      (row) => row.querySelector<HTMLInputElement>(".property-key")?.value === "role",
    )!;
    const roleValue = roleRow.querySelector<HTMLInputElement>(".property-value")!;
    roleValue.value = "captain";
    roleValue.dispatchEvent(new Event("input", { bubbles: true }));

    // Switch to a different seeded preset; empty character-only seeds removed, filled kept.
    presetSelect.value = "location";
    presetSelect.dispatchEvent(new Event("change", { bubbles: true }));
    const keysAfterLocation = Array.from(
      inspector.element.querySelectorAll<HTMLInputElement>(".property-key"),
    ).map((i) => i.value);
    expect(keysAfterLocation).toContain("role"); // filled, kept
    expect(keysAfterLocation).toContain("region"); // location seed added
    expect(keysAfterLocation).toContain("features");
    expect(keysAfterLocation).not.toContain("traits"); // character-only empty seed pruned

    // Switch to "No preset" (empty value) -> remaining empty auto-seeded rows pruned.
    presetSelect.value = "";
    presetSelect.dispatchEvent(new Event("change", { bubbles: true }));
    const keysAfterNone = Array.from(
      inspector.element.querySelectorAll<HTMLInputElement>(".property-key"),
    ).map((i) => i.value);
    expect(keysAfterNone).toContain("role"); // filled, kept
    expect(keysAfterNone).not.toContain("region");
    expect(keysAfterNone).not.toContain("features");
  });

  it("seeds via custom preset input/change and ignores unknown partial typing", () => {
    const inspector = createNodeInspector();
    const graph = makeGraph();
    inspector.sync(graph, "n2"); // no preset, no properties

    const presetSelect = inspector.element.querySelector<HTMLSelectElement>("#node-preset")!;
    const customPreset = inputById(inspector.element, "node-custom-preset");

    // Typing a known seeded preset name triggers seeding on input.
    customPreset.value = "lore";
    customPreset.dispatchEvent(new Event("input", { bubbles: true }));
    expect(presetSelect.value).toBe("");
    let keys = Array.from(
      inspector.element.querySelectorAll<HTMLInputElement>(".property-key"),
    ).map((i) => i.value);
    expect(keys).toEqual(expect.arrayContaining(["definition", "origin"]));

    // Typing an unknown partial value does not prune existing auto-seeded rows.
    customPreset.value = "lor"; // partial, not a known preset
    customPreset.dispatchEvent(new Event("input", { bubbles: true }));
    keys = Array.from(inspector.element.querySelectorAll<HTMLInputElement>(".property-key")).map(
      (i) => i.value,
    );
    expect(keys).toEqual(expect.arrayContaining(["definition", "origin"]));

    // Clearing the custom preset (empty) seeds null and prunes empty auto-seeded rows.
    customPreset.value = "   ";
    customPreset.dispatchEvent(new Event("input", { bubbles: true }));
    keys = Array.from(inspector.element.querySelectorAll<HTMLInputElement>(".property-key")).map(
      (i) => i.value,
    );
    expect(keys).not.toContain("alignment");
    expect(keys).not.toContain("influence");

    // Change event also seeds (known preset).
    customPreset.value = "event";
    customPreset.dispatchEvent(new Event("change", { bubbles: true }));
    keys = Array.from(inspector.element.querySelectorAll<HTMLInputElement>(".property-key")).map(
      (i) => i.value,
    );
    expect(keys).toEqual(expect.arrayContaining(["when", "outcome"]));

    // Change event with empty value clears to no preset.
    customPreset.value = "";
    customPreset.dispatchEvent(new Event("change", { bubbles: true }));
    keys = Array.from(inspector.element.querySelectorAll<HTMLInputElement>(".property-key")).map(
      (i) => i.value,
    );
    expect(keys).not.toContain("when");
    expect(keys).not.toContain("outcome");
  });

  it("keeps manual rows across preset switches and supports add/remove property rows", () => {
    const inspector = createNodeInspector();
    const graph = makeGraph();
    inspector.sync(graph, "n2");

    const addButton = inspector.element.querySelector<HTMLButtonElement>(".outline-add-property")!;
    addButton.click(); // manual row
    const rows = inspector.element.querySelectorAll<HTMLElement>(".property-row");
    expect(rows.length).toBe(1);
    expect(rows[0]!.dataset.seededBy).toBe("manual");

    // Fill manual row with a key that collides with a seed name but is manual.
    const manualKey = rows[0]!.querySelector<HTMLInputElement>(".property-key")!;
    manualKey.value = "age";
    manualKey.dispatchEvent(new Event("input", { bubbles: true }));

    // Select character preset; manual row stays, other character seeds added.
    const presetSelect = inspector.element.querySelector<HTMLSelectElement>("#node-preset")!;
    presetSelect.value = "character";
    presetSelect.dispatchEvent(new Event("change", { bubbles: true }));
    const keys = Array.from(
      inspector.element.querySelectorAll<HTMLInputElement>(".property-key"),
    ).map((i) => i.value);
    expect(keys.filter((k) => k === "age").length).toBe(1); // no duplicate
    expect(keys).toContain("role");

    // Switch away: manual 'age' row must not be pruned even though value is empty and key is a character seed.
    presetSelect.value = "location";
    presetSelect.dispatchEvent(new Event("change", { bubbles: true }));
    const keysAfter = Array.from(
      inspector.element.querySelectorAll<HTMLInputElement>(".property-key"),
    ).map((i) => i.value);
    expect(keysAfter).toContain("age"); // manual, kept
    expect(keysAfter).not.toContain("role");

    // Remove a row via its remove button.
    const removeBtn = inspector.element.querySelector<HTMLButtonElement>(".property-remove")!;
    const before = inspector.element.querySelectorAll(".property-row").length;
    removeBtn.click();
    expect(inspector.element.querySelectorAll(".property-row").length).toBe(before - 1);
  });

  it("handles wiki confirmation cancel, stale confirm, and no-op save guards", async () => {
    const onSaveNode = vi.fn().mockResolvedValue(true);
    const inspector = createNodeInspector({ onSaveNode });
    const graph = makeGraph();

    // Save with no node selected is a no-op.
    saveButton(inspector.element).click();
    expect(onSaveNode).not.toHaveBeenCalled();

    inspector.sync(graph, "n1");
    setField(inspector.element, "node-body", "See [[New Place]]");
    saveButton(inspector.element).click();

    const confirmation = inspector.element.querySelector<HTMLElement>(".node-wiki-confirm")!;
    expect(confirmation.hidden).toBe(false);

    // Second save while confirmation is pending for same fields is a no-op.
    saveButton(inspector.element).click();
    expect(onSaveNode).not.toHaveBeenCalled();
    expect(confirmation.hidden).toBe(false);

    // Cancel dismisses.
    confirmation.querySelector<HTMLButtonElement>(".node-wiki-confirm-cancel")!.click();
    expect(confirmation.hidden).toBe(true);
    expect(onSaveNode).not.toHaveBeenCalled();

    // Confirm-save with no pending confirmation is a no-op.
    confirmation.querySelector<HTMLButtonElement>(".node-wiki-confirm-save")!.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(onSaveNode).not.toHaveBeenCalled();

    // Show confirmation, then edit to dismiss it (marks dirty). Re-saving shows a fresh confirmation.
    saveButton(inspector.element).click();
    expect(confirmation.hidden).toBe(false);
    setField(inspector.element, "node-body", "See [[New Place]]!"); // bumps seq + dismisses
    expect(confirmation.hidden).toBe(true);
    saveButton(inspector.element).click();
    expect(confirmation.hidden).toBe(false);
    confirmation.querySelector<HTMLButtonElement>(".node-wiki-confirm-save")!.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(onSaveNode).toHaveBeenCalledTimes(1);
    expect(onSaveNode).toHaveBeenCalledWith(
      "n1",
      expect.objectContaining({ bodyMarkdown: "See [[New Place]]!" }),
      ["New Place"],
    );
  });

  it("dismisses wiki confirmation when editing after it is shown and saves after re-confirm", async () => {
    const onSaveNode = vi.fn().mockResolvedValue(true);
    const inspector = createNodeInspector({ onSaveNode });
    const graph = makeGraph();
    inspector.sync(graph, "n1");
    setField(inspector.element, "node-body", "See [[New Place]]");
    saveButton(inspector.element).click();

    const confirmation = inspector.element.querySelector<HTMLElement>(".node-wiki-confirm")!;
    expect(confirmation.hidden).toBe(false);

    // Editing dismisses the confirmation.
    setField(inspector.element, "node-title", "Aria edited");
    expect(confirmation.hidden).toBe(true);

    // Save again -> asks again (new seq/fields).
    saveButton(inspector.element).click();
    expect(confirmation.hidden).toBe(false);
    confirmation.querySelector<HTMLButtonElement>(".node-wiki-confirm-save")!.click();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(onSaveNode).toHaveBeenCalledTimes(1);
    expect(onSaveNode).toHaveBeenCalledWith(
      "n1",
      expect.objectContaining({ title: "Aria edited", bodyMarkdown: "See [[New Place]]" }),
      ["New Place"],
    );
  });

  it("loads a seeded-preset node with empty seed properties as auto-seeded and re-seeds on preset reselect", () => {
    const inspector = createNodeInspector();
    const graph = makeGraph();
    // Make n1 have an empty seeded property 'role' (a character seed) so loadNodeIntoFields marks it seeded.
    const g: ProjectGraph = {
      ...graph,
      nodes: graph.nodes.map((n) =>
        n.id === "n1" ? { ...n, presetType: "character", properties: { age: 29, role: "" } } : n,
      ),
    };
    inspector.sync(g, "n1");

    const roleRow = Array.from(
      inspector.element.querySelectorAll<HTMLElement>(".property-row"),
    ).find((row) => row.querySelector<HTMLInputElement>(".property-key")?.value === "role");
    expect(roleRow?.dataset.seededBy).toBe("character");

    // Switch to location preset: empty 'role' auto-seeded for character should be pruned.
    const presetSelect = inspector.element.querySelector<HTMLSelectElement>("#node-preset")!;
    presetSelect.value = "location";
    presetSelect.dispatchEvent(new Event("change", { bubbles: true }));
    const keys = Array.from(
      inspector.element.querySelectorAll<HTMLInputElement>(".property-key"),
    ).map((i) => i.value);
    expect(keys).not.toContain("role");
    expect(keys).toContain("region");
    expect(keys).toContain("features");
    expect(keys).toContain("age"); // non-empty, kept
  });

  it("collects fields with custom/no preset and skips empty property keys on save", async () => {
    const onSaveNode = vi.fn().mockResolvedValue(true);
    const inspector = createNodeInspector({ onSaveNode });
    const graph = makeGraph();
    inspector.sync(graph, "n2"); // custom-preset, no properties

    // Add an empty-key property row; it should be skipped in collected fields.
    const addButton = inspector.element.querySelector<HTMLButtonElement>(".outline-add-property")!;
    addButton.click();
    const emptyKeyRow = inspector.element.querySelector<HTMLElement>(".property-row")!;
    emptyKeyRow.querySelector<HTMLInputElement>(".property-value")!.value = "orphan";

    // Save with the existing custom preset value ("custom-preset" loaded for n2).
    saveButton(inspector.element).click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(onSaveNode).toHaveBeenLastCalledWith(
      "n2",
      expect.objectContaining({ presetType: "custom-preset", properties: {} }),
    );

    // Clear custom preset and leave select empty -> presetType becomes null.
    const presetSelect = inspector.element.querySelector<HTMLSelectElement>("#node-preset")!;
    presetSelect.value = "";
    presetSelect.dispatchEvent(new Event("change", { bubbles: true }));
    inputById(inspector.element, "node-custom-preset").value = "";
    saveButton(inspector.element).click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(onSaveNode).toHaveBeenLastCalledWith(
      "n2",
      expect.objectContaining({ presetType: null }),
    );
  });

  it("tags a loaded filled seed-named property as manual and keeps it when cleared on preset switch", () => {
    const inspector = createNodeInspector();
    const graph = makeGraph();
    const g: ProjectGraph = {
      ...graph,
      nodes: graph.nodes.map((n) =>
        n.id === "n1"
          ? { ...n, presetType: "character", properties: { age: 29, role: "captain" } }
          : n,
      ),
    };
    inspector.sync(g, "n1");

    const roleRow = Array.from(
      inspector.element.querySelectorAll<HTMLElement>(".property-row"),
    ).find((row) => row.querySelector<HTMLInputElement>(".property-key")?.value === "role");
    expect(roleRow).toBeTruthy();
    expect(roleRow?.dataset.seededBy).toBe("manual");

    // Clear the value, then switch preset: a manual row is never pruned as an auto-seed.
    const roleValue = roleRow!.querySelector<HTMLInputElement>(".property-value")!;
    roleValue.value = "";
    roleValue.dispatchEvent(new Event("input", { bubbles: true }));

    const presetSelect = inspector.element.querySelector<HTMLSelectElement>("#node-preset")!;
    presetSelect.value = "location";
    presetSelect.dispatchEvent(new Event("change", { bubbles: true }));

    const keys = Array.from(
      inspector.element.querySelectorAll<HTMLInputElement>(".property-key"),
    ).map((i) => i.value);
    expect(keys).toContain("role");
    expect(keys).toContain("age");
    expect(keys).toContain("region");
  });

  it("does not add seed rows when a custom preset name is unknown", () => {
    const inspector = createNodeInspector();
    const graph = makeGraph();
    inspector.sync(graph, "n2");

    const customPreset = inputById(inspector.element, "node-custom-preset");
    customPreset.value = "my-custom";
    customPreset.dispatchEvent(new Event("change", { bubbles: true }));

    const keys = Array.from(
      inspector.element.querySelectorAll<HTMLInputElement>(".property-key"),
    ).map((i) => i.value);
    expect(keys).toEqual([]);
    expect(inspector.element.querySelector<HTMLSelectElement>("#node-preset")!.value).toBe("");
  });

  it("keeps existing seed-named properties when switching back to a preset without re-adding them", () => {
    const inspector = createNodeInspector();
    const graph = makeGraph();
    const g: ProjectGraph = {
      ...graph,
      nodes: graph.nodes.map((n) =>
        n.id === "n1"
          ? { ...n, presetType: "character", properties: { role: "captain", traits: "brave" } }
          : n,
      ),
    };
    inspector.sync(g, "n1");

    const presetSelect = inspector.element.querySelector<HTMLSelectElement>("#node-preset")!;
    presetSelect.value = "location";
    presetSelect.dispatchEvent(new Event("change", { bubbles: true }));
    presetSelect.value = "character";
    presetSelect.dispatchEvent(new Event("change", { bubbles: true }));

    const keys = Array.from(
      inspector.element.querySelectorAll<HTMLInputElement>(".property-key"),
    ).map((i) => i.value);
    expect(keys.filter((k) => k === "role")).toHaveLength(1);
    expect(keys.filter((k) => k === "traits")).toHaveLength(1);
    expect(keys).not.toContain("region");
    expect(keys).not.toContain("features");
  });

  it("falls back to draft for invalid status value", async () => {
    const onSaveNode = vi.fn(async () => true);
    const inspector = createNodeInspector({ onSaveNode });
    document.body.append(inspector.element);

    inspector.sync(makeGraph(), "n1");
    const statusSelect = inspector.element.querySelector<HTMLSelectElement>("#node-status")!;
    statusSelect.value = "not-a-status";
    statusSelect.dispatchEvent(new Event("change", { bubbles: true }));
    inspector.element.querySelector<HTMLButtonElement>(".outline-save-node")!.click();
    await vi.waitFor(() => expect(onSaveNode).toHaveBeenCalled());
    expect(((onSaveNode.mock.calls as unknown[][])[0][1] as { status: string }).status).toBe("draft");
  });

  it("collectFields falls back to empty string when a property value input is missing", async () => {
    const onSaveNode = vi.fn().mockResolvedValue(true);
    const inspector = createNodeInspector({ onSaveNode });
    const graph = makeGraph();
    inspector.sync(graph, "n2");

    const addButton = inspector.element.querySelector<HTMLButtonElement>(".outline-add-property")!;
    addButton.click();
    const row = inspector.element.querySelector<HTMLElement>(".property-row")!;
    (row.querySelector(".property-key") as HTMLInputElement).value = "k";
    row.querySelector(".property-value")!.remove();
    saveButton(inspector.element).click();
    await vi.waitFor(() => expect(onSaveNode).toHaveBeenCalled());
    expect(onSaveNode).toHaveBeenLastCalledWith(
      "n2",
      expect.objectContaining({ properties: { k: "" } }),
    );
  });

  it("pruneAutoSeededRows keeps manual rows when preset changes", () => {
    const inspector = createNodeInspector();
    const graph = makeGraph();
    inspector.sync(graph, "n1"); // preset character

    // Add a manual property row.
    const addButton = inspector.element.querySelector<HTMLButtonElement>(".outline-add-property")!;
    addButton.click();
    const row = inspector.element.querySelector<HTMLElement>(".property-row")!;
    (row.querySelector(".property-key") as HTMLInputElement).value = "manualKey";
    (row.querySelector(".property-value") as HTMLInputElement).value = "manualVal";

    // Change preset: manual row should survive pruning.
    const presetSelect = inspector.element.querySelector<HTMLSelectElement>("#node-preset")!;
    presetSelect.value = "location";
    presetSelect.dispatchEvent(new Event("change", { bubbles: true }));

    const keys = Array.from(
      inspector.element.querySelectorAll<HTMLInputElement>(".property-key"),
    ).map((i) => i.value);
    expect(keys).toContain("manualKey");
  });

  it("pruneAutoSeededRows handles a row tagged for a different preset than the old one", () => {
    const inspector = createNodeInspector();
    const graph = makeGraph();
    inspector.sync(graph, "n1"); // character preset

    // Make an existing row look auto-seeded by "location" while old preset is "character".
    // Its key is a character seed and its value is empty, so only the
    // mismatched seededBy tag keeps it from being pruned as a character seed.
    const row = inspector.element.querySelector<HTMLElement>(".property-row")!;
    row.querySelector<HTMLInputElement>(".property-key")!.value = "role";
    row.querySelector<HTMLInputElement>(".property-value")!.value = "";
    row.dataset.seededBy = "location";

    const presetSelect = inspector.element.querySelector<HTMLSelectElement>("#node-preset")!;
    presetSelect.value = "event";
    presetSelect.dispatchEvent(new Event("change", { bubbles: true }));
    const keys = Array.from(
      inspector.element.querySelectorAll<HTMLInputElement>(".property-key"),
    ).map((i) => i.value);
    expect(keys).toContain("role");
    expect(row.dataset.seededBy).toBe("location");
  });

  it("handles missing property inputs and untagged rows defensively", async () => {
    const onSaveNode = vi.fn(async () => true);
    const inspector = createNodeInspector({ onSaveNode });
    const graph = makeGraph();
    inspector.sync(graph, "n1");

    // Untagged row exercises parseSeedProvenance()'s "none" branch during prune.
    const untagged = inspector.element.querySelector<HTMLElement>(".property-row")!;
    delete untagged.dataset.seededBy;
    untagged.querySelector<HTMLInputElement>(".property-key")!.value = "mystery";
    untagged.querySelector<HTMLInputElement>(".property-value")!.value = "kept";

    // Remove inputs from one row to hit collectFields() key/value fallbacks.
    const add = inspector.element.querySelector<HTMLButtonElement>(".outline-add-property")!;
    add.click();
    const rows = inspector.element.querySelectorAll<HTMLElement>(".property-row");
    const mangled = rows[rows.length - 1]!;
    mangled.querySelector(".property-key")!.remove();
    mangled.querySelector(".property-value")!.remove();

    // Trigger pruneAutoSeededRows with a missing-input row present too.
    const presetSelect = inspector.element.querySelector<HTMLSelectElement>("#node-preset")!;
    presetSelect.value = "location";
    presetSelect.dispatchEvent(new Event("change", { bubbles: true }));

    // Save should still succeed (mangled row skipped, untagged row preserved).
    saveButton(inspector.element).click();
    await Promise.resolve();
    expect(onSaveNode).toHaveBeenCalled();
    const saved = (onSaveNode.mock.calls[0] as unknown[])[1] as { properties: Record<string, unknown> };
    expect(saved.properties["mystery"]).toBe("kept");
  });
});
