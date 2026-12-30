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
});
