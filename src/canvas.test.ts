// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { CANVAS_MAX_ZOOM, CANVAS_MIN_ZOOM, createCanvasView } from "./canvas";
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
        title: "Aria",
        presetType: "character",
        properties: {},
        tags: [],
        status: "canon",
        bodyMarkdown: "",
        x: 100,
        y: 200,
      },
      {
        id: "n2",
        projectId: "p1",
        title: "Porto",
        presetType: null,
        properties: {},
        tags: [],
        status: "draft",
        bodyMarkdown: "",
        x: 300,
        y: 400,
      },
    ],
    edges: [],
    edgeTypes: [...SEEDED_EDGE_TYPES],
    frames: [],
  };
}

function cards(view: { element: HTMLElement }): HTMLElement[] {
  return Array.from(view.element.querySelectorAll<HTMLElement>(".canvas-node-card"));
}

function viewport(view: { element: HTMLElement }): HTMLElement {
  return view.element.querySelector<HTMLElement>(".canvas-viewport")!;
}

function world(view: { element: HTMLElement }): HTMLElement {
  return view.element.querySelector<HTMLElement>(".canvas-world")!;
}

function stubRect(view: { element: HTMLElement }): void {
  const rect = {
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: 800,
    bottom: 600,
    width: 800,
    height: 600,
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

function wheelEvent(init: { clientX: number; clientY: number; deltaY: number }): MouseEvent {
  const event = new MouseEvent("wheel", {
    bubbles: true,
    cancelable: true,
    clientX: init.clientX,
    clientY: init.clientY,
  });
  Object.defineProperty(event, "deltaY", { value: init.deltaY });
  return event;
}

function keyboardEvent(key: string, init?: { shiftKey?: boolean }): MouseEvent {
  const event = new MouseEvent("keydown", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "key", { value: key });
  Object.defineProperty(event, "shiftKey", { value: init?.shiftKey ?? false });
  return event;
}

function parseTransform(view: { element: HTMLElement }): { x: number; y: number; zoom: number } {
  const transform = world(view).style.transform;
  const match = /translate\((-?[\d.]+)px,\s*(-?[\d.]+)px\)\s*scale\((-?[\d.]+)\)/.exec(
    transform,
  );
  expect(match, `transform: ${transform}`).not.toBeNull();
  return { x: Number(match![1]), y: Number(match![2]), zoom: Number(match![3]) };
}

afterEach(() => {
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

describe("createCanvasView render", () => {
  it("renders cards in graph order with badges, position, selection and roving tabindex", () => {
    const view = createCanvasView();
    expect(view.element.tagName).toBe("SECTION");
    expect(view.element.className).toBe("canvas-view");
    expect(view.element.getAttribute("role")).toBe("region");
    expect(view.element.getAttribute("aria-label")).toBe("Narrative graph canvas");

    const graph = makeGraph();
    graph.nodes[1].title = "Porto <script>alert(1)</script>";
    view.render(graph, { kind: "node", id: "n2" });

    const background = view.element.querySelector("svg.canvas-background");
    expect(background).not.toBeNull();
    expect(background!.getAttribute("aria-hidden")).toBe("true");
    expect(background!.querySelector("pattern")?.getAttribute("width")).toBe("24");
    expect(background!.querySelector("pattern")?.getAttribute("height")).toBe("24");
    expect(background!.querySelector("pattern")?.getAttribute("patternTransform")).toContain(
      "scale(1)",
    );
    expect(parseTransform(view)).toEqual({ x: 0, y: 0, zoom: 1 });
    expect(view.element.querySelector(".canvas-zoom-label")?.textContent).toBe("100%");

    const [first, second] = cards(view);
    expect(first.dataset.nodeId).toBe("n1");
    expect(second.dataset.nodeId).toBe("n2");
    expect(first.style.left).toBe("100px");
    expect(first.style.top).toBe("200px");
    expect(second.style.left).toBe("300px");
    expect(second.style.top).toBe("400px");
    expect(first.querySelector(".canvas-node-title")?.textContent).toBe("Aria");
    expect(second.querySelector(".canvas-node-title")?.textContent).toBe(
      "Porto <script>alert(1)</script>",
    );
    expect(second.querySelector("script")).toBeNull();
    expect(first.querySelector(".canvas-node-preset")?.textContent).toBe("character");
    expect(first.querySelector(".badge-preset-character")).not.toBeNull();
    expect(second.querySelector(".canvas-node-preset")?.textContent).toBe("No preset");
    expect(first.querySelector(".canvas-node-status")?.textContent).toBe("Canon");
    expect(first.querySelector(".badge-status-canon")).not.toBeNull();
    expect(second.querySelector(".badge-status-draft")?.textContent).toBe("Draft");

    expect(second.dataset.selected).toBe("true");
    expect(second.classList.contains("canvas-node-card-selected")).toBe(true);
    expect(second.getAttribute("aria-selected")).toBe("true");
    expect(first.dataset.selected).toBe("false");
    expect(first.getAttribute("aria-selected")).toBe("false");
    expect(second.tabIndex).toBe(0);
    expect(first.tabIndex).toBe(-1);
  });

  it("puts the tab stop on the first card when nothing is selected", () => {
    const view = createCanvasView();
    view.render(makeGraph(), null);
    expect(cards(view)[0].tabIndex).toBe(0);
    expect(cards(view)[1].tabIndex).toBe(-1);
    expect(cards(view).every((card) => card.dataset.selected === "false")).toBe(true);
  });

  it("renders no cards for null and empty graphs", () => {
    const view = createCanvasView();
    view.render(null, null);
    expect(cards(view)).toHaveLength(0);
    view.render(makeGraph(), null);
    expect(cards(view)).toHaveLength(2);
    view.render({ ...makeGraph(), nodes: [] }, null);
    expect(cards(view)).toHaveLength(0);
    expect(world(view).children).toHaveLength(0);
  });

  it("renders non-finite positions at 0,0", () => {
    const view = createCanvasView();
    const graph = makeGraph();
    graph.nodes[0].x = Number.NaN;
    graph.nodes[0].y = Number.POSITIVE_INFINITY;
    graph.nodes[1].y = Number.NEGATIVE_INFINITY;
    view.render(graph, null);
    expect(cards(view)[0].style.left).toBe("0px");
    expect(cards(view)[0].style.top).toBe("0px");
    expect(cards(view)[1].style.top).toBe("0px");
  });
});

describe("createCanvasView pointer interactions", () => {
  it("selects on card click without moving the node", () => {
    const handlers: CanvasHandlers = { onSelect: vi.fn(), onMoveNode: vi.fn() };
    const view = createCanvasView(handlers);
    view.render(makeGraph(), null);
    const title = cards(view)[0].querySelector(".canvas-node-title")!;

    title.dispatchEvent(pointerEvent("pointerdown", { clientX: 10, clientY: 10 }));
    title.dispatchEvent(pointerEvent("pointerup", { clientX: 10, clientY: 10 }));

    expect(handlers.onSelect).toHaveBeenCalledTimes(1);
    expect(handlers.onSelect).toHaveBeenCalledWith({ kind: "node", id: "n1" });
    expect(handlers.onMoveNode).not.toHaveBeenCalled();
  });

  it("ignores a small drag below the threshold", () => {
    const handlers: CanvasHandlers = { onSelect: vi.fn(), onMoveNode: vi.fn() };
    const view = createCanvasView(handlers);
    view.render(makeGraph(), null);
    const card = cards(view)[0];

    card.dispatchEvent(pointerEvent("pointerdown", { clientX: 10, clientY: 10 }));
    card.dispatchEvent(pointerEvent("pointermove", { clientX: 12, clientY: 10 }));
    expect(card.style.left).toBe("100px");
    card.dispatchEvent(pointerEvent("pointerup", { clientX: 12, clientY: 10 }));

    expect(handlers.onMoveNode).not.toHaveBeenCalled();
  });

  it("previews a drag and commits once on pointerup with world coordinates", () => {
    const handlers: CanvasHandlers = { onSelect: vi.fn(), onMoveNode: vi.fn() };
    const view = createCanvasView(handlers);
    view.render(makeGraph(), null);
    const card = cards(view)[0];

    card.dispatchEvent(pointerEvent("pointerdown", { clientX: 10, clientY: 10 }));
    card.dispatchEvent(pointerEvent("pointermove", { clientX: 60, clientY: 40 }));
    expect(card.style.left).toBe("150px");
    expect(card.style.top).toBe("230px");
    expect(handlers.onMoveNode).not.toHaveBeenCalled();

    card.dispatchEvent(pointerEvent("pointerup", { clientX: 60, clientY: 40 }));
    expect(handlers.onMoveNode).toHaveBeenCalledTimes(1);
    expect(handlers.onMoveNode).toHaveBeenCalledWith("n1", 150, 230);

    card.dispatchEvent(pointerEvent("pointermove", { clientX: 200, clientY: 200 }));
    card.dispatchEvent(pointerEvent("pointerup", { clientX: 200, clientY: 200 }));
    expect(handlers.onMoveNode).toHaveBeenCalledTimes(1);
  });

  it("previews on the re-rendered card after selection re-renders mid-drag", () => {
    const handlers: CanvasHandlers = { onSelect: vi.fn(), onMoveNode: vi.fn() };
    const view = createCanvasView(handlers);
    const graph = makeGraph();
    view.render(graph, null);
    const original = cards(view)[0];

    original.dispatchEvent(pointerEvent("pointerdown", { clientX: 0, clientY: 0 }));
    view.render(graph, { kind: "node", id: "n1" });
    const replacement = cards(view)[0];
    expect(replacement).not.toBe(original);

    replacement.dispatchEvent(pointerEvent("pointermove", { clientX: 25, clientY: 5 }));
    expect(replacement.style.left).toBe("125px");
    replacement.dispatchEvent(pointerEvent("pointerup", { clientX: 25, clientY: 5 }));
    expect(handlers.onMoveNode).toHaveBeenCalledWith("n1", 125, 205);
  });

  it("divides drag delta by zoom", () => {
    const handlers: CanvasHandlers = { onSelect: vi.fn(), onMoveNode: vi.fn() };
    const view = createCanvasView(handlers);
    view.render(makeGraph(), null);
    stubRect(view);
    viewport(view).dispatchEvent(keyboardEvent("+"));
    expect(parseTransform(view).zoom).toBeCloseTo(1.25);

    const card = cards(view)[0];
    card.dispatchEvent(pointerEvent("pointerdown", { clientX: 0, clientY: 0 }));
    card.dispatchEvent(pointerEvent("pointermove", { clientX: 100, clientY: 0 }));
    expect(Number.parseFloat(card.style.left)).toBeCloseTo(180);
    card.dispatchEvent(pointerEvent("pointerup", { clientX: 100, clientY: 0 }));
    expect(handlers.onMoveNode).toHaveBeenCalledWith("n1", 180, 200);
  });

  it("commits at the last move position when pointerup carries no coordinates", () => {
    const handlers: CanvasHandlers = { onSelect: vi.fn(), onMoveNode: vi.fn() };
    const view = createCanvasView(handlers);
    view.render(makeGraph(), null);
    const card = cards(view)[0];

    card.dispatchEvent(pointerEvent("pointerdown", { clientX: 10, clientY: 10 }));
    card.dispatchEvent(pointerEvent("pointermove", { clientX: 40, clientY: 25 }));
    card.dispatchEvent(new Event("pointerup", { bubbles: true }));

    expect(handlers.onMoveNode).toHaveBeenCalledWith("n1", 130, 215);
  });

  it("cancels a drag on pointercancel without committing", () => {
    const handlers: CanvasHandlers = { onSelect: vi.fn(), onMoveNode: vi.fn() };
    const view = createCanvasView(handlers);
    view.render(makeGraph(), null);
    const card = cards(view)[0];

    card.dispatchEvent(pointerEvent("pointerdown", { clientX: 0, clientY: 0 }));
    card.dispatchEvent(pointerEvent("pointermove", { clientX: 50, clientY: 0 }));
    card.dispatchEvent(pointerEvent("pointercancel", { clientX: 50, clientY: 0 }));
    card.dispatchEvent(pointerEvent("pointerup", { clientX: 50, clientY: 0 }));

    expect(handlers.onMoveNode).not.toHaveBeenCalled();
  });

  it("captures the pointer on card drag down so move/up retarget to the viewport", () => {
    const handlers: CanvasHandlers = { onSelect: vi.fn(), onMoveNode: vi.fn() };
    const view = createCanvasView(handlers);
    view.render(makeGraph(), null);
    const vp = viewport(view);
    const capture = vi.fn();
    vp.setPointerCapture = capture;

    cards(view)[0].dispatchEvent(
      pointerEvent("pointerdown", { clientX: 10, clientY: 10, pointerId: 42 }),
    );
    expect(capture).toHaveBeenCalledTimes(1);
    expect(capture).toHaveBeenCalledWith(42);

    vp.dispatchEvent(pointerEvent("pointermove", { clientX: 60, clientY: 40, pointerId: 42 }));
    vp.dispatchEvent(pointerEvent("pointerup", { clientX: 60, clientY: 40, pointerId: 42 }));

    expect(handlers.onMoveNode).toHaveBeenCalledTimes(1);
    expect(handlers.onMoveNode).toHaveBeenCalledWith("n1", 150, 230);
  });

  it("captures the pointer on background pan down so move/up retarget to the viewport", () => {
    const handlers: CanvasHandlers = { onSelect: vi.fn(), onMoveNode: vi.fn() };
    const view = createCanvasView(handlers);
    view.render(makeGraph(), { kind: "node", id: "n1" });
    const vp = viewport(view);
    const capture = vi.fn();
    vp.setPointerCapture = capture;
    const background = view.element.querySelector("svg.canvas-background")!;

    background.dispatchEvent(
      pointerEvent("pointerdown", { clientX: 10, clientY: 10, pointerId: 7 }),
    );
    expect(capture).toHaveBeenCalledTimes(1);
    expect(capture).toHaveBeenCalledWith(7);

    vp.dispatchEvent(pointerEvent("pointermove", { clientX: 60, clientY: 40, pointerId: 7 }));
    vp.dispatchEvent(pointerEvent("pointerup", { clientX: 60, clientY: 40, pointerId: 7 }));

    expect(parseTransform(view)).toEqual({ x: 50, y: 30, zoom: 1 });
    expect(handlers.onSelect).not.toHaveBeenCalled();
    expect(handlers.onMoveNode).not.toHaveBeenCalled();
  });

  it("still drags when setPointerCapture throws", () => {
    const handlers: CanvasHandlers = { onSelect: vi.fn(), onMoveNode: vi.fn() };
    const view = createCanvasView(handlers);
    view.render(makeGraph(), null);
    viewport(view).setPointerCapture = () => {
      throw new Error("capture unavailable");
    };
    const card = cards(view)[0];

    expect(() =>
      card.dispatchEvent(pointerEvent("pointerdown", { clientX: 10, clientY: 10, pointerId: 9 })),
    ).not.toThrow();
    card.dispatchEvent(pointerEvent("pointermove", { clientX: 40, clientY: 25, pointerId: 9 }));
    card.dispatchEvent(pointerEvent("pointerup", { clientX: 40, clientY: 25, pointerId: 9 }));

    expect(handlers.onSelect).toHaveBeenCalledWith({ kind: "node", id: "n1" });
    expect(handlers.onMoveNode).toHaveBeenCalledTimes(1);
    expect(handlers.onMoveNode).toHaveBeenCalledWith("n1", 130, 215);
  });

  it("still drags when setPointerCapture is absent and pointerId is present", () => {
    const handlers: CanvasHandlers = { onSelect: vi.fn(), onMoveNode: vi.fn() };
    const view = createCanvasView(handlers);
    view.render(makeGraph(), null);
    Object.defineProperty(viewport(view), "setPointerCapture", {
      value: undefined,
      configurable: true,
    });
    const card = cards(view)[0];

    expect(() =>
      card.dispatchEvent(pointerEvent("pointerdown", { clientX: 10, clientY: 10, pointerId: 3 })),
    ).not.toThrow();
    card.dispatchEvent(pointerEvent("pointermove", { clientX: 40, clientY: 25, pointerId: 3 }));
    card.dispatchEvent(pointerEvent("pointerup", { clientX: 40, clientY: 25, pointerId: 3 }));

    expect(handlers.onMoveNode).toHaveBeenCalledTimes(1);
    expect(handlers.onMoveNode).toHaveBeenCalledWith("n1", 130, 215);
  });

  it("ignores non-primary pointer buttons", () => {
    const handlers: CanvasHandlers = { onSelect: vi.fn(), onMoveNode: vi.fn() };
    const view = createCanvasView(handlers);
    view.render(makeGraph(), null);
    const card = cards(view)[0];

    card.dispatchEvent(
      pointerEvent("pointerdown", { clientX: 0, clientY: 0, button: 2 }),
    );
    card.dispatchEvent(pointerEvent("pointerup", { clientX: 50, clientY: 0 }));

    expect(handlers.onSelect).not.toHaveBeenCalled();
    expect(handlers.onMoveNode).not.toHaveBeenCalled();
  });

  it("pans on background drag without calling handlers", () => {
    const handlers: CanvasHandlers = { onSelect: vi.fn(), onMoveNode: vi.fn() };
    const view = createCanvasView(handlers);
    view.render(makeGraph(), { kind: "node", id: "n1" });
    const background = view.element.querySelector("svg.canvas-background")!;

    background.dispatchEvent(pointerEvent("pointerdown", { clientX: 10, clientY: 10 }));
    background.dispatchEvent(pointerEvent("pointermove", { clientX: 60, clientY: 40 }));
    expect(parseTransform(view)).toEqual({ x: 50, y: 30, zoom: 1 });
    expect(
      background
        .querySelector("pattern")!
        .getAttribute("patternTransform"),
    ).toContain("translate(50 30)");
    background.dispatchEvent(pointerEvent("pointerup", { clientX: 60, clientY: 40 }));

    expect(handlers.onSelect).not.toHaveBeenCalled();
    expect(handlers.onMoveNode).not.toHaveBeenCalled();
  });

  it("does not clear selection on a background click", () => {
    const handlers: CanvasHandlers = { onSelect: vi.fn(), onMoveNode: vi.fn() };
    const view = createCanvasView(handlers);
    view.render(makeGraph(), { kind: "node", id: "n1" });

    viewport(view).dispatchEvent(pointerEvent("pointerdown", { clientX: 5, clientY: 5 }));
    viewport(view).dispatchEvent(pointerEvent("pointerup", { clientX: 5, clientY: 5 }));

    expect(handlers.onSelect).not.toHaveBeenCalled();
    expect(cards(view)[0].dataset.selected).toBe("true");
  });
});

describe("createCanvasView wheel zoom", () => {
  it("zooms around the cursor keeping the world point fixed", () => {
    const view = createCanvasView();
    view.render(makeGraph(), null);
    stubRect(view);

    const event = wheelEvent({ clientX: 400, clientY: 300, deltaY: -100 });
    viewport(view).dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    const { x, y, zoom } = parseTransform(view);
    expect(zoom).toBeCloseTo(1.1);
    expect(x).toBeCloseTo(-40);
    expect(y).toBeCloseTo(-30);
    // World point under the cursor stays under the cursor.
    expect((400 - x) / zoom).toBeCloseTo(400);
    expect((300 - y) / zoom).toBeCloseTo(300);
    expect(view.element.querySelector(".canvas-zoom-label")?.textContent).toBe("110%");
  });

  it("ignores wheel events with zero deltaY", () => {
    const view = createCanvasView();
    view.render(makeGraph(), null);
    stubRect(view);

    viewport(view).dispatchEvent(wheelEvent({ clientX: 10, clientY: 10, deltaY: 0 }));

    expect(view.element.querySelector(".canvas-zoom-label")?.textContent).toBe("100%");
    expect(parseTransform(view)).toEqual({ x: 0, y: 0, zoom: 1 });
  });

  it("clamps zoom at the maximum and minimum", () => {
    const view = createCanvasView();
    view.render(makeGraph(), null);
    stubRect(view);

    for (let i = 0; i < 40; i += 1) {
      viewport(view).dispatchEvent(
        wheelEvent({ clientX: 400, clientY: 300, deltaY: -100 }),
      );
    }
    expect(parseTransform(view).zoom).toBe(CANVAS_MAX_ZOOM);
    expect(view.element.querySelector(".canvas-zoom-label")?.textContent).toBe("400%");

    for (let i = 0; i < 80; i += 1) {
      viewport(view).dispatchEvent(
        wheelEvent({ clientX: 400, clientY: 300, deltaY: 100 }),
      );
    }
    expect(parseTransform(view).zoom).toBeCloseTo(CANVAS_MIN_ZOOM);
    expect(view.element.querySelector(".canvas-zoom-label")?.textContent).toBe("10%");
  });
});

describe("createCanvasView keyboard", () => {
  it("moves a card with arrows, Shift for a larger step", () => {
    const handlers: CanvasHandlers = { onMoveNode: vi.fn() };
    const view = createCanvasView(handlers);
    view.render(makeGraph(), { kind: "node", id: "n1" });
    const card = cards(view)[0];

    const event = keyboardEvent("ArrowRight");
    card.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(handlers.onMoveNode).toHaveBeenCalledWith("n1", 110, 200);

    card.dispatchEvent(keyboardEvent("ArrowUp", { shiftKey: true }));
    expect(handlers.onMoveNode).toHaveBeenLastCalledWith("n1", 100, 160);

    card.dispatchEvent(keyboardEvent("ArrowLeft"));
    expect(handlers.onMoveNode).toHaveBeenLastCalledWith("n1", 90, 200);

    card.dispatchEvent(keyboardEvent("ArrowDown"));
    expect(handlers.onMoveNode).toHaveBeenLastCalledWith("n1", 100, 210);
  });

  it("moves the selected node with arrows dispatched on the viewport", () => {
    const handlers: CanvasHandlers = { onMoveNode: vi.fn() };
    const view = createCanvasView(handlers);
    view.render(makeGraph(), { kind: "node", id: "n2" });

    viewport(view).dispatchEvent(keyboardEvent("ArrowDown"));

    expect(handlers.onMoveNode).toHaveBeenCalledWith("n2", 300, 410);
  });

  it("does nothing for arrows when the selected node is missing", () => {
    const handlers: CanvasHandlers = { onMoveNode: vi.fn() };
    const view = createCanvasView(handlers);
    view.render(makeGraph(), { kind: "node", id: "missing" });

    const event = keyboardEvent("ArrowRight");
    viewport(view).dispatchEvent(event);

    expect(handlers.onMoveNode).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it("ignores keyboard input from editable targets inside the viewport", () => {
    const handlers: CanvasHandlers = { onSelect: vi.fn(), onMoveNode: vi.fn() };
    const view = createCanvasView(handlers);
    view.render(makeGraph(), { kind: "node", id: "n1" });
    const input = document.createElement("input");
    viewport(view).append(input);

    input.dispatchEvent(keyboardEvent("ArrowRight"));
    input.dispatchEvent(keyboardEvent("+"));

    expect(handlers.onMoveNode).not.toHaveBeenCalled();
    expect(view.element.querySelector(".canvas-zoom-label")?.textContent).toBe("100%");
  });

  it("selects with Enter and Space on a card, preventing default for Space", () => {
    const handlers: CanvasHandlers = { onSelect: vi.fn() };
    const view = createCanvasView(handlers);
    view.render(makeGraph(), null);
    const title = cards(view)[1].querySelector(".canvas-node-title")!;

    title.dispatchEvent(keyboardEvent("Enter"));
    expect(handlers.onSelect).toHaveBeenCalledWith({ kind: "node", id: "n2" });

    const space = keyboardEvent(" ");
    title.dispatchEvent(space);
    expect(handlers.onSelect).toHaveBeenCalledTimes(2);
    expect(space.defaultPrevented).toBe(true);

    title.dispatchEvent(keyboardEvent("Space"));
    expect(handlers.onSelect).toHaveBeenCalledTimes(3);
  });

  it("zooms with + and - and resets with 0 around the viewport center", () => {
    const view = createCanvasView();
    view.render(makeGraph(), null);
    stubRect(view);

    viewport(view).dispatchEvent(keyboardEvent("+"));
    expect(parseTransform(view).zoom).toBeCloseTo(1.25);
    expect(view.element.querySelector(".canvas-zoom-label")?.textContent).toBe("125%");
    // Zooming around the center (400, 300) moves pan to keep it fixed.
    expect(parseTransform(view).x).toBeCloseTo(-100);
    expect(parseTransform(view).y).toBeCloseTo(-75);

    viewport(view).dispatchEvent(keyboardEvent("-"));
    expect(parseTransform(view).zoom).toBeCloseTo(1);
    expect(parseTransform(view).x).toBeCloseTo(0);
    expect(parseTransform(view).y).toBeCloseTo(0);

    viewport(view).dispatchEvent(keyboardEvent("="));
    expect(parseTransform(view).zoom).toBeCloseTo(1.25);
    viewport(view).dispatchEvent(keyboardEvent("_"));
    expect(parseTransform(view).zoom).toBeCloseTo(1);

    viewport(view).dispatchEvent(keyboardEvent("+"));
    const reset = keyboardEvent("0");
    viewport(view).dispatchEvent(reset);
    expect(reset.defaultPrevented).toBe(true);
    expect(parseTransform(view)).toEqual({ x: 0, y: 0, zoom: 1 });
    expect(view.element.querySelector(".canvas-zoom-label")?.textContent).toBe("100%");
  });

  it("makes the viewport focusable so viewport-scope keys work without card focus", () => {
    const handlers: CanvasHandlers = { onMoveNode: vi.fn() };
    const view = createCanvasView(handlers);
    document.body.append(view.element);
    view.render(makeGraph(), { kind: "node", id: "n1" });
    stubRect(view);
    const vp = viewport(view);

    expect(vp.tabIndex).toBe(0);
    expect(vp.getAttribute("aria-label")).toBe("Canvas viewport");

    vp.focus();
    expect(document.activeElement).toBe(vp);

    view.render(makeGraph(), { kind: "node", id: "n1" });
    expect(document.activeElement).toBe(vp);

    vp.dispatchEvent(keyboardEvent("+"));
    expect(parseTransform(view).zoom).toBeCloseTo(1.25);

    const arrow = keyboardEvent("ArrowRight");
    vp.dispatchEvent(arrow);
    expect(arrow.target).toBe(vp);
    expect(handlers.onMoveNode).toHaveBeenCalledWith("n1", 110, 200);
  });

  it("leaves unhandled keys untouched", () => {
    const handlers: CanvasHandlers = { onSelect: vi.fn(), onMoveNode: vi.fn() };
    const view = createCanvasView(handlers);
    view.render(makeGraph(), { kind: "node", id: "n1" });

    const event = keyboardEvent("a");
    cards(view)[0].dispatchEvent(event);

    expect(event.defaultPrevented).toBe(false);
    expect(handlers.onSelect).not.toHaveBeenCalled();
    expect(handlers.onMoveNode).not.toHaveBeenCalled();
  });

  it("never calls handlers for pan and zoom", () => {
    const handlers: CanvasHandlers = { onSelect: vi.fn(), onMoveNode: vi.fn() };
    const view = createCanvasView(handlers);
    view.render(makeGraph(), null);
    stubRect(view);

    viewport(view).dispatchEvent(pointerEvent("pointerdown", { clientX: 0, clientY: 0 }));
    viewport(view).dispatchEvent(pointerEvent("pointermove", { clientX: 40, clientY: 20 }));
    viewport(view).dispatchEvent(pointerEvent("pointerup", { clientX: 40, clientY: 20 }));
    viewport(view).dispatchEvent(wheelEvent({ clientX: 40, clientY: 20, deltaY: -100 }));
    viewport(view).dispatchEvent(keyboardEvent("+"));
    viewport(view).dispatchEvent(keyboardEvent("0"));

    expect(handlers.onSelect).not.toHaveBeenCalled();
    expect(handlers.onMoveNode).not.toHaveBeenCalled();
  });
});

describe("createCanvasView re-render state", () => {
  it("preserves pan and zoom across re-renders", () => {
    const view = createCanvasView();
    view.render(makeGraph(), null);
    stubRect(view);

    viewport(view).dispatchEvent(keyboardEvent("+"));
    viewport(view).dispatchEvent(pointerEvent("pointerdown", { clientX: 0, clientY: 0 }));
    viewport(view).dispatchEvent(pointerEvent("pointermove", { clientX: 30, clientY: 15 }));
    viewport(view).dispatchEvent(pointerEvent("pointerup", { clientX: 30, clientY: 15 }));
    const before = parseTransform(view);

    view.render(makeGraph(), null);

    expect(parseTransform(view)).toEqual(before);
    expect(view.element.querySelector(".canvas-zoom-label")?.textContent).toBe("125%");
  });

  it("restores focus to the same node card after re-render", () => {
    const view = createCanvasView();
    document.body.append(view.element);
    view.render(makeGraph(), { kind: "node", id: "n2" });

    const before = cards(view)[1];
    before.focus();
    expect(document.activeElement).toBe(before);

    view.render(makeGraph(), { kind: "node", id: "n2" });

    const after = cards(view)[1];
    expect(after).not.toBe(before);
    expect(document.activeElement).toBe(after);
    expect((document.activeElement as HTMLElement).dataset.nodeId).toBe("n2");
  });

  it("falls back to the selected card when the focused node disappears", () => {
    const view = createCanvasView();
    document.body.append(view.element);
    view.render(makeGraph(), null);

    cards(view)[0].focus();
    expect((document.activeElement as HTMLElement).dataset.nodeId).toBe("n1");

    const graph = makeGraph();
    graph.nodes = graph.nodes.filter((node) => node.id !== "n1");
    view.render(graph, { kind: "node", id: "n2" });

    expect((document.activeElement as HTMLElement).dataset.nodeId).toBe("n2");
  });

  it("only keeps one set of listeners after repeated renders", () => {
    const handlers: CanvasHandlers = { onSelect: vi.fn(), onMoveNode: vi.fn() };
    const view = createCanvasView(handlers);
    view.render(makeGraph(), null);
    view.render(makeGraph(), null);
    view.render(makeGraph(), null);

    cards(view)[0].dispatchEvent(pointerEvent("pointerdown", { clientX: 0, clientY: 0 }));
    expect(handlers.onSelect).toHaveBeenCalledTimes(1);
  });
});

function makeEdgeGraph(): ProjectGraph {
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
    },
  ];
  return graph;
}

function edgeGroups(view: { element: HTMLElement }): SVGGElement[] {
  return Array.from(view.element.querySelectorAll<SVGGElement>(".canvas-edge"));
}

function edgeHit(edge: Element): SVGPathElement {
  return edge.querySelector<SVGPathElement>(".canvas-edge-hit")!;
}

function edgeLine(edge: Element): SVGPathElement {
  return edge.querySelector<SVGPathElement>(".canvas-edge-line")!;
}

describe("createCanvasView edges", () => {
  it("renders SVG edge connectors with labels and direction markers", () => {
    const graph = makeEdgeGraph();
    graph.edges.push({
      id: "e2",
      projectId: "p1",
      sourceId: "n2",
      targetId: "n1",
      typeId: "mentions",
      directed: false,
      properties: {},
    });
    const view = createCanvasView();
    view.render(graph, null);

    const groups = edgeGroups(view);
    expect(groups.map((g) => g.dataset.edgeId)).toEqual(["e1", "e2"]);

    const e1 = groups[0];
    expect(e1.getAttribute("role")).toBe("button");
    expect(e1.getAttribute("aria-label")).toBe("Edge causes from Aria to Porto");
    expect(e1.querySelector(".canvas-edge-label text")?.textContent).toBe("causes");
    expect(edgeLine(e1).getAttribute("marker-end")).toMatch(/^url\(#canvas-arrow-/);
    expect(edgeLine(e1).getAttribute("marker-end")).toContain("causes");

    const e2 = groups[1];
    expect(e2.querySelector(".canvas-edge-label text")?.textContent).toBe("mentions");
    expect(edgeLine(e2).getAttribute("marker-end")).toBeNull();

    const defs = view.element.querySelectorAll("marker");
    expect(defs.length).toBeGreaterThan(0);
  });

  it("renders parallel same-pair edges with distinct geometry and independent selection", () => {
    const graph = makeEdgeGraph();
    graph.edges.push({
      id: "e2",
      projectId: "p1",
      sourceId: "n1",
      targetId: "n2",
      typeId: "opposes",
      directed: true,
      properties: {},
    });
    const onSelect = vi.fn();
    const view = createCanvasView({ onSelect });
    view.render(graph, null);

    const groups = edgeGroups(view);
    expect(groups).toHaveLength(2);
    const d1 = edgeLine(groups[0]).getAttribute("d");
    const d2 = edgeLine(groups[1]).getAttribute("d");
    expect(d1).not.toBe(d2);
    expect(edgeHit(groups[0]).getAttribute("d")).toBe(d1);
    expect(edgeHit(groups[1]).getAttribute("d")).toBe(d2);

    edgeHit(groups[1]).dispatchEvent(pointerEvent("pointerdown", { clientX: 0, clientY: 0 }));
    expect(onSelect).toHaveBeenCalledWith({ kind: "edge", id: "e2" });
  });

  it("selects an edge on pointerdown without starting pan", () => {
    const onSelect = vi.fn();
    const view = createCanvasView({ onSelect });
    view.render(makeEdgeGraph(), null);

    const group = edgeGroups(view)[0];
    edgeHit(group).dispatchEvent(pointerEvent("pointerdown", { clientX: 10, clientY: 10 }));
    edgeHit(group).dispatchEvent(pointerEvent("pointermove", { clientX: 60, clientY: 60 }));
    edgeHit(group).dispatchEvent(pointerEvent("pointerup", { clientX: 60, clientY: 60 }));

    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith({ kind: "edge", id: "e1" });
    expect(parseTransform(view)).toEqual({ x: 0, y: 0, zoom: 1 });
  });

  it("creates an edge by dragging from a connect handle to a target node", async () => {
    const handlers: CanvasHandlers = {
      onSelect: vi.fn(),
      onMoveNode: vi.fn(),
      onCreateEdge: vi.fn().mockResolvedValue("e-new"),
    };
    const view = createCanvasView(handlers);
    view.render(makeGraph(), null);
    const handle = view.element.querySelector<HTMLElement>('.canvas-node-connect[data-node-id="n1"]')!;
    const targetCard = cards(view)[1];
    const originalElementFromPoint = document.elementFromPoint;
    document.elementFromPoint = vi.fn(() => targetCard);

    handle.dispatchEvent(pointerEvent("pointerdown", { clientX: 10, clientY: 10, pointerId: 1 }));
    viewport(view).dispatchEvent(pointerEvent("pointermove", { clientX: 80, clientY: 80, pointerId: 1 }));
    viewport(view).dispatchEvent(pointerEvent("pointerup", { clientX: 80, clientY: 80, pointerId: 1 }));

    await Promise.resolve();
    await Promise.resolve();

    expect(handlers.onMoveNode).not.toHaveBeenCalled();
    expect(handlers.onCreateEdge).toHaveBeenCalledTimes(1);
    expect(handlers.onCreateEdge).toHaveBeenCalledWith({
      sourceId: "n1",
      targetId: "n2",
      typeId: "causes",
    });
    expect(handlers.onSelect).toHaveBeenCalledWith({ kind: "edge", id: "e-new" });

    document.elementFromPoint = originalElementFromPoint;
  });

  it("cancels connect drag on invalid drop or Escape without mutation", async () => {
    const handlers: CanvasHandlers = {
      onCreateEdge: vi.fn().mockResolvedValue("e-new"),
    };
    const view = createCanvasView(handlers);
    view.render(makeGraph(), null);
    const handle = view.element.querySelector<HTMLElement>('.canvas-node-connect[data-node-id="n1"]')!;
    const originalElementFromPoint = document.elementFromPoint;
    document.elementFromPoint = vi.fn(() => viewport(view));

    handle.dispatchEvent(pointerEvent("pointerdown", { clientX: 10, clientY: 10, pointerId: 2 }));
    viewport(view).dispatchEvent(pointerEvent("pointermove", { clientX: 80, clientY: 80, pointerId: 2 }));
    viewport(view).dispatchEvent(pointerEvent("pointerup", { clientX: 80, clientY: 80, pointerId: 2 }));
    await Promise.resolve();
    expect(handlers.onCreateEdge).not.toHaveBeenCalled();

    // Escape cancels an armed click-connect.
    handle.dispatchEvent(pointerEvent("pointerdown", { clientX: 10, clientY: 10, pointerId: 3 }));
    viewport(view).dispatchEvent(pointerEvent("pointerup", { clientX: 10, clientY: 10, pointerId: 3 }));
    viewport(view).dispatchEvent(keyboardEvent("Escape"));
    expect(handlers.onCreateEdge).not.toHaveBeenCalled();
    document.elementFromPoint = originalElementFromPoint;
  });

  it("supports keyboard connect: C arms, arrows cycle target without moving node, Enter creates", async () => {
    const handlers: CanvasHandlers = {
      onMoveNode: vi.fn(),
      onCreateEdge: vi.fn().mockResolvedValue("e-k"),
      onSelect: vi.fn(),
    };
    const view = createCanvasView(handlers);
    view.render(makeGraph(), { kind: "node", id: "n1" });
    viewport(view).focus();

    viewport(view).dispatchEvent(keyboardEvent("c"));
    expect(view.element.querySelector(".canvas-connect-status")?.textContent).toContain("Connecting from Aria");

    // Arrow cycles target but must not move node.
    viewport(view).dispatchEvent(keyboardEvent("ArrowRight"));
    expect(handlers.onMoveNode).not.toHaveBeenCalled();
    expect(view.element.querySelector(".canvas-connect-status")?.textContent).toContain("Porto");

    viewport(view).dispatchEvent(keyboardEvent("Enter"));
    await Promise.resolve();
    await Promise.resolve();

    expect(handlers.onCreateEdge).toHaveBeenCalledWith({
      sourceId: "n1",
      targetId: "n2",
      typeId: "causes",
    });
    expect(handlers.onSelect).toHaveBeenCalledWith({ kind: "edge", id: "e-k" });
  });

  it("Escape cancels keyboard connect mode without creating", () => {
    const handlers: CanvasHandlers = { onCreateEdge: vi.fn(), onMoveNode: vi.fn() };
    const view = createCanvasView(handlers);
    view.render(makeGraph(), { kind: "node", id: "n1" });
    viewport(view).focus();

    viewport(view).dispatchEvent(keyboardEvent("c"));
    viewport(view).dispatchEvent(keyboardEvent("ArrowDown"));
    viewport(view).dispatchEvent(keyboardEvent("Escape"));
    viewport(view).dispatchEvent(keyboardEvent("Enter"));

    expect(handlers.onCreateEdge).not.toHaveBeenCalled();
    // connect mode cancelled, so Enter on viewport with node selected should not create
  });

  it("deletes a selected/focused edge with Delete/Backspace", () => {
    const onDeleteEdge = vi.fn();
    const view = createCanvasView({ onDeleteEdge });
    view.render(makeEdgeGraph(), { kind: "edge", id: "e1" });

    const group = edgeGroups(view)[0];
    group.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true, cancelable: true }));
    expect(onDeleteEdge).toHaveBeenCalledWith("e1");

    group.dispatchEvent(new KeyboardEvent("keydown", { key: "Backspace", bubbles: true, cancelable: true }));
    expect(onDeleteEdge).toHaveBeenCalledTimes(2);
  });

  it("routes undo/redo keyboard to edge handlers when edge selected, node handlers otherwise", () => {
    const handlers: CanvasHandlers = {
      onUndoNode: vi.fn(),
      onRedoNode: vi.fn(),
      onUndoEdge: vi.fn(),
      onRedoEdge: vi.fn(),
    };
    const view = createCanvasView(handlers);
    const graph = makeEdgeGraph();

    view.render(graph, { kind: "edge", id: "e1" });
    viewport(view).dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true }));
    expect(handlers.onUndoEdge).toHaveBeenCalledTimes(1);
    expect(handlers.onUndoNode).not.toHaveBeenCalled();

    viewport(view).dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true }));
    expect(handlers.onRedoEdge).toHaveBeenCalledTimes(1);
    expect(handlers.onRedoNode).not.toHaveBeenCalled();

    view.render(graph, { kind: "node", id: "n1" });
    viewport(view).dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true }));
    expect(handlers.onUndoNode).toHaveBeenCalledTimes(1);
    expect(handlers.onUndoEdge).toHaveBeenCalledTimes(1);

    viewport(view).dispatchEvent(new KeyboardEvent("keydown", { key: "y", ctrlKey: true, bubbles: true, cancelable: true }));
    expect(handlers.onRedoNode).toHaveBeenCalledTimes(1);
  });

  it("routes keyboard undo to edge handler after deleting a selected edge (selection cleared)", () => {
    const handlers: CanvasHandlers = {
      onDeleteEdge: vi.fn(),
      onUndoNode: vi.fn(),
      onUndoEdge: vi.fn(),
    };
    const view = createCanvasView(handlers);
    const graph = makeEdgeGraph();
    view.render(graph, { kind: "edge", id: "e1" });

    const group = edgeGroups(view)[0];
    group.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true, cancelable: true }));
    expect(handlers.onDeleteEdge).toHaveBeenCalledWith("e1");

    // Simulate main clearing selection after delete.
    view.render({ ...graph, edges: [] }, null);
    viewport(view).dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true }));
    expect(handlers.onUndoEdge).toHaveBeenCalledTimes(1);
    expect(handlers.onUndoNode).not.toHaveBeenCalled();
  });

  it("E key selects an edge for keyboard access when a node is selected", () => {
    const onSelect = vi.fn();
    const view = createCanvasView({ onSelect });
    const graph = makeEdgeGraph();
    view.render(graph, { kind: "node", id: "n1" });

    viewport(view).dispatchEvent(new KeyboardEvent("keydown", { key: "e", bubbles: true, cancelable: true }));
    expect(onSelect).toHaveBeenCalledWith({ kind: "edge", id: "e1" });
  });

  it("when edge is selected but a node card is focused, arrow keys move the focused node", () => {
    const onMoveNode = vi.fn();
    const onSelect = vi.fn();
    const graph = makeEdgeGraph();
    const view = createCanvasView({ onMoveNode, onSelect });
    document.body.append(view.element);
    view.render(graph, { kind: "edge", id: "e1" });
    const n1 = cards(view).find((c) => c.dataset.nodeId === "n1")!;
    n1.focus();

    n1.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
    expect(onMoveNode).toHaveBeenCalledWith("n1", 110, 200);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("keyboard create then Delete removes the new edge (focus moves to created edge)", async () => {
    const onCreateEdge = vi.fn(() => "e-new");
    const onDeleteEdge = vi.fn();
    const graph = makeEdgeGraph();
    const graphWithNew: ProjectGraph = {
      ...graph,
      edges: [
        ...graph.edges,
        {
          id: "e-new",
          projectId: "p1",
          sourceId: "n1",
          targetId: "n2",
          typeId: "causes",
          directed: true,
          properties: {},
        },
      ],
    };
    const onSelect = vi.fn((selection: { kind: "node" | "edge"; id: string }) => {
      if (selection.kind === "edge" && selection.id === "e-new") {
        view.render(graphWithNew, selection);
      }
    });
    const view = createCanvasView({ onCreateEdge, onDeleteEdge, onSelect });
    document.body.append(view.element);
    view.render(graph, { kind: "node", id: "n1" });
    const n1 = cards(view)[0];
    n1.focus();

    n1.dispatchEvent(new KeyboardEvent("keydown", { key: "c", bubbles: true, cancelable: true }));
    n1.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(onCreateEdge).toHaveBeenCalled();
    expect(onSelect).toHaveBeenCalledWith({ kind: "edge", id: "e-new" });

    const edgeGroup = edgeGroups(view).find((g) => g.dataset.edgeId === "e-new");
    expect(edgeGroup).toBeTruthy();
    expect(document.activeElement).toBe(edgeGroup);

    edgeGroup!.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true, cancelable: true }));
    expect(onDeleteEdge).toHaveBeenCalledWith("e-new");
  });

  it("preserves pan/zoom and restores edge focus/selection after re-render when edge still exists", () => {
    const view = createCanvasView();
    const graph = makeEdgeGraph();
    document.body.append(view.element);
    view.render(graph, { kind: "edge", id: "e1" });
    stubRect(view);

    viewport(view).dispatchEvent(keyboardEvent("+"));
    viewport(view).dispatchEvent(pointerEvent("pointerdown", { clientX: 0, clientY: 0 }));
    viewport(view).dispatchEvent(pointerEvent("pointermove", { clientX: 30, clientY: 15 }));
    viewport(view).dispatchEvent(pointerEvent("pointerup", { clientX: 30, clientY: 15 }));
    const before = parseTransform(view);

    const edge = edgeGroups(view)[0];
    edge.focus();
    expect(document.activeElement).toBe(edge);

    view.render(graph, { kind: "edge", id: "e1" });

    expect(parseTransform(view)).toEqual(before);
    const after = edgeGroups(view)[0];
    expect(after).not.toBe(edge);
    expect(document.activeElement).toBe(after);
    expect(after.dataset.edgeId).toBe("e1");
    expect(after.dataset.selected).toBe("true");
  });
});
