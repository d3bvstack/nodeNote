// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createCanvasView } from "./canvas";
import type { CanvasHandlers } from "./canvas";
import { SEEDED_EDGE_TYPES } from "./contracts";
import type { ProjectGraph } from "./contracts";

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
        title: "Inside",
        presetType: "character",
        properties: {},
        tags: [],
        status: "canon",
        bodyMarkdown: "",
        x: 60,
        y: 60,
      },
      {
        id: "n2",
        projectId: "p1",
        title: "Outside",
        presetType: null,
        properties: {},
        tags: [],
        status: "draft",
        bodyMarkdown: "",
        x: 500,
        y: 500,
      },
    ],
    edges: [],
    edgeTypes: [...SEEDED_EDGE_TYPES],
    frames: [
      {
        id: "f1",
        projectId: "p1",
        name: "Act 1",
        x: 40,
        y: 40,
        width: 280,
        height: 180,
      },
    ],
  };
}

function viewport(view: { element: HTMLElement }): HTMLElement {
  return view.element.querySelector<HTMLElement>(".canvas-viewport")!;
}

function stubRect(view: { element: HTMLElement }): void {
  const rect = {
    x: 0, y: 0, left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600,
    toJSON: () => ({}),
  } as DOMRect;
  vi.spyOn(viewport(view), "getBoundingClientRect").mockReturnValue(rect);
}

function pointerEvent(
  type: string,
  init: { clientX: number; clientY: number; button?: number; pointerId?: number },
): MouseEvent {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    button: init.button ?? 0,
    clientX: init.clientX,
    clientY: init.clientY,
  });
  if (init.pointerId !== undefined) {
    Object.defineProperty(event, "pointerId", { value: init.pointerId });
  }
  return event;
}

