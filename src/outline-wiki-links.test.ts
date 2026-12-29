// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { SEEDED_EDGE_TYPES, type ProjectGraph } from "./contracts";
import { createOutlineView } from "./outline";
import { editableFieldsOf } from "./nodes";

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
        y: 20,
      },
    ],
    edges: [],
    edgeTypes: [...SEEDED_EDGE_TYPES],
    frames: [],
  };
}

function setBody(box: HTMLElement, value: string): void {
  const body = box.querySelector<HTMLTextAreaElement>("#node-body")!;
  body.value = value;
  body.dispatchEvent(new Event("input", { bubbles: true }));
}

function setTitle(box: HTMLElement, value: string): void {
  const title = box.querySelector<HTMLInputElement>("#node-title")!;
  title.value = value;
  title.dispatchEvent(new Event("input", { bubbles: true }));
}

function confirmation(box: HTMLElement): HTMLElement {
  return box.querySelector<HTMLElement>(".node-wiki-confirm")!;
}

function saveNode(box: HTMLElement): void {
  box.querySelector<HTMLButtonElement>(".outline-save-node")!.click();
}

describe("Outline wiki-link confirmation", () => {
  it("shows an inline confirmation for unresolved titles and saves only after confirm", async () => {
    const graph = makeGraph();
    const onSaveNode = vi.fn().mockResolvedValue(true);
    const view = createOutlineView(undefined, { onSaveNode });
    view.render(graph, { kind: "node", id: "n1" });
    const box = view.element.querySelector<HTMLElement>(".node-inspector")!;

    setBody(box, "[[Maren]] and [[New Place]] and [[  ]]");
    saveNode(box);
    expect(onSaveNode).not.toHaveBeenCalled();
    expect(confirmation(box).hidden).toBe(false);
    expect(confirmation(box).textContent).toContain("New Place");
    expect(confirmation(box).textContent).not.toContain("[[Maren]]");
    expect(confirmation(box).querySelector(".node-wiki-confirm-save")?.textContent).toBe(
      "Create Nodes and save",
    );
    expect(confirmation(box).querySelector(".node-wiki-confirm-cancel")?.textContent).toBe("Cancel");

    // Re-clicking Save while the confirmation is pending is not a confirmation.
    saveNode(box);
    expect(onSaveNode).not.toHaveBeenCalled();

    confirmation(box).querySelector<HTMLButtonElement>(".node-wiki-confirm-save")!.click();
    const expectedFields = editableFieldsOf(graph.nodes[0]);
    expect(onSaveNode).toHaveBeenCalledWith(
      "n1",
      { ...expectedFields, bodyMarkdown: "[[Maren]] and [[New Place]] and [[  ]]" },
      ["New Place"],
    );
    expect(confirmation(box).hidden).toBe(true);
  });

  it("cancel dismisses the confirmation without saving; the next Save re-prompts", () => {
    const onSaveNode = vi.fn();
    const view = createOutlineView(undefined, { onSaveNode });
    view.render(makeGraph(), { kind: "node", id: "n1" });
    const box = view.element.querySelector<HTMLElement>(".node-inspector")!;

    setBody(box, "[[New Place]]");
    saveNode(box);
    expect(confirmation(box).hidden).toBe(false);

    confirmation(box).querySelector<HTMLButtonElement>(".node-wiki-confirm-cancel")!.click();
    expect(confirmation(box).hidden).toBe(true);
    expect(onSaveNode).not.toHaveBeenCalled();

    saveNode(box);
    expect(confirmation(box).hidden).toBe(false);
    expect(onSaveNode).not.toHaveBeenCalled();
  });

  it("editing any field dismisses the confirmation and requires fresh confirmation", () => {
    const onSaveNode = vi.fn().mockResolvedValue(true);
    const view = createOutlineView(undefined, { onSaveNode });
    view.render(makeGraph(), { kind: "node", id: "n1" });
    const box = view.element.querySelector<HTMLElement>(".node-inspector")!;

    setBody(box, "[[New Place]]");
    saveNode(box);
    expect(confirmation(box).textContent).toContain("New Place");

    setTitle(box, "Aria Vale");
    expect(confirmation(box).hidden).toBe(true);
    expect(onSaveNode).not.toHaveBeenCalled();

    saveNode(box);
    expect(confirmation(box).hidden).toBe(false);
    expect(confirmation(box).textContent).toContain("New Place");

    setBody(box, "[[Other Place]]");
    expect(confirmation(box).hidden).toBe(true);

    saveNode(box);
    expect(confirmation(box).textContent).toContain("Other Place");
    expect(confirmation(box).textContent).not.toContain("New Place");
    expect(onSaveNode).not.toHaveBeenCalled();

    confirmation(box).querySelector<HTMLButtonElement>(".node-wiki-confirm-save")!.click();
    expect(onSaveNode).toHaveBeenCalledWith(
      "n1",
      expect.objectContaining({ title: "Aria Vale", bodyMarkdown: "[[Other Place]]" }),
      ["Other Place"],
    );
  });

  it("saves directly without confirmation when all links resolve or no links exist", () => {
    const onSaveNode = vi.fn().mockResolvedValue(true);
    const view = createOutlineView(undefined, { onSaveNode });
    view.render(makeGraph(), { kind: "node", id: "n1" });
    const box = view.element.querySelector<HTMLElement>(".node-inspector")!;

    setBody(box, "[[Maren]] and [[Aria]]");
    saveNode(box);
    expect(confirmation(box).hidden).toBe(true);
    expect(onSaveNode).toHaveBeenCalledWith(
      "n1",
      expect.objectContaining({ bodyMarkdown: "[[Maren]] and [[Aria]]" }),
    );

    onSaveNode.mockClear();
    setBody(box, "No links here.");
    saveNode(box);
    expect(confirmation(box).hidden).toBe(true);
    expect(onSaveNode).toHaveBeenCalledWith(
      "n1",
      expect.objectContaining({ bodyMarkdown: "No links here." }),
    );
  });

  it("dismisses confirmation when the selection changes", () => {
    const onSaveNode = vi.fn();
    const view = createOutlineView(undefined, { onSaveNode });
    const graph = makeGraph();
    view.render(graph, { kind: "node", id: "n1" });
    let box = view.element.querySelector<HTMLElement>(".node-inspector")!;
    setBody(box, "[[New Place]]");
    saveNode(box);
    expect(confirmation(box).hidden).toBe(false);

    view.render(graph, { kind: "node", id: "n2" });
    box = view.element.querySelector<HTMLElement>(".node-inspector")!;
    expect(confirmation(box).hidden).toBe(true);
    expect(onSaveNode).not.toHaveBeenCalled();
  });

  it("dismisses confirmation on property add/remove and does not save stale fields", async () => {
    const graph = makeGraph();
    graph.nodes[0].properties = { role: "hero" };
    const onSaveNode = vi.fn().mockResolvedValue(true);
    const view = createOutlineView(undefined, { onSaveNode });
    view.render(graph, { kind: "node", id: "n1" });
    const box = view.element.querySelector<HTMLElement>(".node-inspector")!;

    setBody(box, "[[New Place]]");
    saveNode(box);
    expect(confirmation(box).hidden).toBe(false);

    // Removing a property is an edit: confirmation must be dismissed and stale
    // confirmed fields must not be saved.
    box.querySelector<HTMLButtonElement>(".property-remove")!.click();
    expect(confirmation(box).hidden).toBe(true);
    confirmation(box).querySelector<HTMLButtonElement>(".node-wiki-confirm-save")!.click();
    expect(onSaveNode).not.toHaveBeenCalled();

    saveNode(box);
    expect(confirmation(box).hidden).toBe(false);
    confirmation(box).querySelector<HTMLButtonElement>(".node-wiki-confirm-save")!.click();
    expect(onSaveNode).toHaveBeenCalledWith(
      "n1",
      expect.objectContaining({ bodyMarkdown: "[[New Place]]", properties: {} }),
      ["New Place"],
    );
  });

  it("keeps confirmation hidden by stylesheet rule when display is authored as flex", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const css = readFileSync(resolve(process.cwd(), "src/styles.css"), "utf8");
    expect(css).toMatch(/\.confirm-bar\[hidden\]\s*\{[^}]*display:\s*none/);

    const view = createOutlineView(undefined, { onSaveNode: vi.fn() });
    view.render(makeGraph(), { kind: "node", id: "n1" });
    const box = view.element.querySelector<HTMLElement>(".node-inspector")!;
    const confirm = confirmation(box);
    expect(confirm.className).toContain("confirm-bar");
    expect(confirm.hidden).toBe(true);

    setBody(box, "[[New Place]]");
    saveNode(box);
    expect(confirm.hidden).toBe(false);

    confirm.querySelector<HTMLButtonElement>(".node-wiki-confirm-cancel")!.click();
    expect(confirm.hidden).toBe(true);
  });
});
