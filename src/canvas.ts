import type { EdgeAnchor, EdgeSide, GraphEdge, GraphNode, ProjectGraph } from "./contracts";
import type { EdgeCreateFields, EdgeEditFields } from "./edges";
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
const DEFAULT_CARD_WIDTH = 180;
const DEFAULT_CARD_HEIGHT = 72;
const PARALLEL_EDGE_SPACING = 18;
const EDGE_HIT_STROKE = 12;
const LOOP_SIZE = 44;
const LOOP_GAP = 18;

export interface CanvasHandlers {
  onSelect?: (selection: OutlineSelection) => void;
  onMoveNode?: (nodeId: string, x: number, y: number) => void;
  onCreateEdge?: (fields: EdgeCreateFields) => Promise<string | null> | string | null | void;
  onUpdateEdge?: (edgeId: string, fields: EdgeEditFields) => Promise<boolean> | boolean | void;
  onDeleteEdge?: (edgeId: string) => Promise<boolean> | boolean | void;
  onUndoNode?: () => void;
  onRedoNode?: () => void;
  onUndoEdge?: () => void;
  onRedoEdge?: () => void;
}

export interface CanvasView {
  element: HTMLElement; // <section class="canvas-view" role="region" aria-label="Narrative graph canvas">
  render(graph: ProjectGraph | null, selection: OutlineSelection | null): void;
  setEdgeToolActive(active: boolean): void;
  isEdgeToolActive(): boolean;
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

const EDGE_COLOR_VARS: Record<string, string> = {
  causes: "var(--color-edge-causes)",
  "located-in": "var(--color-edge-located-in)",
  "allied-with": "var(--color-edge-allied-with)",
  precedes: "var(--color-edge-precedes)",
  opposes: "var(--color-edge-opposes)",
  mentions: "var(--color-edge-mentions)",
};

function edgeColor(typeId: string): string {
  return EDGE_COLOR_VARS[typeId] ?? "var(--color-edge-custom)";
}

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

let viewIdCounter = 0;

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

interface ConnectDrag {
  sourceId: string;
  pointerId: number | null;
  startClientX: number;
  startClientY: number;
  lastClientX: number;
  lastClientY: number;
  moved: boolean;
}

interface HandleDrag {
  edgeId: string;
  kind: "source" | "target" | "bend";
  pointerId: number | null;
}

interface CardBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

function isFinitePositive(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

function resolveCardBox(
  node: { x: number; y: number },
  card: HTMLElement | null,
): CardBox {
  const width =
    card && isFinitePositive(card.offsetWidth) ? card.offsetWidth : DEFAULT_CARD_WIDTH;
  const height =
    card && isFinitePositive(card.offsetHeight) ? card.offsetHeight : DEFAULT_CARD_HEIGHT;
  return { x: finiteOrZero(node.x), y: finiteOrZero(node.y), width, height };
}

function cardCenter(box: CardBox): { x: number; y: number } {
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

function intersectRect(
  box: CardBox,
  target: { x: number; y: number },
): { x: number; y: number } {
  const c = cardCenter(box);
  const dx = target.x - c.x;
  const dy = target.y - c.y;
  if (dx === 0 && dy === 0) return { x: c.x, y: box.y + box.height };
  const hx = box.width / 2;
  const hy = box.height / 2;
  const sx = dx === 0 ? Number.POSITIVE_INFINITY : hx / Math.abs(dx);
  const sy = dy === 0 ? Number.POSITIVE_INFINITY : hy / Math.abs(dy);
  const t = Math.min(sx, sy);
  return { x: c.x + dx * t, y: c.y + dy * t };
}

function edgeKey(a: string, b: string): string {
  return a < b ? `${a}\0${b}` : `${b}\0${a}`;
}

function pairOffsets(count: number): number[] {
  if (count <= 1) return [0];
  const mid = (count - 1) / 2;
  return Array.from({ length: count }, (_, i) => (i - mid) * PARALLEL_EDGE_SPACING);
}

function quadPath(
  start: { x: number; y: number },
  end: { x: number; y: number },
  offset: number,
): string {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const mx = (start.x + end.x) / 2 + nx * offset;
  const my = (start.y + end.y) / 2 + ny * offset;
  return `M ${start.x} ${start.y} Q ${mx} ${my} ${end.x} ${end.y}`;
}

function loopPath(box: CardBox, offset: number): string {
  const x = box.x + box.width;
  const y = box.y + box.height / 2;
  const s = LOOP_SIZE + Math.abs(offset);
  const g = LOOP_GAP + Math.max(0, offset);
  return `M ${x} ${y - g / 2} C ${x + s} ${y - g - s / 2} ${x + s} ${y + g + s / 2} ${x} ${y + g / 2}`;
}

function quadControlPoint(
  start: { x: number; y: number },
  end: { x: number; y: number },
  offset: number,
): { x: number; y: number } {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  return {
    x: (start.x + end.x) / 2 + nx * offset,
    y: (start.y + end.y) / 2 + ny * offset,
  };
}

function labelPoint(
  start: { x: number; y: number },
  end: { x: number; y: number },
  offset: number,
): { x: number; y: number } {
  const c = quadControlPoint(start, end, offset);
  // quadratic bezier point at t=0.5 is (s + 2c + e)/4
  return {
    x: (start.x + 2 * c.x + end.x) / 4,
    y: (start.y + 2 * c.y + end.y) / 4,
  };
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function pointOnSide(box: CardBox, anchor: EdgeAnchor): { x: number; y: number } {
  const t = clamp01(anchor.t);
  switch (anchor.side) {
    case "top":
      return { x: box.x + box.width * t, y: box.y };
    case "right":
      return { x: box.x + box.width, y: box.y + box.height * t };
    case "bottom":
      return { x: box.x + box.width * t, y: box.y + box.height };
    case "left":
      return { x: box.x, y: box.y + box.height * t };
  }
}

function nearestAnchor(box: CardBox, point: { x: number; y: number }): EdgeAnchor {
  const px = point.x;
  const py = point.y;
  const left = box.x;
  const right = box.x + box.width;
  const top = box.y;
  const bottom = box.y + box.height;
  const candidates: { side: EdgeSide; t: number; dist: number }[] = [
    { side: "top", t: (px - left) / (box.width || 1), dist: Math.abs(py - top) },
    { side: "bottom", t: (px - left) / (box.width || 1), dist: Math.abs(py - bottom) },
    { side: "left", t: (py - top) / (box.height || 1), dist: Math.abs(px - left) },
    { side: "right", t: (py - top) / (box.height || 1), dist: Math.abs(px - right) },
  ];
  let best = candidates[0]!;
  for (const c of candidates) {
    if (c.dist < best.dist) best = c;
  }
  // Clamp t to keep anchor on the visible border segment.
  return { side: best.side, t: clamp01(best.t) };
}

function resolveAnchorPoint(
  box: CardBox,
  anchor: EdgeAnchor | undefined,
  toward: { x: number; y: number },
): { x: number; y: number } {
  if (anchor) return pointOnSide(box, anchor);
  return intersectRect(box, toward);
}

function bendFromPoint(
  start: { x: number; y: number },
  end: { x: number; y: number },
  point: { x: number; y: number },
): number {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const mx = (start.x + end.x) / 2;
  const my = (start.y + end.y) / 2;
  // control point C = midpoint + n*offset; bezier(0.5) B = (s + 2C + e)/4 = midpoint + n*offset/2
  // => offset = 2 * dot(B - midpoint, n)
  return 2 * ((point.x - mx) * nx + (point.y - my) * ny);
}

function loopBendFromPoint(box: CardBox, point: { x: number; y: number }): number {
  // loopPath uses s = LOOP_SIZE + abs(offset), g = LOOP_GAP + max(0, offset)
  // Handle is placed roughly at the loop apex; use x distance from right edge as main signal.
  const baseX = box.x + box.width + LOOP_SIZE;
  const baseY = box.y + box.height / 2;
  const dx = point.x - baseX;
  const dy = point.y - baseY;
  // prefer horizontal pull; include vertical as a small signed tweak
  return dx + dy * 0.2;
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
  const connectStatus = createEl("div", "canvas-connect-status");
  connectStatus.setAttribute("aria-live", "polite");
  connectStatus.setAttribute("aria-atomic", "true");
  connectStatus.setAttribute("role", "status");

  viewIdCounter += 1;
  const patternId = `canvas-dot-pattern-${viewIdCounter}`;
  const markerPrefix = `canvas-arrow-${viewIdCounter}`;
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
  element.append(viewport, zoomLabel, connectStatus);
  viewport.dataset.edgeTool = "false";

  let pan = { x: 0, y: 0 };
  let zoom = 1;
  let lastSelection: OutlineSelection | null = null;
  let lastGraph: ProjectGraph | null = null;
  let lastMutationDomain: "node" | "edge" | null = null;
  let lastNodes = new Map<string, { x: number; y: number }>();
  let nodeDrag: NodeDrag | null = null;
  let panDrag: PanDrag | null = null;
  let connectSourceId: string | null = null;
  let connectTargetId: string | null = null;
  let connectDrag: ConnectDrag | null = null;
  let connectClickArmed = false;
  let edgeToolActive = false;
  let edgeToolSourceId: string | null = null;
  let edgeToolSourceAnchor: EdgeAnchor | null = null;
  let handleDrag: HandleDrag | null = null;
  let spaceHeld = false;

  function applyViewTransform(): void {
    world.style.transform = `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`;

    pattern.setAttribute("patternTransform", `translate(${pan.x} ${pan.y}) scale(${1 / zoom})`);
    const opacity = Math.min(1, Math.max(0.35, (zoom - 0.1) / DOT_FADE_ZOOM));
    pattern.style.opacity = opacity.toFixed(3);
    zoomLabel.textContent = `${Math.round(zoom * 100)}%`;
  }

  function cardFromTarget(target: EventTarget | null): HTMLElement | null {
    if (!(target instanceof Element)) return null;
    return target.closest<HTMLElement>(".canvas-node-card");
  }

  function edgeFromTarget(target: EventTarget | null): HTMLElement | null {
    if (!(target instanceof Element)) return null;
    return target.closest<HTMLElement>(".canvas-edge");
  }

  function connectHandleFromTarget(target: EventTarget | null): HTMLElement | null {
    if (!(target instanceof Element)) return null;
    return target.closest<HTMLElement>(".canvas-node-connect");
  }

  function findCard(nodeId: string): HTMLElement | null {
    return (
      Array.from(world.querySelectorAll<HTMLElement>(".canvas-node-card")).find(
        (node) => node.dataset.nodeId === nodeId,
      ) ?? null
    );
  }

  function findEdgeGroup(edgeId: string): SVGGElement | null {
    return (
      Array.from(world.querySelectorAll<SVGGElement>(".canvas-edge")).find(
        (node) => node.dataset.edgeId === edgeId,
      ) ?? null
    );
  }

  function capturePointer(event: { pointerId?: number }): void {
    if (typeof event.pointerId !== "number") return;
    const viewportWithCapture = viewport as HTMLElement & {
      setPointerCapture?: (pointerId: number) => void;
    };
    if (typeof viewportWithCapture.setPointerCapture !== "function") return;
    try {
      viewportWithCapture.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is a progressive enhancement; dragging still works without it.
    }
  }

  function releasePointer(pointerId: number | null): void {
    if (pointerId === null) return;
    const vp = viewport as HTMLElement & { releasePointerCapture?: (pointerId: number) => void; hasPointerCapture?: (pointerId: number) => boolean };
    try {
      if (vp.hasPointerCapture?.(pointerId) === false) return;
      vp.releasePointerCapture?.(pointerId);
    } catch {
      // ignore
    }
  }

  function clientPosition(event: { clientX: number; clientY: number }): {
    x: number;
    y: number;
  } {
    return {
      x: Number.isFinite(event.clientX) ? event.clientX : 0,
      y: Number.isFinite(event.clientY) ? event.clientY : 0,
    };
  }

  function worldPoint(clientX: number, clientY: number): { x: number; y: number } {
    const rect = viewport.getBoundingClientRect();
    return {
      x: (clientX - rect.left - pan.x) / zoom,
      y: (clientY - rect.top - pan.y) / zoom,
    };
  }

  function zoomAround(originX: number, originY: number, factor: number): void {
    const nextZoom = clampZoom(zoom * factor);
    if (nextZoom === zoom) return;
    const worldX = (originX - pan.x) / zoom;
    const worldY = (originY - pan.y) / zoom;
    zoom = nextZoom;
    pan = {
      x: originX - worldX * zoom,
      y: originY - worldY * zoom,
    };
    applyViewTransform();
  }

  function nodeTitle(nodeId: string): string {
    return lastGraph?.nodes.find((n) => n.id === nodeId)?.title ?? nodeId;
  }

  function edgeTypeName(typeId: string): string {
    return lastGraph?.edgeTypes.find((t) => t.id === typeId)?.name ?? typeId;
  }

  function orderedNodes(): GraphNode[] {
    return lastGraph?.nodes ?? [];
  }

  function orderedEdges(): GraphEdge[] {
    return lastGraph?.edges ?? [];
  }

  function setConnectStatus(text: string): void {
    connectStatus.textContent = text;
  }

  function clearConnectTargetHighlight(): void {
    for (const card of Array.from(
      world.querySelectorAll<HTMLElement>(".canvas-node-card-connect-target"),
    )) {
      card.classList.remove("canvas-node-card-connect-target");
    }
  }

  function setConnectTarget(nodeId: string | null): void {
    connectTargetId = nodeId;
    clearConnectTargetHighlight();
    if (nodeId) {
      findCard(nodeId)?.classList.add("canvas-node-card-connect-target");
    }
  }

  function updateConnectStatus(): void {
    if (!connectSourceId) return;
    const source = nodeTitle(connectSourceId);
    const target = connectTargetId ? nodeTitle(connectTargetId) : null;
    setConnectStatus(
      target
        ? `Connecting from ${source} to ${target}. Enter to connect, Escape to cancel.`
        : `Connecting from ${source}. Click a target node or press Escape to cancel.`,
    );
  }

  function edgeToolIdleStatus(): string {
    return "Edge tool active. Click a node border to set source, then click another node border to connect.";
  }

  function syncEdgeToolStatus(): void {
    if (!edgeToolActive) return;
    if (edgeToolSourceId) {
      setConnectStatus(
        `Edge tool: source ${nodeTitle(edgeToolSourceId)} selected. Click a node border to connect.`,
      );
    } else {
      setConnectStatus(edgeToolIdleStatus());
    }
  }

  function clearEdgeToolSource(): void {
    edgeToolSourceId = null;
    edgeToolSourceAnchor = null;
    setConnectTarget(null);
    removeConnectPreview();
    if (edgeToolActive) syncEdgeToolStatus();
  }

  function cancelConnect(): void {
    connectSourceId = null;
    connectClickArmed = false;
    connectDrag = null;
    setConnectTarget(null);
    removeConnectPreview();
    if (edgeToolActive) syncEdgeToolStatus();
    else setConnectStatus("");
  }

  function armConnectClick(sourceId: string): void {
    connectSourceId = sourceId;
    connectClickArmed = true;
    connectDrag = null;
    const nodes = orderedNodes().filter((n) => n.id !== sourceId);
    setConnectTarget(nodes[0]?.id ?? null);
    updateConnectStatus();
  }

  function beginConnectDrag(sourceId: string, pointerId: number | null, clientX: number, clientY: number): void {
    connectSourceId = sourceId;
    connectClickArmed = false;
    connectDrag = {
      sourceId,
      pointerId,
      startClientX: clientX,
      startClientY: clientY,
      lastClientX: clientX,
      lastClientY: clientY,
      moved: false,
    };
    setConnectTarget(null);
    updateConnectStatus();
  }

  function removeConnectPreview(): void {
    world.querySelector(".canvas-connect-preview")?.remove();
  }

  function updateConnectPreview(clientX: number, clientY: number): void {
    const sourceId = connectSourceId ?? "";
    const sourceNode = lastGraph?.nodes.find((n) => n.id === sourceId) ?? null;
    if (!sourceNode) {
      removeConnectPreview();
      return;
    }
    const sourceBox = resolveCardBox(sourceNode, findCard(sourceId));
    const targetPoint = worldPoint(clientX, clientY);
    const start = intersectRect(sourceBox, targetPoint);
    const d = `M ${start.x} ${start.y} L ${targetPoint.x} ${targetPoint.y}`;
    let preview = world.querySelector<SVGPathElement>(".canvas-connect-preview");
    if (!preview) {
      const svg = ensureEdgeLayer();
      preview = document.createElementNS("http://www.w3.org/2000/svg", "path");
      preview.setAttribute("class", "canvas-connect-preview");
      preview.setAttribute("fill", "none");
      svg.append(preview);
    }
    preview.setAttribute("d", d);
  }

  async function completeConnect(targetId: string): Promise<void> {
    const sourceId = connectSourceId;
    if (!sourceId) return;
    if (targetId === sourceId) return;
    const graph = lastGraph;
    if (!graph) return;
    const defaultTypeId = graph.edgeTypes[0]?.id;
    if (!defaultTypeId) {
      cancelConnect();
      return;
    }
    // Clear connect state before awaiting to prevent double-submit on rapid Enter.
    cancelConnect();
    try {
      const result = handlers?.onCreateEdge?.({
        sourceId,
        targetId,
        typeId: defaultTypeId,
      });
      const createdId = await Promise.resolve(result);
      if (typeof createdId === "string" && createdId) {
        lastMutationDomain = "edge";
        handlers?.onSelect?.({ kind: "edge", id: createdId });
        queueMicrotask(() => moveFocusToEdge(createdId));
      }
    } catch {
      // create handler reported error; connect already cancelled
    }
  }

  function ensureEdgeLayer(): SVGSVGElement {
    let layer = world.querySelector<SVGSVGElement>(".canvas-edge-layer");
    if (!layer) {
      layer = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      layer.setAttribute("class", "canvas-edge-layer");
      layer.setAttribute("aria-hidden", "true");
      layer.style.overflow = "visible";
      world.prepend(layer);
    }
    return layer;
  }

  function markerIdFor(typeId: string): string {
    const safe = typeId.replace(/[^a-zA-Z0-9_-]/g, "_") || "edge";
    return `${markerPrefix}-${safe}`;
  }

  function ensureMarkers(defsEl: SVGDefsElement, typeIds: readonly string[]): void {
    defsEl.replaceChildren();
    for (const typeId of typeIds) {
      const marker = document.createElementNS("http://www.w3.org/2000/svg", "marker");
      marker.setAttribute("id", markerIdFor(typeId));
      marker.setAttribute("viewBox", "0 0 10 10");
      marker.setAttribute("refX", "9");
      marker.setAttribute("refY", "5");
      marker.setAttribute("markerWidth", "7");
      marker.setAttribute("markerHeight", "7");
      marker.setAttribute("orient", "auto");
      marker.setAttribute("markerUnits", "strokeWidth");
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", "M 0 1 L 10 5 L 0 9 z");
      path.setAttribute("fill", edgeColor(typeId));
      marker.append(path);
      defsEl.append(marker);
    }
  }

  function edgeLabelGroup(text: string, x: number, y: number): SVGGElement {
    const g = document.createElementNS("http://www.w3.org/2000/svg", "g");
    g.setAttribute("class", "canvas-edge-label");
    const rect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    const label = document.createElementNS("http://www.w3.org/2000/svg", "text");
    label.textContent = text;
    label.setAttribute("x", String(x));
    label.setAttribute("y", String(y));
    label.setAttribute("text-anchor", "middle");
    label.setAttribute("dominant-baseline", "middle");
    // Approximate label box; happy-dom has no real text metrics.
    const padX = 6;
    const padY = 3;
    const width = Math.max(24, text.length * 6.2 + padX * 2);
    const height = 18 + padY;
    rect.setAttribute("x", String(x - width / 2));
    rect.setAttribute("y", String(y - height / 2));
    rect.setAttribute("width", String(width));
    rect.setAttribute("height", String(height));
    rect.setAttribute("rx", "4");
    rect.setAttribute("ry", "4");
    g.append(rect, label);
    return g;
  }

  function buildEdgeLayer(graph: ProjectGraph, selection: OutlineSelection | null): SVGSVGElement {
    const layer = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    layer.setAttribute("class", "canvas-edge-layer");
    layer.setAttribute("aria-hidden", "false");
    layer.style.overflow = "visible";

    const defsEl = document.createElementNS("http://www.w3.org/2000/svg", "defs");
    const typeIds = Array.from(new Set(graph.edges.map((e) => e.typeId)));
    ensureMarkers(defsEl, typeIds);
    layer.append(defsEl);

    const nodesById = new Map(graph.nodes.map((n) => [n.id, n]));
    const groups = new Map<string, GraphEdge[]>();
    for (const edge of graph.edges) {
      const key = edgeKey(edge.sourceId, edge.targetId);
      const list = groups.get(key);
      if (list) list.push(edge);
      else groups.set(key, [edge]);
    }
    const offsetsByEdge = new Map<string, number>();
    for (const list of groups.values()) {
      const offsets = pairOffsets(list.length);
      list.forEach((edge, index) => {
        offsetsByEdge.set(edge.id, offsets[index] ?? 0);
      });
    }

    for (const edge of graph.edges) {
      const sourceNode = nodesById.get(edge.sourceId);
      const targetNode = nodesById.get(edge.targetId);
      if (!sourceNode || !targetNode) continue;

      const sourceBox = resolveCardBox(sourceNode, findCard(edge.sourceId));
      const targetBox = resolveCardBox(targetNode, findCard(edge.targetId));
      const autoOffset = offsetsByEdge.get(edge.id) ?? 0;
      const offset = edge.bend ?? autoOffset;
      const typeName = edgeTypeName(edge.typeId);
      const color = edgeColor(edge.typeId);
      const selected = selection?.kind === "edge" && selection.id === edge.id;

      const g = document.createElementNS("http://www.w3.org/2000/svg", "g");
      g.setAttribute("class", `canvas-edge canvas-edge-type-${edge.typeId.replace(/[^a-zA-Z0-9_-]/g, "_")}`);
      g.dataset.edgeId = edge.id;
      g.dataset.edgeType = edge.typeId;
      g.dataset.sourceId = edge.sourceId;
      g.dataset.targetId = edge.targetId;
      g.dataset.selected = String(selected);
      if (selected) g.classList.add("canvas-edge-selected");
      g.setAttribute("role", "button");
      g.tabIndex = -1;
      g.setAttribute(
        "aria-label",
        `Edge ${typeName} from ${nodeTitle(edge.sourceId)} to ${nodeTitle(edge.targetId)}`,
      );

      let d: string;
      let label: { x: number; y: number };
      let startPoint: { x: number; y: number };
      let endPoint: { x: number; y: number };
      if (edge.sourceId === edge.targetId) {
        d = loopPath(sourceBox, offset);
        const x = sourceBox.x + sourceBox.width + LOOP_SIZE + Math.abs(offset);
        const y = sourceBox.y + sourceBox.height / 2 + offset * 0.2;
        label = { x, y };
        startPoint = { x: sourceBox.x + sourceBox.width, y: sourceBox.y + sourceBox.height / 2 };
        endPoint = startPoint;
      } else {
        const sc = cardCenter(sourceBox);
        const tc = cardCenter(targetBox);
        startPoint = resolveAnchorPoint(sourceBox, edge.sourceAnchor, edge.targetAnchor ? pointOnSide(targetBox, edge.targetAnchor) : tc);
        endPoint = resolveAnchorPoint(targetBox, edge.targetAnchor, edge.sourceAnchor ? pointOnSide(sourceBox, edge.sourceAnchor) : sc);
        d = quadPath(startPoint, endPoint, offset);
        label = labelPoint(startPoint, endPoint, offset);
      }

      const hit = document.createElementNS("http://www.w3.org/2000/svg", "path");
      hit.setAttribute("class", "canvas-edge-hit");
      hit.setAttribute("d", d);
      hit.setAttribute("fill", "none");
      hit.setAttribute("stroke", "transparent");
      hit.setAttribute("stroke-width", String(EDGE_HIT_STROKE));

      const line = document.createElementNS("http://www.w3.org/2000/svg", "path");
      line.setAttribute("class", "canvas-edge-line");
      line.setAttribute("d", d);
      line.setAttribute("fill", "none");
      line.setAttribute("stroke", color);
      if (edge.directed) {
        line.setAttribute("marker-end", `url(#${markerIdFor(edge.typeId)})`);
      }
      g.append(hit, line, edgeLabelGroup(typeName, label.x, label.y));

      if (selected) {
        const makeHandle = (kind: "source" | "target" | "bend", cx: number, cy: number): SVGCircleElement => {
          const c = document.createElementNS("http://www.w3.org/2000/svg", "circle");
          c.setAttribute("class", `canvas-edge-handle canvas-edge-handle-${kind}`);
          c.dataset.edgeId = edge.id;
          c.dataset.handleKind = kind;
          c.setAttribute("cx", String(cx));
          c.setAttribute("cy", String(cy));
          c.setAttribute("r", "5");
          return c;
        };

        // Bend handle
        if (edge.sourceId === edge.targetId) {
          const s = LOOP_SIZE + Math.abs(offset);
          const ggap = LOOP_GAP + Math.max(0, offset);
          const bx = sourceBox.x + sourceBox.width + s * 0.85;
          const by = sourceBox.y + sourceBox.height / 2 - ggap * 0.1;
          g.append(makeHandle("bend", bx, by));
        } else {
          const cpt = quadControlPoint(startPoint, endPoint, offset);
          const bx = (startPoint.x + 2 * cpt.x + endPoint.x) / 4;
          const by = (startPoint.y + 2 * cpt.y + endPoint.y) / 4;
          g.append(makeHandle("bend", bx, by));
          g.append(makeHandle("source", startPoint.x, startPoint.y));
          g.append(makeHandle("target", endPoint.x, endPoint.y));
        }
      }

      layer.append(g);
    }
    return layer;
  }

  function isEditableTarget(target: EventTarget | null): boolean {
    if (!(target instanceof Element)) return false;
    if (target.closest("input, textarea, select, [contenteditable]")) return true;
    return (target as HTMLElement).isContentEditable === true;
  }

  function isSpaceKey(event: KeyboardEvent): boolean {
    return (
      event.key === " " ||
      event.key === "Spacebar" ||
      event.key === "Space" ||
      event.code === "Space"
    );
  }

  function cycleConnectTarget(direction: 1 | -1): void {
    if (!connectSourceId) return;
    const candidates = orderedNodes().filter((n) => n.id !== connectSourceId);
    if (candidates.length === 0) {
      setConnectTarget(null);
      updateConnectStatus();
      return;
    }
    const currentIndex = connectTargetId
      ? candidates.findIndex((n) => n.id === connectTargetId)
      : -1;
    const nextIndex =
      currentIndex === -1
        ? direction === 1
          ? 0
          : candidates.length - 1
        : (currentIndex + direction + candidates.length) % candidates.length;
    setConnectTarget(candidates[nextIndex]?.id ?? null);
    updateConnectStatus();
  }

  function selectEdge(edgeId: string, focus: boolean): void {
    handlers?.onSelect?.({ kind: "edge", id: edgeId });
    if (focus) {
      queueMicrotask(() => {
        findEdgeGroup(edgeId)?.focus();
      });
    }
  }

  function selectNode(nodeId: string): void {
    handlers?.onSelect?.({ kind: "node", id: nodeId });
  }

  function moveFocusToEdge(edgeId: string): void {
    findEdgeGroup(edgeId)?.focus();
  }

  function updateEdgeToolPreview(clientX: number, clientY: number): void {
    const sourceId = edgeToolActive && edgeToolSourceId ? edgeToolSourceId : "";
    const sourceNode = sourceId ? (lastGraph?.nodes.find((n) => n.id === sourceId) ?? null) : null;
    if (!sourceNode) {
      if (!connectSourceId) removeConnectPreview();
      return;
    }
    const sourceBox = resolveCardBox(sourceNode, findCard(sourceId));
    const targetPoint = worldPoint(clientX, clientY);
    const start = edgeToolSourceAnchor
      ? pointOnSide(sourceBox, edgeToolSourceAnchor)
      : intersectRect(sourceBox, targetPoint);
    const d = `M ${start.x} ${start.y} L ${targetPoint.x} ${targetPoint.y}`;
    let preview = world.querySelector<SVGPathElement>(".canvas-connect-preview");
    if (!preview) {
      const svg = ensureEdgeLayer();
      preview = document.createElementNS("http://www.w3.org/2000/svg", "path");
      preview.setAttribute("class", "canvas-connect-preview");
      preview.setAttribute("fill", "none");
      svg.append(preview);
    }
    preview.setAttribute("d", d);
  }

  viewport.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    const target = event.target;
    const { x, y } = clientPosition(event);

    // Space-pan takes precedence.
    if (spaceHeld) {
      event.preventDefault();
      capturePointer(event);
      panDrag = { startClientX: x, startClientY: y, startPanX: pan.x, startPanY: pan.y };
      nodeDrag = null;
      connectDrag = null;
      handleDrag = null;
      return;
    }

    // Edge handle drag (bend / anchor).
    const handleEl =
      target instanceof Element
        ? target.closest<SVGCircleElement>(".canvas-edge-handle")
        : null;
    if (handleEl?.dataset.edgeId && handleEl.dataset.handleKind) {
      const kind = handleEl.dataset.handleKind as "source" | "target" | "bend";
      event.preventDefault();
      event.stopPropagation();
      capturePointer(event);
      handleDrag = {
        edgeId: handleEl.dataset.edgeId,
        kind,
        pointerId: typeof event.pointerId === "number" ? event.pointerId : null,
      };
      nodeDrag = null;
      panDrag = null;
      connectDrag = null;
      if (connectSourceId) cancelConnect();
      return;
    }

    // Global edge tool.
    if (edgeToolActive) {
      event.preventDefault();
      const hit =
        typeof document.elementFromPoint === "function"
          ? document.elementFromPoint(x, y)
          : target;
      const card = cardFromTarget(hit) ?? cardFromTarget(target);
      if (!card?.dataset.nodeId) {
        return;
      }
      const nodeId = card.dataset.nodeId;
      const node = lastGraph?.nodes.find((n) => n.id === nodeId);
      if (!node) return;
      const box = resolveCardBox(node, findCard(nodeId) ?? card);
      const anchor = nearestAnchor(box, worldPoint(x, y));
      if (!edgeToolSourceId) {
        edgeToolSourceId = nodeId;
        edgeToolSourceAnchor = anchor;
        setConnectTarget(null);
        syncEdgeToolStatus();
        updateEdgeToolPreview(x, y);
        return;
      }
      if (nodeId === edgeToolSourceId) {
        edgeToolSourceId = nodeId;
        edgeToolSourceAnchor = anchor;
        setConnectTarget(null);
        removeConnectPreview();
        syncEdgeToolStatus();
        updateEdgeToolPreview(x, y);
        return;
      }
      const sourceId = edgeToolSourceId;
      const sourceAnchor = edgeToolSourceAnchor ?? undefined;
      const targetAnchor = anchor;
      clearEdgeToolSource();
      const defaultTypeId = lastGraph?.edgeTypes[0]?.id;
      if (!defaultTypeId) return;
      void (async () => {
        try {
          const result = handlers?.onCreateEdge?.({
            sourceId,
            targetId: nodeId,
            typeId: defaultTypeId,
            sourceAnchor,
            targetAnchor,
          });
          const createdId = await Promise.resolve(result);
          if (typeof createdId === "string" && createdId) {
            lastMutationDomain = "edge";
            handlers?.onSelect?.({ kind: "edge", id: createdId });
            queueMicrotask(() => moveFocusToEdge(createdId));
          }
        } catch {
          // ignore
        }
      })();
      return;
    }

    const handle = connectHandleFromTarget(target);
    if (handle) {
      const nodeId = handle.dataset.nodeId ?? cardFromTarget(handle)?.dataset.nodeId;
      if (nodeId) {
        event.preventDefault();
        event.stopPropagation();
        capturePointer(event);
        beginConnectDrag(nodeId, typeof event.pointerId === "number" ? event.pointerId : null, x, y);
        // Arm as click fallback immediately; drag may upgrade it.
        connectClickArmed = true;
        updateConnectStatus();
        return;
      }
    }

    const edgeGroup = edgeFromTarget(target);
    if (edgeGroup?.dataset.edgeId) {
      event.preventDefault();
      const edgeId = edgeGroup.dataset.edgeId;
      if (connectSourceId) cancelConnect();
      nodeDrag = null;
      panDrag = null;
      selectEdge(edgeId, true);
      return;
    }

    const card = cardFromTarget(target);
    if (card?.dataset.nodeId) {
      const nodeId = card.dataset.nodeId;

      if (connectSourceId) {
        event.preventDefault();
        if (connectClickArmed && !connectDrag?.moved) {
          if (nodeId === connectSourceId) {
            cancelConnect();
            selectNode(nodeId);
            return;
          }
          void completeConnect(nodeId);
          return;
        }
        // Connect drag finished over target handled on pointerup; ignore extra down.
        cancelConnect();
      }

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

    // Background
    if (connectSourceId && connectClickArmed && !connectDrag) {
      cancelConnect();
    }
    capturePointer(event);
    panDrag = { startClientX: x, startClientY: y, startPanX: pan.x, startPanY: pan.y };
    nodeDrag = null;
  });

  function edgeById(edgeId: string): GraphEdge | null {
    return lastGraph?.edges.find((e) => e.id === edgeId) ?? null;
  }

  function previewHandleDrag(edgeId: string, kind: "source" | "target" | "bend", clientX: number, clientY: number): void {
    const edge = edgeById(edgeId);
    if (!edge || !lastGraph) return;
    const sourceNode = lastGraph.nodes.find((n) => n.id === edge.sourceId);
    const targetNode = lastGraph.nodes.find((n) => n.id === edge.targetId);
    if (!sourceNode || !targetNode) return;
    const sourceBox = resolveCardBox(sourceNode, findCard(edge.sourceId));
    const targetBox = resolveCardBox(targetNode, findCard(edge.targetId));
    const wp = worldPoint(clientX, clientY);

    let sourceAnchor = edge.sourceAnchor ? { ...edge.sourceAnchor } : undefined;
    let targetAnchor = edge.targetAnchor ? { ...edge.targetAnchor } : undefined;
    let bend = edge.bend;

    if (kind === "source") {
      sourceAnchor = nearestAnchor(sourceBox, wp);
    } else if (kind === "target") {
      targetAnchor = nearestAnchor(targetBox, wp);
    }

    const sourcePoint = resolveAnchorPoint(
      sourceBox,
      sourceAnchor,
      targetAnchor ? pointOnSide(targetBox, targetAnchor) : cardCenter(targetBox),
    );
    const targetPoint = resolveAnchorPoint(
      targetBox,
      targetAnchor,
      sourceAnchor ? pointOnSide(sourceBox, sourceAnchor) : cardCenter(sourceBox),
    );

    if (kind === "bend") {
      if (edge.sourceId === edge.targetId) {
        bend = loopBendFromPoint(sourceBox, wp);
      } else {
        bend = bendFromPoint(sourcePoint, targetPoint, wp);
      }
    }

    const group = findEdgeGroup(edgeId);
    if (!group) return;
    const line = group.querySelector<SVGPathElement>(".canvas-edge-line");
    const hit = group.querySelector<SVGPathElement>(".canvas-edge-hit");
    if (!line || !hit) return;

    let d: string;
    let label: { x: number; y: number };
    if (edge.sourceId === edge.targetId) {
      const offset = bend ?? 0;
      d = loopPath(sourceBox, offset);
      label = {
        x: sourceBox.x + sourceBox.width + LOOP_SIZE + Math.abs(offset),
        y: sourceBox.y + sourceBox.height / 2 + offset * 0.2,
      };
    } else {
      const offset = bend ?? 0;
      d = quadPath(sourcePoint, targetPoint, offset);
      label = labelPoint(sourcePoint, targetPoint, offset);
    }
    line.setAttribute("d", d);
    hit.setAttribute("d", d);

    const labelNode = group.querySelector<SVGGElement>(".canvas-edge-label");
    if (labelNode) {
      const rect = labelNode.querySelector("rect");
      const text = labelNode.querySelector("text");
      if (text) {
        text.setAttribute("x", String(label.x));
        text.setAttribute("y", String(label.y));
      }
      if (rect && text) {
        const labelText = text.textContent ?? "";
        const padX = 6;
        const padY = 3;
        const width = Math.max(24, labelText.length * 6.2 + padX * 2);
        const height = 18 + padY;
        rect.setAttribute("x", String(label.x - width / 2));
        rect.setAttribute("y", String(label.y - height / 2));
      }
    }

    positionHandleCircles(group, edge, sourceBox, targetBox, sourcePoint, targetPoint, bend ?? 0);
  }

  function positionHandleCircles(
    group: SVGGElement,
    edge: GraphEdge,
    sourceBox: CardBox,
    targetBox: CardBox,
    sourcePoint: { x: number; y: number },
    targetPoint: { x: number; y: number },
    bend: number,
  ): void {
    const sourceHandle = group.querySelector<SVGCircleElement>('.canvas-edge-handle[data-handle-kind="source"]');
    const targetHandle = group.querySelector<SVGCircleElement>('.canvas-edge-handle[data-handle-kind="target"]');
    const bendHandle = group.querySelector<SVGCircleElement>('.canvas-edge-handle[data-handle-kind="bend"]');
    if (sourceHandle) {
      sourceHandle.setAttribute("cx", String(sourcePoint.x));
      sourceHandle.setAttribute("cy", String(sourcePoint.y));
    }
    if (targetHandle) {
      targetHandle.setAttribute("cx", String(targetPoint.x));
      targetHandle.setAttribute("cy", String(targetPoint.y));
    }
    if (bendHandle) {
      if (edge.sourceId === edge.targetId) {
        const s = LOOP_SIZE + Math.abs(bend);
        const g = LOOP_GAP + Math.max(0, bend);
        bendHandle.setAttribute("cx", String(sourceBox.x + sourceBox.width + s * 0.85));
        bendHandle.setAttribute("cy", String(sourceBox.y + sourceBox.height / 2 - g * 0.1));
      } else {
        const c = quadControlPoint(sourcePoint, targetPoint, bend);
        // place handle at bezier midpoint (visual point on curve)
        const bx = (sourcePoint.x + 2 * c.x + targetPoint.x) / 4;
        const by = (sourcePoint.y + 2 * c.y + targetPoint.y) / 4;
        bendHandle.setAttribute("cx", String(bx));
        bendHandle.setAttribute("cy", String(by));
      }
    }
  }

  viewport.addEventListener("pointermove", (event) => {
    const { x, y } = clientPosition(event);

    if (handleDrag) {
      previewHandleDrag(handleDrag.edgeId, handleDrag.kind, x, y);
      return;
    }

    if (connectDrag) {
      connectDrag.lastClientX = x;
      connectDrag.lastClientY = y;
      const dx = x - connectDrag.startClientX;
      const dy = y - connectDrag.startClientY;
      if (Math.hypot(dx, dy) > DRAG_THRESHOLD_PX) {
        connectDrag.moved = true;
        connectClickArmed = false;
      }
      if (connectDrag.moved) {
        updateConnectPreview(x, y);
        const target =
          typeof document.elementFromPoint === "function"
            ? document.elementFromPoint(x, y)
            : null;
        const card = cardFromTarget(target);
        const targetId = card?.dataset.nodeId ?? null;
        if (targetId && targetId !== connectDrag.sourceId) {
          setConnectTarget(targetId);
        } else {
          setConnectTarget(null);
        }
        updateConnectStatus();
      }
      return;
    }

    if (edgeToolActive && edgeToolSourceId && !panDrag) {
      updateEdgeToolPreview(x, y);
      const target =
        typeof document.elementFromPoint === "function"
          ? document.elementFromPoint(x, y)
          : null;
      const card = cardFromTarget(target);
      const targetId = card?.dataset.nodeId ?? null;
      if (targetId && targetId !== edgeToolSourceId) {
        setConnectTarget(targetId);
      } else {
        setConnectTarget(null);
      }
      return;
    }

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
    if (handleDrag) {
      const drag = handleDrag;
      handleDrag = null;
      releasePointer(drag.pointerId);
      const edge = edgeById(drag.edgeId);
      if (edge && lastGraph) {
        const sourceNode = lastGraph.nodes.find((n) => n.id === edge.sourceId);
        const targetNode = lastGraph.nodes.find((n) => n.id === edge.targetId);
        if (sourceNode && targetNode) {
          const sourceBox = resolveCardBox(sourceNode, findCard(edge.sourceId));
          const targetBox = resolveCardBox(targetNode, findCard(edge.targetId));
          const { x, y } = clientPosition(event);
          const wp = worldPoint(x, y);
          let sourceAnchor = edge.sourceAnchor ? { ...edge.sourceAnchor } : undefined;
          let targetAnchor = edge.targetAnchor ? { ...edge.targetAnchor } : undefined;
          let bend = edge.bend;

          if (drag.kind === "source") {
            sourceAnchor = nearestAnchor(sourceBox, wp);
          } else if (drag.kind === "target") {
            targetAnchor = nearestAnchor(targetBox, wp);
          } else {
            const start = resolveAnchorPoint(
              sourceBox,
              sourceAnchor,
              targetAnchor ? pointOnSide(targetBox, targetAnchor) : cardCenter(targetBox),
            );
            const end = resolveAnchorPoint(
              targetBox,
              targetAnchor,
              sourceAnchor ? pointOnSide(sourceBox, sourceAnchor) : cardCenter(sourceBox),
            );
            bend =
              edge.sourceId === edge.targetId
                ? loopBendFromPoint(sourceBox, wp)
                : bendFromPoint(start, end, wp);
          }

          const fields: EdgeEditFields = {
            sourceId: edge.sourceId,
            targetId: edge.targetId,
            typeId: edge.typeId,
            directed: edge.directed,
            properties: JSON.parse(JSON.stringify(edge.properties)) as GraphEdge["properties"],
            ...(sourceAnchor ? { sourceAnchor } : {}),
            ...(targetAnchor ? { targetAnchor } : {}),
            ...(bend !== undefined ? { bend } : {}),
          };
          lastMutationDomain = "edge";
          void Promise.resolve(handlers?.onUpdateEdge?.(edge.id, fields)).catch(() => undefined);
        }
      }
      return;
    }

    if (connectDrag) {
      const drag = connectDrag;
      // Keep connectDrag until we resolve; but prevent re-entry.
      const { x, y } = clientPosition(event);
      const dx = x - drag.startClientX;
      const dy = y - drag.startClientY;
      const moved = drag.moved || Math.hypot(dx, dy) > DRAG_THRESHOLD_PX;
      if (moved) {
        const pointX = Number.isFinite(event.clientX) ? event.clientX : drag.lastClientX;
        const pointY = Number.isFinite(event.clientY) ? event.clientY : drag.lastClientY;
        const target =
          typeof document.elementFromPoint === "function"
            ? document.elementFromPoint(pointX, pointY)
            : null;
        const card = cardFromTarget(target);
        const targetId = card?.dataset.nodeId ?? null;
        connectDrag = null;
        releasePointer(drag.pointerId);
        removeConnectPreview();
        if (targetId && targetId !== drag.sourceId) {
          void completeConnect(targetId);
        } else {
          cancelConnect();
        }
        return;
      }
      // Click without drag: arm click-connect mode.
      connectDrag = null;
      releasePointer(drag.pointerId);
      removeConnectPreview();
      armConnectClick(drag.sourceId);
      return;
    }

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
      lastMutationDomain = "node";
      handlers?.onMoveNode?.(drag.nodeId, drag.startX + dx / zoom, drag.startY + dy / zoom);
    }
  });

  viewport.addEventListener("pointercancel", () => {
    if (handleDrag) {
      const pointerId = handleDrag.pointerId;
      handleDrag = null;
      releasePointer(pointerId);
    }
    if (connectDrag) {
      const pointerId = connectDrag.pointerId;
      connectDrag = null;
      releasePointer(pointerId);
      cancelConnect();
    }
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

  viewport.addEventListener("keyup", (event) => {
    if (isSpaceKey(event)) spaceHeld = false;
  });

  viewport.addEventListener("keydown", (event) => {
    if (isEditableTarget(event.target)) return;
    const key = event.key;
    const card = cardFromTarget(event.target);
    const edgeGroup = edgeFromTarget(event.target);
    const isSpace = isSpaceKey(event);
    const lower = typeof key === "string" ? key.toLowerCase() : "";
    const meta = event.metaKey || event.ctrlKey;

    if (isSpace) {
      spaceHeld = true;
    }

    if (key === "Escape") {
      if (connectSourceId) {
        event.preventDefault();
        cancelConnect();
      }
      if (edgeToolActive && edgeToolSourceId) {
        event.preventDefault();
        clearEdgeToolSource();
      }
      return;
    }

    // Connect mode armed: arrows cycle targets, Enter/Space confirms.
    if (connectSourceId) {
      if (key === "ArrowLeft" || key === "ArrowUp") {
        event.preventDefault();
        cycleConnectTarget(-1);
        return;
      }
      if (key === "ArrowRight" || key === "ArrowDown") {
        event.preventDefault();
        cycleConnectTarget(1);
        return;
      }
      if (key === "Enter" || isSpace) {
        event.preventDefault();
        if (connectTargetId && connectTargetId !== connectSourceId) {
          void completeConnect(connectTargetId);
        }
        return;
      }
      // Allow other keys like Ctrl+Z to fall through? probably not necessary; but be safe.
      // 'c' could cancel? No spec says that. Ignore.
    }

    // Undo/redo routing.
    const undoDomain: "node" | "edge" =
      lastSelection?.kind === "edge"
        ? "edge"
        : lastSelection?.kind === "node"
          ? "node"
          : (lastMutationDomain ?? "node");
    if (meta && lower === "z") {
      event.preventDefault();
      const isRedo = event.shiftKey;
      if (isRedo) {
        if (undoDomain === "edge") handlers?.onRedoEdge?.();
        else handlers?.onRedoNode?.();
      } else {
        if (undoDomain === "edge") handlers?.onUndoEdge?.();
        else handlers?.onUndoNode?.();
      }
      return;
    }
    if (meta && lower === "y") {
      event.preventDefault();
      if (undoDomain === "edge") handlers?.onRedoEdge?.();
      else handlers?.onRedoNode?.();
      return;
    }

    // C arms connect mode on focused/selected node.
    if ((key === "c" || key === "C") && !meta && !event.altKey) {
      const sourceId =
        card?.dataset.nodeId ??
        (lastSelection?.kind === "node" ? lastSelection.id : null);
      if (sourceId && lastNodes.has(sourceId)) {
        event.preventDefault();
        armConnectClick(sourceId);
        return;
      }
    }

    // E cycles/selects edges (keyboard entry point when no edge is focused).
    if ((key === "e" || key === "E") && !meta && !event.altKey && !connectSourceId) {
      const edges = orderedEdges();
      if (edges.length > 0) {
        event.preventDefault();
        const selectedEdgeId = lastSelection?.kind === "edge" ? lastSelection.id : null;
        const currentIndex =
          selectedEdgeId !== null ? edges.findIndex((edge) => edge.id === selectedEdgeId) : -1;
        const next = edges[(currentIndex + 1 + edges.length) % edges.length];
        if (next) {
          handlers?.onSelect?.({ kind: "edge", id: next.id });
          queueMicrotask(() => moveFocusToEdge(next.id));
        }
        return;
      }
    }

    // Edge-focused keyboard interactions.
    if (edgeGroup?.dataset.edgeId) {
      const edgeId = edgeGroup.dataset.edgeId;
      if (key === "Enter" || isSpace) {
        event.preventDefault();
        selectEdge(edgeId, false);
        return;
      }
      if (key === "Delete" || key === "Backspace") {
        event.preventDefault();
        lastMutationDomain = "edge";
        void Promise.resolve(handlers?.onDeleteEdge?.(edgeId)).catch(() => undefined);
        return;
      }
      if (
        key === "ArrowLeft" ||
        key === "ArrowRight" ||
        key === "ArrowUp" ||
        key === "ArrowDown"
      ) {
        event.preventDefault();
        const edges = orderedEdges();
        if (edges.length === 0) return;
        const currentIndex = edges.findIndex((e) => e.id === edgeId);
        const dir = key === "ArrowRight" || key === "ArrowDown" ? 1 : -1;
        const nextIndex =
          currentIndex === -1
            ? 0
            : (currentIndex + dir + edges.length) % edges.length;
        const next = edges[nextIndex];
        if (next) {
          handlers?.onSelect?.({ kind: "edge", id: next.id });
          queueMicrotask(() => moveFocusToEdge(next.id));
        }
        return;
      }
    }

    // Edge selected (focus not on a node card): edge actions win over node-move.
    if (lastSelection?.kind === "edge" && !card) {
      const edgeId = lastSelection.id;
      if (key === "Delete" || key === "Backspace") {
        event.preventDefault();
        lastMutationDomain = "edge";
        void Promise.resolve(handlers?.onDeleteEdge?.(edgeId)).catch(() => undefined);
        return;
      }
      if (
        key === "ArrowLeft" ||
        key === "ArrowRight" ||
        key === "ArrowUp" ||
        key === "ArrowDown"
      ) {
        event.preventDefault();
        const edges = orderedEdges();
        if (edges.length === 0) return;
        const currentIndex = edges.findIndex((e) => e.id === edgeId);
        const dir = key === "ArrowRight" || key === "ArrowDown" ? 1 : -1;
        const nextIndex =
          currentIndex === -1
            ? 0
            : (currentIndex + dir + edges.length) % edges.length;
        const next = edges[nextIndex];
        if (next) {
          handlers?.onSelect?.({ kind: "edge", id: next.id });
          queueMicrotask(() => moveFocusToEdge(next.id));
        }
        return;
      }
    }

    // Node card Enter/Space selects (existing behavior).
    if (card && (key === "Enter" || isSpace)) {
      const nodeId = card.dataset.nodeId;
      if (!nodeId) return;
      if (connectHandleFromTarget(event.target)) {
        event.preventDefault();
        armConnectClick(nodeId);
        return;
      }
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
      // When an edge is selected, arrows navigate edges (handled above when no card).
      // When a node is selected (or card focused), arrows move node.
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
      lastMutationDomain = "node";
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
    isEdgeToolActive() {
      return edgeToolActive;
    },
    setEdgeToolActive(active: boolean) {
      edgeToolActive = active;
      viewport.dataset.edgeTool = active ? "true" : "false";
      if (!active) {
        edgeToolSourceId = null;
        edgeToolSourceAnchor = null;
        setConnectTarget(null);
        removeConnectPreview();
        setConnectStatus("");
        return;
      }
      // activating cancels keyboard/connect drag mode to avoid mixed states
      connectSourceId = null;
      connectClickArmed = false;
      connectDrag = null;
      setConnectTarget(null);
      removeConnectPreview();
      syncEdgeToolStatus();
    },
    render(graph, selection) {
      const active = document.activeElement;
      let focusedNodeId: string | null = null;
      let focusedEdgeId: string | null = null;
      if (active instanceof Element && element.contains(active)) {
        focusedNodeId =
          active.closest<HTMLElement>(".canvas-node-card")?.dataset.nodeId ?? null;
        focusedEdgeId =
          active.closest<SVGGElement>(".canvas-edge")?.dataset.edgeId ?? null;
      }

      lastSelection = selection;
      lastGraph = graph;
      const nodes = graph?.nodes ?? [];
      const edges = graph?.edges ?? [];
      lastNodes = new Map(
        nodes.map((node) => [
          node.id,
          { x: finiteOrZero(node.x), y: finiteOrZero(node.y) },
        ]),
      );

      if (connectSourceId && !lastNodes.has(connectSourceId)) {
        cancelConnect();
      } else if (connectTargetId && !lastNodes.has(connectTargetId)) {
        setConnectTarget(null);
        updateConnectStatus();
      }

      const selectedNodeId = selection?.kind === "node" ? selection.id : null;
      const selectedEdgeId = selection?.kind === "edge" ? selection.id : null;
      const selectedEdgeExists = selectedEdgeId !== null && edges.some((e) => e.id === selectedEdgeId);

      const tabbableNodeId =
        selectedNodeId !== null && nodes.some((node) => node.id === selectedNodeId)
          ? selectedNodeId
          : (nodes[0]?.id ?? null);
      const edgeTabbableId = selectedEdgeExists ? selectedEdgeId : null;

      const cards = nodes.map((node) => {
        const selected = node.id === selectedNodeId;
        const card = createEl("article", "canvas-node-card");
        if (selected) card.classList.add("canvas-node-card-selected");
        card.dataset.nodeId = node.id;
        card.dataset.selected = String(selected);
        card.setAttribute("aria-selected", String(selected));
        card.tabIndex = !edgeTabbableId && node.id === tabbableNodeId ? 0 : -1;
        card.style.left = `${finiteOrZero(node.x)}px`;
        card.style.top = `${finiteOrZero(node.y)}px`;

        const connectBtn = createEl("button", "canvas-node-connect", "↗");
        connectBtn.type = "button";
        connectBtn.dataset.nodeId = node.id;
        connectBtn.tabIndex = -1;
        connectBtn.setAttribute("aria-label", `Connect from ${node.title}`);
        connectBtn.title = "Connect";

        const presetLabel = node.presetType ?? "No preset";
        const presetClass = Object.hasOwn(PRESET_CLASSES, presetLabel)
          ? PRESET_CLASSES[presetLabel]
          : "badge-preset-custom";
        card.append(
          connectBtn,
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

      const children: (SVGSVGElement | HTMLElement)[] = [];
      if (graph && (nodes.length > 0 || edges.length > 0)) {
        const edgeLayer = buildEdgeLayer(graph, selection);
        for (const group of Array.from(edgeLayer.querySelectorAll<SVGGElement>(".canvas-edge"))) {
          const edgeId = group.dataset.edgeId ?? null;
          group.tabIndex = edgeTabbableId && edgeId === edgeTabbableId ? 0 : -1;
        }
        children.push(edgeLayer);
      }
      children.push(...cards);

      world.replaceChildren(...children);

      // Re-apply connect highlight after DOM replacement.
      if (connectSourceId && connectTargetId) {
        const targetCard = findCard(connectTargetId);
        if (targetCard) targetCard.classList.add("canvas-node-card-connect-target");
      }

      applyViewTransform();

      if (selection?.kind === "edge") {
        const restoredEdge = findEdgeGroup(focusedEdgeId ?? selection.id);
        if (restoredEdge) {
          restoredEdge.focus();
          return;
        }
      }

      if (focusedNodeId !== null) {
        const restoredNode =
          findCard(focusedNodeId) ??
          (selectedNodeId ? findCard(selectedNodeId) : null) ??
          cards[0] ??
          null;
        if (restoredNode) {
          restoredNode.focus();
          return;
        }
      }

      // When an edge is selected but nothing was focused, do not steal focus unexpectedly.
    },
  };
}
