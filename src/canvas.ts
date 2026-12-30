import type { GraphNode, ProjectGraph } from "./contracts";
import type { OutlineSelection } from "./outline";

export const CANVAS_MIN_ZOOM = 0.1;
export const CANVAS_MAX_ZOOM = 4;

const KEYBOARD_STEP = 10;
const KEYBOARD_STEP_LARGE = KEYBOARD_STEP * 4;
const DRAG_THRESHOLD_PX = 3;
const KEYBOARD_ZOOM_FACTOR = 1.25;
const WHEEL_ZOOM_FACTOR = 1.1;
const DOT_STEP_PX = 24;
const DOT_FADE_ZOOM = 0.35;

export interface CanvasHandlers {
  onSelect?: (selection: OutlineSelection) => void;
  onMoveNode?: (nodeId: string, x: number, y: number) => void;
}

export interface CanvasView {
  element: HTMLElement; // <section class="canvas-view" role="region" aria-label="Narrative graph canvas">
  render(graph: ProjectGraph | null, selection: OutlineSelection | null): void;
}

const STATUS_LABELS: Record<GraphNode["status"], string> = {
  canon: "Canon",
  draft: "Draft",
  conflict: "Conflict",
};

const PRESET_CLASSES: Record<string, string> = {
  character: "badge-preset-character",
  scene: "badge-preset-scene",
  location: "badge-preset-location",
  event: "badge-preset-event",
  lore: "badge-preset-lore",
  note: "badge-preset-note",
};

function createEl<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function finiteOrZero(value: number): number {
  return Number.isFinite(value) ? value : 0;
}

function clampZoom(zoom: number): number {
  return Math.min(CANVAS_MAX_ZOOM, Math.max(CANVAS_MIN_ZOOM, zoom));
}

let patternIdCounter = 0;

interface NodeDrag {
  nodeId: string;
  startClientX: number;
  startClientY: number;
  lastClientX: number;
  lastClientY: number;
  startX: number;
  startY: number;
  moved: boolean;
}

interface PanDrag {
  startClientX: number;
  startClientY: number;
  startPanX: number;
  startPanY: number;
}

