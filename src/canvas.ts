import type { EdgeAnchor, EdgeSide, GraphEdge, GraphNode, ProjectGraph } from "./contracts";
import type { EdgeCreateFields, EdgeEditFields } from "./edges";
import {
  DEFAULT_NODE_HEIGHT,
  DEFAULT_NODE_WIDTH,
  isNodeInsideFrame,
  MIN_FRAME_HEIGHT,
  MIN_FRAME_WIDTH,
} from "./frames";
import type { OutlineSelection } from "./outline";
import { createEl } from "./dom";
import { STATUS_LABELS, presetBadgeClass } from "./node-display";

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
  onMoveFrame?: (frameId: string, x: number, y: number) => void;
  onResizeFrame?: (
    frameId: string,
    rect: { x: number; y: number; width: number; height: number },
  ) => void;
  onCreateFrame?: () => void;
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

function edgeChordGeometry(
  start: { x: number; y: number },
  end: { x: number; y: number },
): { nx: number; ny: number; mx: number; my: number } {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const len = Math.hypot(dx, dy) || 1;
  return {
    nx: -dy / len,
    ny: dx / len,
    mx: (start.x + end.x) / 2,
    my: (start.y + end.y) / 2,
  };
}

function quadPath(
  start: { x: number; y: number },
  end: { x: number; y: number },
  offset: number,
): string {
  const c = quadControlPoint(start, end, offset);
  return `M ${start.x} ${start.y} Q ${c.x} ${c.y} ${end.x} ${end.y}`;
}

function loopGeometry(
  box: CardBox,
  offset: number,
): { rightX: number; midY: number; size: number; gap: number } {
  return {
    rightX: box.x + box.width,
    midY: box.y + box.height / 2,
    size: LOOP_SIZE + Math.abs(offset),
    gap: LOOP_GAP + Math.max(0, offset),
  };
}

function loopPath(box: CardBox, offset: number): string {
  const { rightX, midY, size, gap } = loopGeometry(box, offset);
  return `M ${rightX} ${midY - gap / 2} C ${rightX + size} ${midY - gap - size / 2} ${rightX + size} ${midY + gap + size / 2} ${rightX} ${midY + gap / 2}`;
}

function quadControlPoint(
  start: { x: number; y: number },
  end: { x: number; y: number },
  offset: number,
): { x: number; y: number } {
  const { nx, ny, mx, my } = edgeChordGeometry(start, end);
  return {
    x: mx + nx * offset,
    y: my + ny * offset,
  };
}

function labelPoint(
  start: { x: number; y: number },
  end: { x: number; y: number },
  offset: number,
): { x: number; y: number } {
  const c = quadControlPoint(start, end, offset);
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
  const { nx, ny, mx, my } = edgeChordGeometry(start, end);
  return 2 * ((point.x - mx) * nx + (point.y - my) * ny);
}

function loopBendFromPoint(box: CardBox, point: { x: number; y: number }): number {
  const base = loopGeometry(box, 0);
  const baseX = base.rightX + base.size;
  const baseY = base.midY;
  const dx = point.x - baseX;
  const dy = point.y - baseY;
  return dx + dy * 0.2;
}

function loopLabelPoint(box: CardBox, offset: number): { x: number; y: number } {
  const { rightX, midY, size } = loopGeometry(box, offset);
  return {
    x: rightX + size,
    y: midY + offset * 0.2,
  };
}

function edgePathAndLabel(
  edge: Pick<GraphEdge, "sourceId" | "targetId">,
  sourceBox: CardBox,
  sourcePoint: { x: number; y: number },
  targetPoint: { x: number; y: number },
  bend: number | undefined,
): { d: string; label: { x: number; y: number } } {
  const offset = bend ?? 0;
  if (edge.sourceId === edge.targetId) {
    return { d: loopPath(sourceBox, offset), label: loopLabelPoint(sourceBox, offset) };
  }
  return {
    d: quadPath(sourcePoint, targetPoint, offset),
    label: labelPoint(sourcePoint, targetPoint, offset),
  };
}

