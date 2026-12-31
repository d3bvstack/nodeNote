import type { GraphNode, GroupFrame, Id } from "./contracts";
import { cloneJson } from "./guards";
import {
  canRedoHistory,
  canUndoHistory,
  createHistory,
  pushHistory,
  redoHistory,
  undoHistory,
  type History,
} from "./history";

export const DEFAULT_FRAME_NAME = "Frame";
export const MIN_FRAME_WIDTH = 120;
export const MIN_FRAME_HEIGHT = 80;
export const DEFAULT_NODE_WIDTH = 180;
export const DEFAULT_NODE_HEIGHT = 72;
const FRAME_PADDING = 24;
const AUTO_LAYOUT_ORIGIN_X = 40;
const AUTO_LAYOUT_ORIGIN_Y = 40;
const AUTO_LAYOUT_COL_GAP = 260;
const AUTO_LAYOUT_ROW_GAP = 140;
const MAX_SPATIAL_HISTORY_ENTRIES = 100;

export interface FrameRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface NodeSize {
  width: number;
  height: number;
}

export interface SpatialSlice {
  nodes: GraphNode[];
  frames: GroupFrame[];
}

export type SpatialHistory = History<SpatialSlice>;

function isFiniteNumber(value: number): boolean {
  return Number.isFinite(value);
}

function assertFiniteRect(rect: FrameRect): void {
  if (
    !isFiniteNumber(rect.x) ||
    !isFiniteNumber(rect.y) ||
    !isFiniteNumber(rect.width) ||
    !isFiniteNumber(rect.height)
  ) {
    throw new Error("Frame rect must contain finite numbers.");
  }
}

function normalizeFrameName(name: string | undefined): string {
  const trimmed = name?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : DEFAULT_FRAME_NAME;
}

export function cloneFrames(frames: readonly GroupFrame[]): GroupFrame[] {
  return cloneJson([...frames]);
}

function cloneSpatialSlice(slice: SpatialSlice): SpatialSlice {
  return {
    nodes: cloneJson([...slice.nodes]),
    frames: cloneFrames(slice.frames),
  };
}

function normalizeFrameRect(rect: FrameRect): FrameRect {
  assertFiniteRect(rect);
  if (rect.width < MIN_FRAME_WIDTH || rect.height < MIN_FRAME_HEIGHT) {
    throw new Error(
      `Frame size must be at least ${MIN_FRAME_WIDTH}x${MIN_FRAME_HEIGHT}.`,
    );
  }
  return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
}

function frameContainsRect(outer: FrameRect, inner: FrameRect): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
}

function rectsNest(a: FrameRect, b: FrameRect): boolean {
  return frameContainsRect(a, b) || frameContainsRect(b, a);
}

export function frameNestsWithAny(
  rect: FrameRect,
  frames: readonly GroupFrame[],
  ignoreId?: string,
): boolean {
  return frames.some((frame) => {
    if (frame.id === ignoreId) return false;
    const other = { x: frame.x, y: frame.y, width: frame.width, height: frame.height };
    return frameContainsRect(other, rect) || frameContainsRect(rect, other);
  });
}

export function createGroupFrame(
  projectId: Id,
  fields: Partial<Pick<GroupFrame, "name" | "x" | "y" | "width" | "height">> = {},
  options: { id?: string } = {},
): GroupFrame {
  const rect = normalizeFrameRect({
    x: fields.x ?? 40,
    y: fields.y ?? 40,
    width: fields.width ?? 280,
    height: fields.height ?? 180,
  });
  return {
    id: options.id ?? crypto.randomUUID(),
    projectId,
    name: normalizeFrameName(fields.name),
    ...rect,
  };
}

export function applyFrameRename(frame: GroupFrame, name: string): GroupFrame {
  return { ...frame, name: normalizeFrameName(name) };
}

export function applyFrameMove(frame: GroupFrame, x: number, y: number): GroupFrame {
  if (!isFiniteNumber(x) || !isFiniteNumber(y)) {
    throw new Error("Frame position must be a finite number.");
  }
  return { ...frame, x, y };
}

export function applyFrameResize(frame: GroupFrame, rect: FrameRect): GroupFrame {
  return { ...frame, ...normalizeFrameRect(rect) };
}

function nodeSizeOrDefault(size?: NodeSize): NodeSize {
  return {
    width:
      size && isFiniteNumber(size.width) && size.width > 0
        ? size.width
        : DEFAULT_NODE_WIDTH,
    height:
      size && isFiniteNumber(size.height) && size.height > 0
        ? size.height
        : DEFAULT_NODE_HEIGHT,
  };
}

export function nodeCenter(
  node: Pick<GraphNode, "x" | "y">,
  size?: NodeSize,
): { x: number; y: number } {
  const resolved = nodeSizeOrDefault(size);
  return {
    x: node.x + resolved.width / 2,
    y: node.y + resolved.height / 2,
  };
}