export function createCanvasView(handlers?: CanvasHandlers): CanvasView {
  const element = createEl("section", "canvas-view");
  element.setAttribute("role", "region");
  element.setAttribute("aria-label", "Narrative graph canvas");

  const viewport = createEl("div", "canvas-viewport");
  viewport.tabIndex = 0;
  viewport.setAttribute("aria-label", "Canvas viewport");
  const world = createEl("div", "canvas-world");
  const zoomLabel = createEl("span", "canvas-zoom-label");

  patternIdCounter += 1;
  const patternId = `canvas-dot-pattern-${patternIdCounter}`;
  const svgNamespace = "http://www.w3.org/2000/svg";
  const background = document.createElementNS(svgNamespace, "svg");
  background.setAttribute("class", "canvas-background");
  background.setAttribute("aria-hidden", "true");
  const defs = document.createElementNS(svgNamespace, "defs");
  const pattern = document.createElementNS(svgNamespace, "pattern");
  pattern.setAttribute("id", patternId);
  pattern.setAttribute("width", String(DOT_STEP_PX));
  pattern.setAttribute("height", String(DOT_STEP_PX));
  pattern.setAttribute("patternUnits", "userSpaceOnUse");
  const dot = document.createElementNS(svgNamespace, "circle");
  dot.setAttribute("cx", "1");
  dot.setAttribute("cy", "1");
  dot.setAttribute("r", "0.625");
  dot.style.fill = "var(--color-canvas-dot)";
  pattern.append(dot);
  defs.append(pattern);
  const patternRect = document.createElementNS(svgNamespace, "rect");
  patternRect.setAttribute("width", "100%");
  patternRect.setAttribute("height", "100%");
  patternRect.setAttribute("fill", `url(#${patternId})`);
  background.append(defs, patternRect);

  viewport.append(background, world);
  element.append(viewport, zoomLabel);

  let pan = { x: 0, y: 0 };
  let zoom = 1;
  let lastSelection: OutlineSelection | null = null;
  let lastNodes = new Map<string, { x: number; y: number }>();
  let nodeDrag: NodeDrag | null = null;
  let panDrag: PanDrag | null = null;

  function applyViewTransform(): void {
    world.style.transform = `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`;
    pattern.setAttribute(
      "patternTransform",
      `translate(${pan.x} ${pan.y}) scale(${zoom})`,
    );
    dot.setAttribute(
      "fill-opacity",
      zoom < DOT_FADE_ZOOM ? String(Math.max(0, zoom / DOT_FADE_ZOOM)) : "1",
    );
    zoomLabel.textContent = `${Math.round(zoom * 100)}%`;
  }

  function zoomAround(offsetX: number, offsetY: number, factor: number): void {
    const worldX = (offsetX - pan.x) / zoom;
    const worldY = (offsetY - pan.y) / zoom;
    zoom = clampZoom(zoom * factor);
    pan = { x: offsetX - worldX * zoom, y: offsetY - worldY * zoom };
    applyViewTransform();
  }

  function findCard(nodeId: string): HTMLElement | null {
    return (
      Array.from(world.querySelectorAll<HTMLElement>(".canvas-node-card")).find(
        (card) => card.dataset.nodeId === nodeId,
      ) ?? null
    );
  }

  function cardFromTarget(target: EventTarget | null): HTMLElement | null {
    if (!(target instanceof Element)) return null;
    const card = target.closest<HTMLElement>(".canvas-node-card");
    return card && viewport.contains(card) ? card : null;
  }

  function clientPosition(event: { clientX: number; clientY: number }): {
    x: number;
    y: number;
  } {
    return { x: finiteOrZero(event.clientX), y: finiteOrZero(event.clientY) };
  }

  function capturePointer(event: PointerEvent): void {
    try {
      if (typeof event.pointerId === "number") {
        viewport.setPointerCapture(event.pointerId);
      }
    } catch {
      return;
    }
  }

  viewport.addEventListener("pointerdown", (event) => {
    const button = (event as PointerEvent).button;
    if (typeof button === "number" && button !== 0) return;
    const { x, y } = clientPosition(event);
    const card = cardFromTarget(event.target);
    if (card) {
      const nodeId = card.dataset.nodeId;
      if (!nodeId) return;
      const node = lastNodes.get(nodeId);
      nodeDrag = {
        nodeId,
        startClientX: x,
        startClientY: y,
        lastClientX: x,
        lastClientY: y,
        startX: node?.x ?? 0,
        startY: node?.y ?? 0,
        moved: false,
      };
      panDrag = null;
      capturePointer(event);
      handlers?.onSelect?.({ kind: "node", id: nodeId });
      return;
    }
    capturePointer(event);
    panDrag = { startClientX: x, startClientY: y, startPanX: pan.x, startPanY: pan.y };
    nodeDrag = null;
  });

  viewport.addEventListener("pointermove", (event) => {
    const { x, y } = clientPosition(event);
    if (nodeDrag) {
      nodeDrag.lastClientX = x;
      nodeDrag.lastClientY = y;
      const dx = x - nodeDrag.startClientX;
      const dy = y - nodeDrag.startClientY;
      if (Math.hypot(dx, dy) > DRAG_THRESHOLD_PX) nodeDrag.moved = true;
      if (nodeDrag.moved) {
        const card = findCard(nodeDrag.nodeId);
        if (card) {
          card.style.left = `${nodeDrag.startX + dx / zoom}px`;
          card.style.top = `${nodeDrag.startY + dy / zoom}px`;
        }
      }
      return;
    }
    if (panDrag) {
      pan = {
        x: panDrag.startPanX + (x - panDrag.startClientX),
        y: panDrag.startPanY + (y - panDrag.startClientY),
      };
      applyViewTransform();
    }
  });

  viewport.addEventListener("pointerup", (event) => {
    const drag = nodeDrag;
    nodeDrag = null;
    panDrag = null;
    if (!drag) return;
    const rawX = event.clientX;
    const rawY = event.clientY;
    const x =
      typeof rawX === "number" && Number.isFinite(rawX) ? rawX : drag.lastClientX;
    const y =
      typeof rawY === "number" && Number.isFinite(rawY) ? rawY : drag.lastClientY;
    const dx = x - drag.startClientX;
    const dy = y - drag.startClientY;
    if (drag.moved || Math.hypot(dx, dy) > DRAG_THRESHOLD_PX) {
      handlers?.onMoveNode?.(drag.nodeId, drag.startX + dx / zoom, drag.startY + dy / zoom);
    }
  });

  viewport.addEventListener("pointercancel", () => {
    nodeDrag = null;
    panDrag = null;
  });

  viewport.addEventListener(
    "wheel",
    (event) => {
      const wheelEvent = event as WheelEvent;
      if (!wheelEvent.deltaY) return;
      const rect = viewport.getBoundingClientRect();
      const { x, y } = clientPosition(wheelEvent);
      zoomAround(
        x - rect.left,
        y - rect.top,
        wheelEvent.deltaY < 0 ? WHEEL_ZOOM_FACTOR : 1 / WHEEL_ZOOM_FACTOR,
      );
      event.preventDefault();
    },
    { passive: false },
  );

  viewport.addEventListener("keydown", (event) => {
    const target = event.target;
    if (target instanceof Element) {
      if (target.closest("input, textarea, select, [contenteditable]")) return;
      if ((target as HTMLElement).isContentEditable) return;
    }
    const key = event.key;
    const card = cardFromTarget(target);

    const isSpace =
      key === " " || key === "Spacebar" || key === "Space" || event.code === "Space";
    if (card && (key === "Enter" || isSpace)) {
      const nodeId = card.dataset.nodeId;
      if (!nodeId) return;
      if (key !== "Enter") event.preventDefault();
      handlers?.onSelect?.({ kind: "node", id: nodeId });
      return;
    }

    if (
      key === "ArrowLeft" ||
      key === "ArrowRight" ||
      key === "ArrowUp" ||
      key === "ArrowDown"
    ) {
      const nodeId =
        card?.dataset.nodeId ??
        (lastSelection?.kind === "node" ? lastSelection.id : null);
      if (!nodeId) return;
      const node = lastNodes.get(nodeId);
      if (!node) return;
      const step = event.shiftKey ? KEYBOARD_STEP_LARGE : KEYBOARD_STEP;
      const dx = key === "ArrowLeft" ? -step : key === "ArrowRight" ? step : 0;
      const dy = key === "ArrowUp" ? -step : key === "ArrowDown" ? step : 0;
      event.preventDefault();
      handlers?.onMoveNode?.(nodeId, node.x + dx, node.y + dy);
      return;
    }

    if (key === "+" || key === "=" || key === "-" || key === "_" || key === "0") {
      event.preventDefault();
      if (key === "0") {
        pan = { x: 0, y: 0 };
        zoom = 1;
        applyViewTransform();
        return;
      }
      const rect = viewport.getBoundingClientRect();
      zoomAround(
        rect.width / 2,
        rect.height / 2,
        key === "+" || key === "=" ? KEYBOARD_ZOOM_FACTOR : 1 / KEYBOARD_ZOOM_FACTOR,
      );
    }
  });

  applyViewTransform();

  return {
    element,
    render(graph, selection) {
      const active = document.activeElement;
      let focusedNodeId: string | null = null;
      if (active instanceof Element && element.contains(active)) {
        focusedNodeId =
          active.closest<HTMLElement>(".canvas-node-card")?.dataset.nodeId ?? null;
      }

      lastSelection = selection;
      const nodes = graph?.nodes ?? [];
      lastNodes = new Map(
        nodes.map((node) => [
          node.id,
          { x: finiteOrZero(node.x), y: finiteOrZero(node.y) },
        ]),
      );

      const selectedId = selection?.kind === "node" ? selection.id : null;
      const tabbableId =
        selectedId !== null && nodes.some((node) => node.id === selectedId)
          ? selectedId
          : (nodes[0]?.id ?? null);

      const cards = nodes.map((node) => {
        const selected = node.id === selectedId;
        const card = createEl("article", "canvas-node-card");
        if (selected) card.classList.add("canvas-node-card-selected");
        card.dataset.nodeId = node.id;
        card.dataset.selected = String(selected);
        card.setAttribute("aria-selected", String(selected));
        card.tabIndex = node.id === tabbableId ? 0 : -1;
        card.style.left = `${finiteOrZero(node.x)}px`;
        card.style.top = `${finiteOrZero(node.y)}px`;
        const presetLabel = node.presetType ?? "No preset";
        const presetClass = Object.hasOwn(PRESET_CLASSES, presetLabel)
          ? PRESET_CLASSES[presetLabel]
          : "badge-preset-custom";
        card.append(
          createEl("span", `canvas-node-preset badge ${presetClass}`, presetLabel),
          createEl("span", "canvas-node-title", node.title),
          createEl(
            "span",
            `canvas-node-status badge badge-status-${node.status}`,
            STATUS_LABELS[node.status],
          ),
        );
        return card;
      });

      world.replaceChildren(...cards);
      applyViewTransform();

      if (focusedNodeId !== null) {
        const restored =
          findCard(focusedNodeId) ??
          (selectedId !== null ? findCard(selectedId) : null) ??
          cards[0] ??
          null;
        restored?.focus();
      }
    },
  };
}