function bendHandlePoint(
  edge: Pick<GraphEdge, "sourceId" | "targetId">,
  sourceBox: CardBox,
  sourcePoint: { x: number; y: number },
  targetPoint: { x: number; y: number },
  bend: number,
): { x: number; y: number } {
  if (edge.sourceId === edge.targetId) {
    const { rightX, midY, size, gap } = loopGeometry(sourceBox, bend);
    return {
      x: rightX + size * 0.85,
      y: midY - gap * 0.1,
    };
  }
  const c = quadControlPoint(sourcePoint, targetPoint, bend);
  return {
    x: (sourcePoint.x + 2 * c.x + targetPoint.x) / 4,
    y: (sourcePoint.y + 2 * c.y + targetPoint.y) / 4,
  };
}

function resolveHandleDragGeometry(
  edge: GraphEdge,
  sourceBox: CardBox,
  targetBox: CardBox,
  kind: "source" | "target" | "bend",
  wp: { x: number; y: number },
): {
  sourceAnchor: EdgeAnchor | undefined;
  targetAnchor: EdgeAnchor | undefined;
  sourcePoint: { x: number; y: number };
  targetPoint: { x: number; y: number };
  bend: number | undefined;
} {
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
    bend =
      edge.sourceId === edge.targetId
        ? loopBendFromPoint(sourceBox, wp)
        : bendFromPoint(sourcePoint, targetPoint, wp);
  }

  return { sourceAnchor, targetAnchor, sourcePoint, targetPoint, bend };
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
  let frameDrag: {
    frameId: string;
    pointerId: number | null;
    startClientX: number;
    startClientY: number;
    startX: number;
    startY: number;
    lastClientX: number;
    lastClientY: number;
    moved: boolean;
    containedNodeIds: string[];
    nodeStartPositions: Map<string, { x: number; y: number }>;
  } | null = null;
  let frameResizeDrag: {
    frameId: string;
    pointerId: number | null;
    startClientX: number;
    startClientY: number;
    startRect: { x: number; y: number; width: number; height: number };
    lastClientX: number;
    lastClientY: number;
    moved: boolean;
  } | null = null;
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

  function frameFromTarget(target: EventTarget | null): HTMLElement | null {
    if (!(target instanceof Element)) return null;
    return target.closest<HTMLElement>(".canvas-frame");
  }

  function frameResizeHandleFromTarget(target: EventTarget | null): HTMLElement | null {
    if (!(target instanceof Element)) return null;
    return target.closest<HTMLElement>(".canvas-frame-resize");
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

  function findFrameEl(frameId: string): HTMLElement | null {
    return (
      Array.from(world.querySelectorAll<HTMLElement>(".canvas-frame")).find(
        (el) => el.dataset.frameId === frameId,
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
      void 0;
    }
  }

  function releasePointer(pointerId: number | null): void {
    if (pointerId === null) return;
    const vp = viewport as HTMLElement & { releasePointerCapture?: (pointerId: number) => void; hasPointerCapture?: (pointerId: number) => boolean };
    try {
      if (vp.hasPointerCapture?.(pointerId) === false) return;
      vp.releasePointerCapture?.(pointerId);
    } catch {
      void 0;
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

  function claimConnectTarget(
    targetId: string,
  ): { sourceId: string; targetId: string; typeId: string } | null {
    const sourceId = connectSourceId;
    if (!sourceId) return null;
    if (targetId === sourceId) return null;
    const graph = lastGraph;
    if (!graph) return null;
    const defaultTypeId = graph.edgeTypes[0]?.id;
    if (!defaultTypeId) {
      cancelConnect();
      return null;
    }
    cancelConnect();
    return { sourceId, targetId, typeId: defaultTypeId };
  }

  async function completeConnect(targetId: string): Promise<void> {
    const claim = claimConnectTarget(targetId);
    if (!claim) return;
    try {
      const result = handlers?.onCreateEdge?.({
        sourceId: claim.sourceId,
        targetId: claim.targetId,
        typeId: claim.typeId,
      });
      const createdId = await Promise.resolve(result);
      if (typeof createdId === "string" && createdId) {
        lastMutationDomain = "edge";
        handlers?.onSelect?.({ kind: "edge", id: createdId });
        queueMicrotask(() => moveFocusToEdge(createdId));
      }
    } catch {
      void 0;
    }
  }

  function buildFrameElements(
    graph: ProjectGraph,
    selection: OutlineSelection | null,
  ): HTMLElement[] {
    return graph.frames.map((frame) => {
      const selected = selection?.kind === "frame" && selection.id === frame.id;
      const el = createEl("div", "canvas-frame");
      if (selected) el.classList.add("canvas-frame-selected");
      el.dataset.frameId = frame.id;
      el.dataset.selected = String(selected);
      el.style.left = `${finiteOrZero(frame.x)}px`;
      el.style.top = `${finiteOrZero(frame.y)}px`;
      el.style.width = `${Math.max(0, finiteOrZero(frame.width))}px`;
      el.style.height = `${Math.max(0, finiteOrZero(frame.height))}px`;
      el.setAttribute("role", "group");
      el.setAttribute("aria-label", `Frame ${frame.name}`);
      el.setAttribute("aria-selected", String(selected));

      const label = createEl("div", "canvas-frame-label", frame.name);
      const resize = createEl("button", "canvas-frame-resize");
      resize.type = "button";
      resize.dataset.frameId = frame.id;
      resize.dataset.resizeHandle = "true";
      resize.tabIndex = 0;
      resize.setAttribute("aria-label", `Resize frame ${frame.name}`);
      resize.title = "Resize frame (arrow keys)";

      el.append(label, resize);
      return el;
    });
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

      const isLoop = edge.sourceId === edge.targetId;
      let startPoint: { x: number; y: number };
      let endPoint: { x: number; y: number };
      if (isLoop) {
        startPoint = { x: sourceBox.x + sourceBox.width, y: sourceBox.y + sourceBox.height / 2 };
        endPoint = startPoint;
      } else {
        startPoint = resolveAnchorPoint(
          sourceBox,
          edge.sourceAnchor,
          edge.targetAnchor ? pointOnSide(targetBox, edge.targetAnchor) : cardCenter(targetBox),
        );
        endPoint = resolveAnchorPoint(
          targetBox,
          edge.targetAnchor,
          edge.sourceAnchor ? pointOnSide(sourceBox, edge.sourceAnchor) : cardCenter(sourceBox),
        );
      }
      const { d, label } = edgePathAndLabel(edge, sourceBox, startPoint, endPoint, offset);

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

        const bendPt = bendHandlePoint(edge, sourceBox, startPoint, endPoint, offset);
        g.append(makeHandle("bend", bendPt.x, bendPt.y));
        if (!isLoop) {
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

  function handleEdgeToolPointerDown(event: PointerEvent, x: number, y: number, target: EventTarget | null): void {
    event.preventDefault();
    const hit = typeof document.elementFromPoint === "function" ? document.elementFromPoint(x, y) : target;
    const card = cardFromTarget(hit) ?? cardFromTarget(target);
    const nodeId = card?.dataset.nodeId;
    if (!nodeId) return;
    const node = lastGraph?.nodes.find((n) => n.id === nodeId);
    if (!node) return;
    const anchor = nearestAnchor(resolveCardBox(node, findCard(nodeId) ?? card!), worldPoint(x, y));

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
    clearEdgeToolSource();
    const defaultTypeId = lastGraph?.edgeTypes[0]?.id;
    if (!defaultTypeId) return;
    void (async () => {
      try {
        const createdId = await Promise.resolve(
          handlers?.onCreateEdge?.({
            sourceId,
            targetId: nodeId,
            typeId: defaultTypeId,
            sourceAnchor,
            targetAnchor: anchor,
          }),
        );
        if (typeof createdId === "string" && createdId) {
          lastMutationDomain = "edge";
          handlers?.onSelect?.({ kind: "edge", id: createdId });
          queueMicrotask(() => moveFocusToEdge(createdId));
        }
      } catch {
        void 0;
      }
    })();
  }

  viewport.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    const target = event.target;
    const { x, y } = clientPosition(event);

    if (spaceHeld) {
      event.preventDefault();
      capturePointer(event);
      panDrag = { startClientX: x, startClientY: y, startPanX: pan.x, startPanY: pan.y };
      nodeDrag = null;
      connectDrag = null;
      handleDrag = null;
      frameDrag = null;
      frameResizeDrag = null;
      return;
    }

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
      frameDrag = null;
      frameResizeDrag = null;
      if (connectSourceId) cancelConnect();
      return;
    }

    if (edgeToolActive) {
      handleEdgeToolPointerDown(event, x, y, target);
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
      frameDrag = null;
      frameResizeDrag = null;
      capturePointer(event);
      handlers?.onSelect?.({ kind: "node", id: nodeId });
      return;
    }

    const frameResizeHandle = frameResizeHandleFromTarget(target);
    const frameEl = frameResizeHandle ? frameFromTarget(frameResizeHandle) : frameFromTarget(target);
    if (frameEl?.dataset.frameId) {
      const frameId = frameEl.dataset.frameId;
      const frame = (lastGraph?.frames ?? []).find((candidate) => candidate.id === frameId);
      if (frame) {
        event.preventDefault();
        if (connectSourceId && connectClickArmed && !connectDrag) {
          cancelConnect();
        }
        capturePointer(event);
        handlers?.onSelect?.({ kind: "frame", id: frameId });
        if (frameResizeHandle) {
          frameResizeDrag = {
            frameId,
            pointerId: typeof event.pointerId === "number" ? event.pointerId : null,
            startClientX: x,
            startClientY: y,
            startRect: { x: frame.x, y: frame.y, width: frame.width, height: frame.height },
            lastClientX: x,
            lastClientY: y,
            moved: false,
          };
          frameDrag = null;
        } else {
          const containedNodeIds = (lastGraph?.nodes ?? [])
            .filter((node) =>
              isNodeInsideFrame(node, frame, { width: DEFAULT_NODE_WIDTH, height: DEFAULT_NODE_HEIGHT }),
            )
            .map((node) => node.id);
          const nodeStartPositions = new Map<string, { x: number; y: number }>();
          for (const nodeId of containedNodeIds) {
            const node = lastNodes.get(nodeId);
            if (node) nodeStartPositions.set(nodeId, { ...node });
          }
          frameDrag = {
            frameId,
            pointerId: typeof event.pointerId === "number" ? event.pointerId : null,
            startClientX: x,
            startClientY: y,
            startX: frame.x,
            startY: frame.y,
            lastClientX: x,
            lastClientY: y,
            moved: false,
            containedNodeIds,
            nodeStartPositions,
          };
          frameResizeDrag = null;
        }
        nodeDrag = null;
        panDrag = null;
        return;
      }
    }

    if (connectSourceId && connectClickArmed && !connectDrag) {
      cancelConnect();
    }
    capturePointer(event);
    panDrag = { startClientX: x, startClientY: y, startPanX: pan.x, startPanY: pan.y };
    nodeDrag = null;
    frameDrag = null;
    frameResizeDrag = null;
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
    const { sourcePoint, targetPoint, bend } = resolveHandleDragGeometry(edge, sourceBox, targetBox, kind, wp);

    const group = findEdgeGroup(edgeId);
    if (!group) return;
    const line = group.querySelector<SVGPathElement>(".canvas-edge-line");
    const hit = group.querySelector<SVGPathElement>(".canvas-edge-hit");
    if (!line || !hit) return;

    const { d, label } = edgePathAndLabel(edge, sourceBox, sourcePoint, targetPoint, bend);
    line.setAttribute("d", d);
    hit.setAttribute("d", d);

    const labelNode = group.querySelector<SVGGElement>(".canvas-edge-label");
    if (labelNode) {
      const text = labelNode.querySelector("text");
      const rect = labelNode.querySelector("rect");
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
        rect.setAttribute("width", String(width));
        rect.setAttribute("height", String(height));
      }
    }

    positionHandleCircles(group, edge, sourceBox, sourcePoint, targetPoint, bend ?? 0);
  }

  function positionHandleCircles(
    group: SVGGElement,
    edge: GraphEdge,
    sourceBox: CardBox,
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
      const bendPt = bendHandlePoint(edge, sourceBox, sourcePoint, targetPoint, bend);
      bendHandle.setAttribute("cx", String(bendPt.x));
      bendHandle.setAttribute("cy", String(bendPt.y));
    }
  }

  function cardIdAtPoint(x: number, y: number): string | null {
    const target = typeof document.elementFromPoint === "function" ? document.elementFromPoint(x, y) : null;
    return cardFromTarget(target)?.dataset.nodeId ?? null;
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
        const targetId = cardIdAtPoint(x, y);
        setConnectTarget(targetId && targetId !== connectDrag.sourceId ? targetId : null);
        updateConnectStatus();
      }
      return;
    }

    if (frameResizeDrag) {
      frameResizeDrag.lastClientX = x;
      frameResizeDrag.lastClientY = y;
      const dx = (x - frameResizeDrag.startClientX) / zoom;
      const dy = (y - frameResizeDrag.startClientY) / zoom;
      if (Math.hypot(x - frameResizeDrag.startClientX, y - frameResizeDrag.startClientY) > DRAG_THRESHOLD_PX) {
        frameResizeDrag.moved = true;
      }
      const nextWidth = Math.max(MIN_FRAME_WIDTH, frameResizeDrag.startRect.width + dx);
      const nextHeight = Math.max(MIN_FRAME_HEIGHT, frameResizeDrag.startRect.height + dy);
      const frameEl = findFrameEl(frameResizeDrag.frameId);
      if (frameEl) {
        frameEl.style.width = `${nextWidth}px`;
        frameEl.style.height = `${nextHeight}px`;
      }
      return;
    }

    if (frameDrag) {
      frameDrag.lastClientX = x;
      frameDrag.lastClientY = y;
      const dx = (x - frameDrag.startClientX) / zoom;
      const dy = (y - frameDrag.startClientY) / zoom;
      if (Math.hypot(x - frameDrag.startClientX, y - frameDrag.startClientY) > DRAG_THRESHOLD_PX) {
        frameDrag.moved = true;
      }
      if (frameDrag.moved) {
        const frameEl = findFrameEl(frameDrag.frameId);
        if (frameEl) {
          frameEl.style.left = `${frameDrag.startX + dx}px`;
          frameEl.style.top = `${frameDrag.startY + dy}px`;
        }
        for (const nodeId of frameDrag.containedNodeIds) {
          const start = frameDrag.nodeStartPositions.get(nodeId);
          const card = findCard(nodeId);
          if (!start || !card) continue;
          card.style.left = `${start.x + dx}px`;
          card.style.top = `${start.y + dy}px`;
        }
      }
      return;
    }

    if (edgeToolActive && edgeToolSourceId && !panDrag) {
      updateEdgeToolPreview(x, y);
      const targetId = cardIdAtPoint(x, y);
      setConnectTarget(targetId && targetId !== edgeToolSourceId ? targetId : null);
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

  function eventOrLastPoint(
    event: PointerEvent,
    drag: { lastClientX: number; lastClientY: number },
  ): { x: number; y: number } {
    const rawX = event.clientX;
    const rawY = event.clientY;
    return {
      x: typeof rawX === "number" && Number.isFinite(rawX) ? rawX : drag.lastClientX,
      y: typeof rawY === "number" && Number.isFinite(rawY) ? rawY : drag.lastClientY,
    };
  }

  viewport.addEventListener("pointerup", (event) => {
    if (frameResizeDrag) {
      const drag = frameResizeDrag;
      frameResizeDrag = null;
      releasePointer(drag.pointerId);
      const { x, y } = eventOrLastPoint(event, drag);
      const dx = (x - drag.startClientX) / zoom;
      const dy = (y - drag.startClientY) / zoom;
      if (drag.moved || Math.hypot(x - drag.startClientX, y - drag.startClientY) > DRAG_THRESHOLD_PX) {
        const width = Math.max(MIN_FRAME_WIDTH, drag.startRect.width + dx);
        const height = Math.max(MIN_FRAME_HEIGHT, drag.startRect.height + dy);
        lastMutationDomain = "node";
        void Promise.resolve(
          handlers?.onResizeFrame?.(drag.frameId, {
            x: drag.startRect.x,
            y: drag.startRect.y,
            width,
            height,
          }),
        ).catch(() => undefined);
      }
      return;
    }

    if (frameDrag) {
      const drag = frameDrag;
      frameDrag = null;
      releasePointer(drag.pointerId);
      const { x, y } = eventOrLastPoint(event, drag);
      const dx = (x - drag.startClientX) / zoom;
      const dy = (y - drag.startClientY) / zoom;
      if (drag.moved || Math.hypot(x - drag.startClientX, y - drag.startClientY) > DRAG_THRESHOLD_PX) {
        lastMutationDomain = "node";
        void Promise.resolve(
          handlers?.onMoveFrame?.(drag.frameId, drag.startX + dx, drag.startY + dy),
        ).catch(() => undefined);
      }
      return;
    }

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
          const wp = worldPoint(clientPosition(event).x, clientPosition(event).y);
          const { sourceAnchor, targetAnchor, bend } = resolveHandleDragGeometry(
            edge,
            sourceBox,
            targetBox,
            drag.kind,
            wp,
          );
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
      const { x, y } = clientPosition(event);
      const dx = x - drag.startClientX;
      const dy = y - drag.startClientY;
      const moved = drag.moved || Math.hypot(dx, dy) > DRAG_THRESHOLD_PX;
      if (moved) {
        const point = eventOrLastPoint(event, drag);
        const target =
          typeof document.elementFromPoint === "function"
            ? document.elementFromPoint(point.x, point.y)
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
    const { x, y } = eventOrLastPoint(event, drag);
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
    if (frameDrag) {
      frameDrag = null;
    }
    if (frameResizeDrag) {
      frameResizeDrag = null;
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

  function deleteEdgeById(edgeId: string): void {
    lastMutationDomain = "edge";
    void Promise.resolve(handlers?.onDeleteEdge?.(edgeId)).catch(() => undefined);
  }

  function edgeEditFieldsForRouting(
    edge: GraphEdge,
    routing: {
      sourceAnchor?: EdgeAnchor;
      targetAnchor?: EdgeAnchor;
      bend?: number;
    },
  ): EdgeEditFields {
    return {
      sourceId: edge.sourceId,
      targetId: edge.targetId,
      typeId: edge.typeId,
      directed: edge.directed,
      properties: JSON.parse(JSON.stringify(edge.properties)) as GraphEdge["properties"],
      ...(routing.sourceAnchor ? { sourceAnchor: routing.sourceAnchor } : {}),
      ...(routing.targetAnchor ? { targetAnchor: routing.targetAnchor } : {}),
      ...(routing.bend !== undefined ? { bend: routing.bend } : {}),
    };
  }

  function nudgeSelectedEdgeBend(edgeId: string, key: string, shift: boolean): void {
    const edge = edgeById(edgeId);
    if (!edge || edge.sourceId === edge.targetId) return;
    const step = shift ? KEYBOARD_STEP_LARGE : KEYBOARD_STEP;
    const delta = key === "ArrowLeft" || key === "ArrowUp" ? -step : step;
    const bend = (edge.bend ?? 0) + delta;
    lastMutationDomain = "edge";
    void Promise.resolve(
      handlers?.onUpdateEdge?.(
        edgeId,
        edgeEditFieldsForRouting(edge, {
          sourceAnchor: edge.sourceAnchor,
          targetAnchor: edge.targetAnchor,
          bend,
        }),
      ),
    ).catch(() => undefined);
  }

  function resetSelectedEdgeRouting(edgeId: string): void {
    const edge = edgeById(edgeId);
    if (!edge) return;
    if (!edge.sourceAnchor && !edge.targetAnchor && edge.bend === undefined) return;
    lastMutationDomain = "edge";
    void Promise.resolve(
      handlers?.onUpdateEdge?.(edgeId, edgeEditFieldsForRouting(edge, {})),
    ).catch(() => undefined);
  }

  function cycleSelectedEdgeAnchor(edgeId: string, end: "source" | "target"): void {
    const edge = edgeById(edgeId);
    if (!edge || edge.sourceId === edge.targetId) return;
    const current = end === "source" ? edge.sourceAnchor : edge.targetAnchor;
    const sides: (EdgeSide | undefined)[] = [undefined, "top", "right", "bottom", "left"];
    const currentIndex = sides.findIndex((side) => (side === undefined ? !current : current?.side === side));
    const nextSide = sides[(currentIndex + 1) % sides.length];
    const nextAnchor = nextSide ? { side: nextSide, t: current?.t ?? 0.5 } : undefined;
    lastMutationDomain = "edge";
    void Promise.resolve(
      handlers?.onUpdateEdge?.(
        edgeId,
        edgeEditFieldsForRouting(edge, {
          sourceAnchor: end === "source" ? nextAnchor : edge.sourceAnchor,
          targetAnchor: end === "target" ? nextAnchor : edge.targetAnchor,
          bend: edge.bend,
        }),
      ),
    ).catch(() => undefined);
  }

  function navigateEdgeSelection(edgeId: string, key: string): void {
    const edges = orderedEdges();
    if (edges.length === 0) return;
    const currentIndex = edges.findIndex((e) => e.id === edgeId);
    const dir = key === "ArrowRight" || key === "ArrowDown" ? 1 : -1;
    const nextIndex = currentIndex === -1 ? 0 : (currentIndex + dir + edges.length) % edges.length;
    const next = edges[nextIndex];
    if (!next) return;
    handlers?.onSelect?.({ kind: "edge", id: next.id });
    queueMicrotask(() => moveFocusToEdge(next.id));
  }

  const isArrowKey = (key: string): boolean =>
    key === "ArrowLeft" || key === "ArrowRight" || key === "ArrowUp" || key === "ArrowDown";

  viewport.addEventListener("keydown", (event) => {
    if (isEditableTarget(event.target)) return;
    const key = event.key;
    const card = cardFromTarget(event.target);
    const edgeGroup = edgeFromTarget(event.target);
    const isSpace = isSpaceKey(event);
    const lower = typeof key === "string" ? key.toLowerCase() : "";
    const meta = event.metaKey || event.ctrlKey;

    if (isSpace) spaceHeld = true;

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
    }

    const undoDomain: "node" | "edge" =
      lastSelection?.kind === "edge"
        ? "edge"
        : lastSelection?.kind === "node" || lastSelection?.kind === "frame"
          ? "node"
          : (lastMutationDomain ?? "node");
    if (meta && lower === "z") {
      event.preventDefault();
      const redo = event.shiftKey;
      if (undoDomain === "edge") (redo ? handlers?.onRedoEdge : handlers?.onUndoEdge)?.();
      else (redo ? handlers?.onRedoNode : handlers?.onUndoNode)?.();
      return;
    }
    if (meta && lower === "y") {
      event.preventDefault();
      if (undoDomain === "edge") handlers?.onRedoEdge?.();
      else handlers?.onRedoNode?.();
      return;
    }

    if ((key === "c" || key === "C") && !meta && !event.altKey) {
      const sourceId = card?.dataset.nodeId ?? (lastSelection?.kind === "node" ? lastSelection.id : null);
      if (sourceId && lastNodes.has(sourceId)) {
        event.preventDefault();
        armConnectClick(sourceId);
        return;
      }
    }

    if ((key === "g" || key === "G") && !meta && !event.altKey && !connectSourceId) {
      event.preventDefault();
      handlers?.onCreateFrame?.();
      return;
    }

    if ((key === "e" || key === "E") && !meta && !event.altKey && !connectSourceId) {
      const edges = orderedEdges();
      if (edges.length > 0) {
        event.preventDefault();
        const selectedEdgeId = lastSelection?.kind === "edge" ? lastSelection.id : null;
        const currentIndex = selectedEdgeId !== null ? edges.findIndex((edge) => edge.id === selectedEdgeId) : -1;
        const next = edges[(currentIndex + 1 + edges.length) % edges.length];
        if (next) {
          handlers?.onSelect?.({ kind: "edge", id: next.id });
          queueMicrotask(() => moveFocusToEdge(next.id));
        }
        return;
      }
    }

    const handleSelectedEdgeKey = (edgeId: string): boolean => {
      if (key === "Delete" || key === "Backspace") {
        event.preventDefault();
        deleteEdgeById(edgeId);
        return true;
      }
      if (key === "[" || key === "]") {
        event.preventDefault();
        cycleSelectedEdgeAnchor(edgeId, key === "[" ? "source" : "target");
        return true;
      }
      if (event.altKey && key === "0") {
        event.preventDefault();
        resetSelectedEdgeRouting(edgeId);
        return true;
      }
      if (event.altKey && isArrowKey(key)) {
        event.preventDefault();
        nudgeSelectedEdgeBend(edgeId, key, event.shiftKey);
        return true;
      }
      if (isArrowKey(key)) {
        event.preventDefault();
        navigateEdgeSelection(edgeId, key);
        return true;
      }
      return false;
    };

    if (edgeGroup?.dataset.edgeId) {
      const edgeId = edgeGroup.dataset.edgeId;
      if (key === "Enter" || isSpace) {
        event.preventDefault();
        selectEdge(edgeId, false);
        return;
      }
      if (handleSelectedEdgeKey(edgeId)) return;
    }

    if (lastSelection?.kind === "edge" && !card) {
      if (handleSelectedEdgeKey(lastSelection.id)) return;
    }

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

    const frameEl = frameFromTarget(event.target);
    if (frameEl?.dataset.frameId && (key === "Enter" || isSpace)) {
      event.preventDefault();
      handlers?.onSelect?.({ kind: "frame", id: frameEl.dataset.frameId });
      return;
    }

    if (isArrowKey(key)) {
      const resizeHandle = frameResizeHandleFromTarget(event.target);
      if (resizeHandle?.dataset.frameId) {
        const frameId = resizeHandle.dataset.frameId;
        const frame = (lastGraph?.frames ?? []).find((candidate) => candidate.id === frameId);
        if (!frame) return;
        const step = event.shiftKey ? KEYBOARD_STEP_LARGE : KEYBOARD_STEP;
        const dx = key === "ArrowLeft" ? -step : key === "ArrowRight" ? step : 0;
        const dy = key === "ArrowUp" ? -step : key === "ArrowDown" ? step : 0;
        const width = Math.max(MIN_FRAME_WIDTH, frame.width + dx);
        const height = Math.max(MIN_FRAME_HEIGHT, frame.height + dy);
        event.preventDefault();
        lastMutationDomain = "node";
        handlers?.onResizeFrame?.(frameId, { x: frame.x, y: frame.y, width, height });
        return;
      }

      const nodeId = card?.dataset.nodeId ?? (lastSelection?.kind === "node" ? lastSelection.id : null);
      if (nodeId) {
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

      const frameId = frameFromTarget(event.target)?.dataset.frameId ?? (lastSelection?.kind === "frame" ? lastSelection.id : null);
      if (frameId) {
        const frame = (lastGraph?.frames ?? []).find((candidate) => candidate.id === frameId);
        if (!frame) return;
        const step = event.shiftKey ? KEYBOARD_STEP_LARGE : KEYBOARD_STEP;
        const dx = key === "ArrowLeft" ? -step : key === "ArrowRight" ? step : 0;
        const dy = key === "ArrowUp" ? -step : key === "ArrowDown" ? step : 0;
        event.preventDefault();
        lastMutationDomain = "node";
        handlers?.onMoveFrame?.(frameId, frame.x + dx, frame.y + dy);
        return;
      }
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
      let focusedFrameId: string | null = null;
      if (active instanceof Element && element.contains(active)) {
        focusedNodeId =
          active.closest<HTMLElement>(".canvas-node-card")?.dataset.nodeId ?? null;
        focusedEdgeId =
          active.closest<SVGGElement>(".canvas-edge")?.dataset.edgeId ?? null;
        focusedFrameId =
          active.closest<HTMLElement>(".canvas-frame")?.dataset.frameId ?? null;
      }

      lastSelection = selection;
      lastGraph = graph;
      const nodes = graph?.nodes ?? [];
      const edges = graph?.edges ?? [];
      const frames = graph?.frames ?? [];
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
      const selectedFrameId = selection?.kind === "frame" ? selection.id : null;
      const selectedEdgeExists = selectedEdgeId !== null && edges.some((e) => e.id === selectedEdgeId);
      const selectedFrameExists = selectedFrameId !== null && frames.some((f) => f.id === selectedFrameId);

      const tabbableNodeId =
        selectedNodeId !== null && nodes.some((node) => node.id === selectedNodeId)
          ? selectedNodeId
          : (nodes[0]?.id ?? null);
      const edgeTabbableId = selectedEdgeExists ? selectedEdgeId : null;
      const frameTabbableId = selectedFrameExists ? selectedFrameId : null;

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
        const presetClass = presetBadgeClass(presetLabel);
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

      const frameElements = graph ? buildFrameElements(graph, selection) : [];
      for (const frameEl of frameElements) {
        frameEl.tabIndex = frameTabbableId && frameEl.dataset.frameId === frameTabbableId ? 0 : -1;
      }

      const children: (SVGSVGElement | HTMLElement)[] = [];
      children.push(...frameElements);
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

      if (connectSourceId && connectTargetId) {
        const targetCard = findCard(connectTargetId);
        if (targetCard) targetCard.classList.add("canvas-node-card-connect-target");
      }

      applyViewTransform();

      function restoreFocusAfterRender(): boolean {
        if (selection?.kind === "edge") {
          const restoredEdge = findEdgeGroup(focusedEdgeId ?? selection.id);
          if (restoredEdge) {
            restoredEdge.focus();
            return true;
          }
        }

        if (selection?.kind === "frame") {
          const restoredFrame = findFrameEl(focusedFrameId ?? selection.id) ?? findFrameEl(selection.id);
          if (restoredFrame) {
            restoredFrame.focus();
            return true;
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
            return true;
          }
        }

        return false;
      }

      restoreFocusAfterRender();
    },
  };
}
