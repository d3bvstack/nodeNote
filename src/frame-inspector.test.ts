// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import type { ProjectGraph } from "./contracts";
import { createFrameInspector } from "./frame-inspector";

function makeGraph(): ProjectGraph {
  return {
    project: { id: "p1", name: "P", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" },
    nodes: [],
    edges: [],
    edgeTypes: [],
    frames: [
      { id: "f1", projectId: "p1", name: "Frame 1", x: 10, y: 20, width: 300, height: 200 },
    ],
  };
}

describe("frame inspector", () => {
  it("shows selected frame and renames on save", async () => {
    const onRenameFrame = vi.fn().mockResolvedValue(true);
    const inspector = createFrameInspector({ onRenameFrame });
    document.body.append(inspector.element);

    inspector.sync(makeGraph(), "f1");
    expect(inspector.element.hidden).toBe(false);

    const input = inspector.element.querySelector<HTMLInputElement>("#frame-name")!;
    const save = inspector.element.querySelector<HTMLButtonElement>(".frame-save")!;
    expect(input.value).toBe("Frame 1");

    input.value = "Renamed";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    save.click();

    await Promise.resolve();
    expect(onRenameFrame).toHaveBeenCalledWith("f1", "Renamed");
  });

  it("hides when no frame selected and refreshes rect", () => {
    const inspector = createFrameInspector();
    const graph = makeGraph();
    inspector.sync(graph, "f1");
    const rect = inspector.element.querySelector(".frame-inspector-rect")!;
    expect(rect.textContent).toContain("300");

    graph.frames[0].width = 400;
    inspector.sync(graph, "f1");
    expect(rect.textContent).toContain("400");

    inspector.sync(graph, null);
    expect(inspector.element.hidden).toBe(true);
  });

  it("hides when selected frame id does not exist in graph", () => {
    const inspector = createFrameInspector();
    inspector.sync(makeGraph(), "missing");
    expect(inspector.element.hidden).toBe(true);
  });

  it("keeps dirty name while refreshing rect and handles failed save", async () => {
    const onRenameFrame = vi.fn().mockResolvedValue(false);
    const inspector = createFrameInspector({ onRenameFrame });
    document.body.append(inspector.element);

    const graph = makeGraph();
    inspector.sync(graph, "f1");

    const input = inspector.element.querySelector<HTMLInputElement>("#frame-name")!;
    const form = inspector.element.querySelector("form")!;
    input.value = "Draft name";
    input.dispatchEvent(new Event("input", { bubbles: true }));

    // graph update while dirty: keep name, refresh rect
    graph.frames[0].x = 77;
    inspector.sync(graph, "f1");
    expect(input.value).toBe("Draft name");
    expect(inspector.element.querySelector(".frame-inspector-rect")!.textContent).toContain("77");

    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await Promise.resolve();
    expect(onRenameFrame).toHaveBeenCalledWith("f1", "Draft name");
    // save returned false => still dirty, name preserved on next sync
    graph.frames[0].y = 88;
    inspector.sync(graph, "f1");
    expect(input.value).toBe("Draft name");
  });

  it("no-ops save when no frame selected", async () => {
    const onRenameFrame = vi.fn();
    const inspector = createFrameInspector({ onRenameFrame });
    document.body.append(inspector.element);
    const save = inspector.element.querySelector<HTMLButtonElement>(".frame-save")!;
    save.click();
    await Promise.resolve();
    expect(onRenameFrame).not.toHaveBeenCalled();
  });
});