export function isNodeInsideFrame(
  node: Pick<GraphNode, "x" | "y">,
  frame: Pick<GroupFrame, "x" | "y" | "width" | "height">,
  size?: NodeSize,
): boolean {
  const center = nodeCenter(node, size);
  return (
    center.x >= frame.x &&
    center.x < frame.x + frame.width &&
    center.y >= frame.y &&
    center.y < frame.y + frame.height
  );
}

export function nodesInsideFrame(
  nodes: readonly GraphNode[],
  frame: Pick<GroupFrame, "x" | "y" | "width" | "height">,
  sizeById?: ReadonlyMap<string, NodeSize>,
): string[] {
  return nodes
    .filter((node) => isNodeInsideFrame(node, frame, sizeById?.get(node.id)))
    .map((node) => node.id);
}

export function moveFrameWithNodes(
  frames: readonly GroupFrame[],
  nodes: readonly GraphNode[],
  frameId: string,
  nextX: number,
  nextY: number,
  sizeById?: ReadonlyMap<string, NodeSize>,
): { frames: GroupFrame[]; nodes: GraphNode[]; movedNodeIds: string[]; changed: boolean } {
  const index = frames.findIndex((frame) => frame.id === frameId);
  if (index < 0) {
    throw new Error(`Frame not found: ${frameId}`);
  }
  const original = frames[index]!;
  const movedFrame = applyFrameMove(original, nextX, nextY);
  const dx = movedFrame.x - original.x;
  const dy = movedFrame.y - original.y;
  if (dx === 0 && dy === 0) {
    return { frames: [...frames], nodes: [...nodes], movedNodeIds: [], changed: false };
  }

  const movedNodeIds = new Set(nodesInsideFrame(nodes, original, sizeById));
  const nextFrames = frames.map((frame) => (frame.id === frameId ? movedFrame : frame));
  const nextNodes = nodes.map((node) =>
    movedNodeIds.has(node.id) ? { ...cloneJson(node), x: node.x + dx, y: node.y + dy } : node,
  );
  return { frames: nextFrames, nodes: nextNodes, movedNodeIds: [...movedNodeIds], changed: true };
}

function layoutColumns(nodeCount: number): number {
  return Math.max(1, Math.ceil(Math.sqrt(nodeCount)));
}

export function autoLayoutGraph(input: {
  nodes: readonly GraphNode[];
  frames: readonly GroupFrame[];
  nodeSizeById?: ReadonlyMap<string, NodeSize>;
}): { nodes: GraphNode[]; frames: GroupFrame[]; changed: boolean } {
  const nodes = input.nodes;
  const frames = input.frames;
  const nodeSizeById = input.nodeSizeById;

  const ordered = [...nodes].sort((a, b) => {
    if (a.y !== b.y) return a.y - b.y;
    if (a.x !== b.x) return a.x - b.x;
    return a.id.localeCompare(b.id);
  });

  const cols = layoutColumns(ordered.length);
  const positions = new Map<string, { x: number; y: number }>();
  ordered.forEach((node, index) => {
    const col = index % cols;
    const row = Math.floor(index / cols);
    positions.set(node.id, {
      x: AUTO_LAYOUT_ORIGIN_X + col * AUTO_LAYOUT_COL_GAP,
      y: AUTO_LAYOUT_ORIGIN_Y + row * AUTO_LAYOUT_ROW_GAP,
    });
  });

  const nextNodes = nodes.map((node) => {
    const pos = positions.get(node.id);
    if (!pos) return cloneJson(node);
    return { ...cloneJson(node), x: pos.x, y: pos.y };
  });

  const nextNodesById = new Map(nextNodes.map((node) => [node.id, node]));
  const nextFrames = frames.map((frame) => {
    const containedIds = nodes
      .filter((node) => isNodeInsideFrame(node, frame, nodeSizeById?.get(node.id)))
      .map((node) => node.id);
    if (containedIds.length === 0) return { ...frame };

    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (const nodeId of containedIds) {
      const node = nextNodesById.get(nodeId);
      if (!node) continue;
      const size = nodeSizeOrDefault(nodeSizeById?.get(nodeId));
      minX = Math.min(minX, node.x);
      minY = Math.min(minY, node.y);
      maxX = Math.max(maxX, node.x + size.width);
      maxY = Math.max(maxY, node.y + size.height);
    }

    if (!Number.isFinite(minX) || !Number.isFinite(minY)) return { ...frame };
    const nextRect = {
      x: minX - FRAME_PADDING,
      y: minY - FRAME_PADDING,
      width: Math.max(MIN_FRAME_WIDTH, maxX - minX + FRAME_PADDING * 2),
      height: Math.max(MIN_FRAME_HEIGHT, maxY - minY + FRAME_PADDING * 2),
    };
    return { ...frame, ...nextRect };
  });

  // Preserve the non-nesting invariant: if any refit would nest with another
  // frame (candidate or original), revert the refit to the original frame.
  // Originals are pre-validated as non-nested; reverting only removes nesting.
  const resolvedFrames = nextFrames.map((frame) => ({ ...frame }));
  for (let pass = 0; pass < resolvedFrames.length + 1; pass += 1) {
    let reverted = false;
    for (let i = 0; i < resolvedFrames.length; i += 1) {
      for (let j = i + 1; j < resolvedFrames.length; j += 1) {
        if (!rectsNest(resolvedFrames[i], resolvedFrames[j])) continue;
        const originalI = frames[i];
        const originalJ = frames[j];
        if (originalI && resolvedFrames[i] !== originalI) {
          const sameAsOriginal =
            resolvedFrames[i].x === originalI.x &&
            resolvedFrames[i].y === originalI.y &&
            resolvedFrames[i].width === originalI.width &&
            resolvedFrames[i].height === originalI.height;
          if (!sameAsOriginal) {
            resolvedFrames[i] = { ...originalI };
            reverted = true;
          }
        }
        if (originalJ && resolvedFrames[j] !== originalJ) {
          const sameAsOriginal =
            resolvedFrames[j].x === originalJ.x &&
            resolvedFrames[j].y === originalJ.y &&
            resolvedFrames[j].width === originalJ.width &&
            resolvedFrames[j].height === originalJ.height;
          if (!sameAsOriginal) {
            resolvedFrames[j] = { ...originalJ };
            reverted = true;
          }
        }
      }
    }
    if (!reverted) break;
  }

  // Safety net: if originals were somehow already nesting (should not happen),
  // prefer originals over refits to avoid introducing new nesting.
  for (let i = 0; i < resolvedFrames.length; i += 1) {
    for (let j = i + 1; j < resolvedFrames.length; j += 1) {
      if (!rectsNest(resolvedFrames[i], resolvedFrames[j])) continue;
      const originalI = frames[i];
      const originalJ = frames[j];
      if (originalI) resolvedFrames[i] = { ...originalI };
      if (originalJ) resolvedFrames[j] = { ...originalJ };
    }
  }

  const changed =
    nextNodes.some((node, i) => {
      const before = nodes[i];
      return !before || before.x !== node.x || before.y !== node.y;
    }) ||
    resolvedFrames.some((frame, i) => {
      const before = frames[i];
      return (
        !before ||
        before.x !== frame.x ||
        before.y !== frame.y ||
        before.width !== frame.width ||
        before.height !== frame.height
      );
    });

  return { nodes: nextNodes, frames: resolvedFrames, changed };
}