afterEach(() => {
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

describe("canvas frames", () => {
  it("renders frames behind nodes and selects frame", () => {
    const handlers: CanvasHandlers = { onSelect: vi.fn() };
    const view = createCanvasView(handlers);
    document.body.append(view.element);
    view.render(makeGraph(), null);

    const frame = view.element.querySelector<HTMLElement>(".canvas-frame");
    const card = view.element.querySelector<HTMLElement>(".canvas-node-card");
    expect(frame).not.toBeNull();
    expect(card).not.toBeNull();
    // frame should appear before card in DOM (behind)
    const relation = frame!.compareDocumentPosition(card!);
    expect(relation & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    frame!.dispatchEvent(pointerEvent("pointerdown", { clientX: 50, clientY: 50, pointerId: 1 }));
    frame!.dispatchEvent(pointerEvent("pointerup", { clientX: 50, clientY: 50, pointerId: 1 }));
    expect(handlers.onSelect).toHaveBeenCalledWith({ kind: "frame", id: "f1" });
  });

  it("drags frame and commits move once with contained node delta implied by frame move", () => {
    const onMoveFrame = vi.fn();
    const view = createCanvasView({ onMoveFrame });
    document.body.append(view.element);
    stubRect(view);
    view.render(makeGraph(), { kind: "frame", id: "f1" });

    const frame = view.element.querySelector<HTMLElement>(".canvas-frame")!;
    frame.dispatchEvent(pointerEvent("pointerdown", { clientX: 100, clientY: 100, pointerId: 1 }));
    viewport(view).dispatchEvent(pointerEvent("pointermove", { clientX: 140, clientY: 130, pointerId: 1 }));
    viewport(view).dispatchEvent(pointerEvent("pointerup", { clientX: 140, clientY: 130, pointerId: 1 }));

    expect(onMoveFrame).toHaveBeenCalledTimes(1);
    expect(onMoveFrame).toHaveBeenCalledWith("f1", 80, 70);
  });

  it("resizes frame via handle and commits once", () => {
    const onResizeFrame = vi.fn();
    const view = createCanvasView({ onResizeFrame });
    document.body.append(view.element);
    stubRect(view);
    view.render(makeGraph(), { kind: "frame", id: "f1" });

    const handle = view.element.querySelector<HTMLElement>(".canvas-frame-resize")!;
    handle.dispatchEvent(pointerEvent("pointerdown", { clientX: 320, clientY: 220, pointerId: 2 }));
    viewport(view).dispatchEvent(pointerEvent("pointermove", { clientX: 360, clientY: 260, pointerId: 2 }));
    viewport(view).dispatchEvent(pointerEvent("pointerup", { clientX: 360, clientY: 260, pointerId: 2 }));

    expect(onResizeFrame).toHaveBeenCalledTimes(1);
    expect(onResizeFrame).toHaveBeenCalledWith("f1", { x: 40, y: 40, width: 320, height: 220 });
  });

  it("G creates frame and arrows move selected frame", () => {
    const onCreateFrame = vi.fn();
    const onMoveFrame = vi.fn();
    const view = createCanvasView({ onCreateFrame, onMoveFrame });
    document.body.append(view.element);
    view.render(makeGraph(), { kind: "frame", id: "f1" });

    const vp = viewport(view);
    vp.dispatchEvent(new KeyboardEvent("keydown", { key: "g", bubbles: true }));
    expect(onCreateFrame).toHaveBeenCalledTimes(1);

    vp.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    expect(onMoveFrame).toHaveBeenCalledWith("f1", 50, 40);

    vp.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", shiftKey: true, bubbles: true }));
    expect(onMoveFrame).toHaveBeenCalledWith("f1", 40, 80);

    vp.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    expect(onMoveFrame).toHaveBeenCalledWith("f1", 30, 40);

    vp.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", shiftKey: true, bubbles: true }));
    expect(onMoveFrame).toHaveBeenCalledWith("f1", 40, 0);
  });

  it("resizes selected frame with arrow keys from resize handle", () => {
    const onResizeFrame = vi.fn();
    const view = createCanvasView({ onResizeFrame });
    document.body.append(view.element);
    view.render(makeGraph(), { kind: "frame", id: "f1" });

    const handle = view.element.querySelector<HTMLElement>(".canvas-frame-resize")!;
    handle.focus();
    handle.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    expect(onResizeFrame).toHaveBeenCalledWith("f1", { x: 40, y: 40, width: 290, height: 180 });

    handle.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", shiftKey: true, bubbles: true }));
    expect(onResizeFrame).toHaveBeenCalledWith("f1", { x: 40, y: 40, width: 280, height: 220 });

    handle.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    expect(onResizeFrame).toHaveBeenCalledWith("f1", { x: 40, y: 40, width: 270, height: 180 });

    handle.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", shiftKey: true, bubbles: true }));
    expect(onResizeFrame).toHaveBeenCalledWith("f1", { x: 40, y: 40, width: 280, height: 140 });
  });

  it("does not commit tiny frame drag and handles pointercancel", () => {
    const onMoveFrame = vi.fn();
    const view = createCanvasView({ onMoveFrame });
    document.body.append(view.element);
    stubRect(view);
    view.render(makeGraph(), { kind: "frame", id: "f1" });
    const frame = view.element.querySelector<HTMLElement>(".canvas-frame")!;

    frame.dispatchEvent(pointerEvent("pointerdown", { clientX: 100, clientY: 100, pointerId: 1 }));
    viewport(view).dispatchEvent(pointerEvent("pointermove", { clientX: 101, clientY: 101, pointerId: 1 }));
    viewport(view).dispatchEvent(pointerEvent("pointerup", { clientX: 101, clientY: 101, pointerId: 1 }));
    expect(onMoveFrame).not.toHaveBeenCalled();

    frame.dispatchEvent(pointerEvent("pointerdown", { clientX: 100, clientY: 100, pointerId: 2 }));
    viewport(view).dispatchEvent(pointerEvent("pointermove", { clientX: 140, clientY: 140, pointerId: 2 }));
    viewport(view).dispatchEvent(new Event("pointercancel", { bubbles: true }));
    viewport(view).dispatchEvent(pointerEvent("pointerup", { clientX: 140, clientY: 140, pointerId: 2 }));
    expect(onMoveFrame).not.toHaveBeenCalled();
  });

  it("selects frame by keyboard focus target", () => {
    const onSelect = vi.fn();
    const view = createCanvasView({ onSelect });
    document.body.append(view.element);
    view.render(makeGraph(), { kind: "frame", id: "f1" });
    const frame = view.element.querySelector<HTMLElement>(".canvas-frame")!;
    frame.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(onSelect).toHaveBeenCalledWith({ kind: "frame", id: "f1" });
  });

  it("does not commit tiny frame resize", () => {
    const onResizeFrame = vi.fn();
    const view = createCanvasView({ onResizeFrame });
    document.body.append(view.element);
    stubRect(view);
    view.render(makeGraph(), { kind: "frame", id: "f1" });

    const handle = view.element.querySelector<HTMLElement>(".canvas-frame-resize")!;
    handle.dispatchEvent(pointerEvent("pointerdown", { clientX: 320, clientY: 220, pointerId: 2 }));
    viewport(view).dispatchEvent(pointerEvent("pointermove", { clientX: 321, clientY: 221, pointerId: 2 }));
    viewport(view).dispatchEvent(pointerEvent("pointerup", { clientX: 321, clientY: 221, pointerId: 2 }));
    expect(onResizeFrame).not.toHaveBeenCalled();
  });

  it("cancels frame resize on pointercancel", () => {
    const onResizeFrame = vi.fn();
    const view = createCanvasView({ onResizeFrame });
    document.body.append(view.element);
    stubRect(view);
    view.render(makeGraph(), { kind: "frame", id: "f1" });
    const handle = view.element.querySelector<HTMLElement>(".canvas-frame-resize")!;
    handle.dispatchEvent(pointerEvent("pointerdown", { clientX: 320, clientY: 220, pointerId: 2 }));
    viewport(view).dispatchEvent(pointerEvent("pointermove", { clientX: 360, clientY: 260, pointerId: 2 }));
    viewport(view).dispatchEvent(new Event("pointercancel", { bubbles: true }));
    viewport(view).dispatchEvent(pointerEvent("pointerup", { clientX: 360, clientY: 260, pointerId: 2 }));
    expect(onResizeFrame).not.toHaveBeenCalled();
  });

  it("routes keyboard undo to spatial handlers when a frame is selected after an edge mutation", () => {
    const handlers: CanvasHandlers = {
      onDeleteEdge: vi.fn(),
      onUndoNode: vi.fn(),
      onRedoNode: vi.fn(),
      onUndoEdge: vi.fn(),
      onRedoEdge: vi.fn(),
    };
    const graph = makeGraph();
    graph.edges = [
      {
        id: "e1",
        projectId: "p1",
        typeId: "mentions",
        sourceId: "n1",
        targetId: "n2",
        directed: true,
        properties: {},
      },
    ];
    const view = createCanvasView(handlers);
    document.body.append(view.element);
    view.render(graph, { kind: "edge", id: "e1" });

    // Edge deletion records lastMutationDomain=edge.
    const edgeGroup = view.element.querySelector<SVGGElement>('[data-edge-id="e1"]')!;
    edgeGroup.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true, cancelable: true }));
    expect(handlers.onDeleteEdge).toHaveBeenCalledWith("e1");

    // Select a frame (spatial context) and undo.
    view.render({ ...graph, edges: [] }, { kind: "frame", id: "f1" });
    viewport(view).dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true }));

    expect(handlers.onUndoNode).toHaveBeenCalledTimes(1);
    expect(handlers.onUndoEdge).not.toHaveBeenCalled();
  });

  it("ignores keydown when target is not an Element", () => {
    const view = createCanvasView();
    document.body.append(view.element);
    view.render(makeGraph(), null);
    const text = document.createTextNode("hi");
    viewport(view).appendChild(text);
    text.dispatchEvent(new KeyboardEvent("keydown", { key: "a", bubbles: true, cancelable: true }));
  });

  it("ignores pointerdown when target is not an Element", () => {
    const view = createCanvasView();
    document.body.append(view.element);
    view.render(makeGraph(), null);
    const text = document.createTextNode("hi");
    viewport(view).appendChild(text);
    text.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientX: 0, clientY: 0, button: 0 }));
  });

  it("restores frame focus on rerender and ignores move when selected frame is missing", () => {
    const onMoveFrame = vi.fn();
    const view = createCanvasView({ onMoveFrame });
    document.body.append(view.element);
    view.render(makeGraph(), { kind: "frame", id: "f1" });
    const frame = view.element.querySelector<HTMLElement>(".canvas-frame")!;
    frame.focus();

    view.render(makeGraph(), { kind: "frame", id: "f1" });
    expect(document.activeElement).toBe(view.element.querySelector<HTMLElement>(".canvas-frame"));

    const noFrames = { ...makeGraph(), frames: [] };
    view.render(noFrames, { kind: "frame", id: "f1" });
    viewport(view).dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true, cancelable: true }));
    expect(onMoveFrame).not.toHaveBeenCalled();
  });

  it("ignores Enter on a node card with no nodeId", () => {
    const view = createCanvasView();
    document.body.append(view.element);
    view.render(makeGraph(), null);
    const card = view.element.querySelector<HTMLElement>(".canvas-node-card")!;
    delete card.dataset.nodeId;
    card.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  });
});