export function createSpatialHistory(): SpatialHistory {
  return createHistory<SpatialSlice>();
}

export function canUndoSpatialHistory(history: SpatialHistory): boolean {
  return canUndoHistory(history);
}

export function canRedoSpatialHistory(history: SpatialHistory): boolean {
  return canRedoHistory(history);
}

function movedSpatialEntityKey(
  label: string,
  before: SpatialSlice,
  after: SpatialSlice,
): string | null {
  if (label !== "Move node" && label !== "Move frame") return null;
  if (before.frames.length !== after.frames.length || before.nodes.length !== after.nodes.length) {
    return null;
  }

  const changedFrameIds: string[] = [];
  for (let i = 0; i < before.frames.length; i += 1) {
    const b = before.frames[i];
    const a = after.frames[i];
    if (!b || !a || b.id !== a.id) return null;
    if (b.x !== a.x || b.y !== a.y || b.width !== a.width || b.height !== a.height || b.name !== a.name) {
      changedFrameIds.push(a.id);
    }
  }

  const changedNodeIds: string[] = [];
  for (let i = 0; i < before.nodes.length; i += 1) {
    const b = before.nodes[i];
    const a = after.nodes[i];
    if (!b || !a || b.id !== a.id) return null;
    if (b.x !== a.x || b.y !== a.y) changedNodeIds.push(a.id);
  }

  if (label === "Move node") {
    return changedFrameIds.length === 0 && changedNodeIds.length === 1
      ? `node:${changedNodeIds[0]}`
      : null;
  }

  return changedFrameIds.length === 1 ? `frame:${changedFrameIds[0]}` : null;
}

export function pushSpatialHistory(
  history: SpatialHistory,
  label: string,
  before: SpatialSlice,
  after: SpatialSlice,
): SpatialHistory {
  const key = movedSpatialEntityKey(label, before, after);
  const last = history.past[history.past.length - 1];
  if (key && last && last.label === label) {
    const lastKey = movedSpatialEntityKey(last.label, last.before, last.after);
    if (lastKey === key) {
      const past = history.past.slice();
      past[past.length - 1] = {
        label,
        before: last.before,
        after: cloneSpatialSlice(after),
      };
      return { past, future: [] };
    }
  }
  return pushHistory(
    history,
    label,
    before,
    after,
    cloneSpatialSlice,
    MAX_SPATIAL_HISTORY_ENTRIES,
  );
}

export function undoSpatialHistory(
  history: SpatialHistory,
): { history: SpatialHistory; slice: SpatialSlice; label: string } | null {
  const result = undoHistory(history, cloneSpatialSlice);
  if (!result) return null;
  return { history: result.history, slice: result.value, label: result.label };
}

export function redoSpatialHistory(
  history: SpatialHistory,
): { history: SpatialHistory; slice: SpatialSlice; label: string } | null {
  const result = redoHistory(history, cloneSpatialSlice);
  if (!result) return null;
  return { history: result.history, slice: result.value, label: result.label };
}
