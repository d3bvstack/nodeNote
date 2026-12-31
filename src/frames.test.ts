import { describe, expect, it } from "vitest";
import type { GraphNode, GroupFrame } from "./contracts";
import {
  DEFAULT_FRAME_NAME,
  DEFAULT_NODE_HEIGHT,
  DEFAULT_NODE_WIDTH,
  applyFrameMove,
  applyFrameRename,
  applyFrameResize,
  autoLayoutGraph,
  createGroupFrame,
  createSpatialHistory,
  frameNestsWithAny,
  isNodeInsideFrame,
  moveFrameWithNodes,
  nodeCenter,
  nodesInsideFrame,
  pushSpatialHistory,
} from "./frames";

function makeNode(overrides: Partial<GraphNode> = {}): GraphNode {
  return {
    id: "n1",
    projectId: "p1",
    title: "Node",
    presetType: null,
    properties: {},
    tags: [],
    status: "draft",
    bodyMarkdown: "",
    x: 0,
    y: 0,
    ...overrides,
  };
}

function makeFrame(overrides: Partial<GroupFrame> = {}): GroupFrame {
  return {
    id: "f1",
    projectId: "p1",
    name: "Frame",
    x: 100,
    y: 100,
    width: 300,
    height: 200,
    ...overrides,
  };
}

describe("frames domain", () => {
  it("creates a frame with defaults and validated rect", () => {
    const frame = createGroupFrame("p1", {}, { id: "f1" });
    expect(frame).toMatchObject({
      id: "f1",
      projectId: "p1",
      name: DEFAULT_FRAME_NAME,
      x: 40,
      y: 40,
      width: 280,
      height: 180,
    });
  });

  it("rejects non-positive or non-finite frame sizes", () => {
    expect(() => createGroupFrame("p1", { width: 0, height: 100 })).toThrow(/size/i);
    expect(() => createGroupFrame("p1", { width: 100, height: -1 })).toThrow(/size/i);
    expect(() => createGroupFrame("p1", { width: Number.NaN, height: 100 })).toThrow(/finite/i);
  });

  it("renames and resizes frames immutably with validation", () => {
    const frame = makeFrame();
    const renamed = applyFrameRename(frame, "  Act 1  ");
    expect(renamed.name).toBe("Act 1");
    expect(frame.name).toBe("Frame");

    const resized = applyFrameResize(frame, { x: 10, y: 20, width: 400, height: 250 });
    expect(resized).toMatchObject({ x: 10, y: 20, width: 400, height: 250 });
    expect(frame).toMatchObject({ x: 100, y: 100, width: 300, height: 200 });
    expect(() => applyFrameResize(frame, { x: 0, y: 0, width: 10, height: 10 })).toThrow(/size/i);
  });

  it("moves frame only when position is finite", () => {
    const frame = makeFrame();
    expect(applyFrameMove(frame, 5, -6)).toMatchObject({ x: 5, y: -6 });
    expect(() => applyFrameMove(frame, Number.POSITIVE_INFINITY, 0)).toThrow(/finite/i);
  });

  it("uses node center containment with min edge included and max edge excluded", () => {
    const frame = makeFrame({ x: 100, y: 100, width: 200, height: 100 });
    const size = { width: DEFAULT_NODE_WIDTH, height: DEFAULT_NODE_HEIGHT };

    // center at min edge: inside
    const onMinEdge = makeNode({ x: 100 - size.width / 2, y: 100 - size.height / 2 });
    expect(nodeCenter(onMinEdge, size)).toEqual({ x: 100, y: 100 });
    expect(isNodeInsideFrame(onMinEdge, frame, size)).toBe(true);

    // center at max edge: outside (exclusive)
    const onMaxEdge = makeNode({ x: 300 - size.width / 2, y: 200 - size.height / 2 });
    expect(nodeCenter(onMaxEdge, size)).toEqual({ x: 300, y: 200 });
    expect(isNodeInsideFrame(onMaxEdge, frame, size)).toBe(false);

    // just inside max edge
    const justInside = makeNode({ x: 299 - size.width / 2, y: 199 - size.height / 2 });
    expect(isNodeInsideFrame(justInside, frame, size)).toBe(true);
  });

  it("moves only nodes whose centers were inside the original frame rect", () => {
    const frame = makeFrame({ id: "f1", x: 0, y: 0, width: 300, height: 200 });
    const inside = makeNode({ id: "in", x: 10, y: 10 });
    const outside = makeNode({ id: "out", x: 500, y: 500 });
    const boundaryOut = makeNode({
      id: "boundary",
      x: 300 - DEFAULT_NODE_WIDTH / 2,
      y: 0,
    }); // center x == max edge => excluded
    const nodes = [inside, outside, boundaryOut];

    const result = moveFrameWithNodes([frame], nodes, "f1", 50, 25);

    expect(result.changed).toBe(true);
    expect(result.movedNodeIds).toEqual(["in"]);
    expect(result.frames.find((f) => f.id === "f1")).toMatchObject({ x: 50, y: 25 });
    expect(result.nodes.find((n) => n.id === "in")).toMatchObject({ x: 60, y: 35 });
    expect(result.nodes.find((n) => n.id === "out")).toMatchObject({ x: 500, y: 500 });
    expect(result.nodes.find((n) => n.id === "boundary")).toMatchObject({
      x: 300 - DEFAULT_NODE_WIDTH / 2,
      y: 0,
    });
    // original inputs unchanged
    expect(frame.x).toBe(0);
    expect(nodes[0].x).toBe(10);
  });

  it("returns unchanged result when moving frame to same position", () => {
    const frame = makeFrame({ id: "f1", x: 10, y: 20 });
    const node = makeNode({ id: "n1", x: 30, y: 40 });
    const result = moveFrameWithNodes([frame], [node], "f1", 10, 20);
    expect(result.changed).toBe(false);
    expect(result.movedNodeIds).toEqual([]);
    expect(result.frames[0]).toMatchObject({ x: 10, y: 20 });
    expect(result.nodes[0]).toMatchObject({ x: 30, y: 40 });
  });

  it("lists contained nodes in input order", () => {
    const frame = makeFrame({ x: 0, y: 0, width: 500, height: 500 });
    const nodes = [makeNode({ id: "a", x: 10, y: 10 }), makeNode({ id: "b", x: 900, y: 0 }), makeNode({ id: "c", x: 20, y: 20 })];
    expect(nodesInsideFrame(nodes, frame)).toEqual(["a", "c"]);
  });

  it("auto-layout is deterministic and no-ops when already laid out", () => {
    const nodes = [
      makeNode({ id: "b", x: 500, y: 500 }),
      makeNode({ id: "a", x: 400, y: 400 }),
    ];
    const frames = [makeFrame({ id: "f1", x: 800, y: 800, width: 300, height: 200 })];

    const first = autoLayoutGraph({ nodes, frames });
    const second = autoLayoutGraph({ nodes: first.nodes, frames: first.frames });

    expect(first.changed).toBe(true);
    expect(second.changed).toBe(false);
    expect(second.nodes.map((n) => ({ id: n.id, x: n.x, y: n.y }))).toEqual(
      first.nodes.map((n) => ({ id: n.id, x: n.x, y: n.y })),
    );
  });

  it("auto-layout refits frame to contained nodes and leaves empty frames unchanged", () => {
    const emptyFrame = makeFrame({ id: "empty", x: 1500, y: 1500, width: 300, height: 200 });
    const frame = makeFrame({ id: "f1", x: 0, y: 0, width: 400, height: 200 });
    const insideA = makeNode({ id: "a", x: 10, y: 10 });
    const insideB = makeNode({ id: "b", x: 100, y: 10 });
    const outside = makeNode({ id: "z", x: 900, y: 900 });
    // Containment: a and b inside frame, z outside all frames, emptyFrame contains no nodes.
    const result = autoLayoutGraph({ nodes: [outside, insideB, insideA], frames: [frame, emptyFrame] });

    const laidOutIds = result.nodes.map((n) => n.id);
    expect(laidOutIds).toEqual(["z", "b", "a"]); // original array order preserved in output
    // deterministic positions by (y,x,id) sort => a(10,10), b(10,100), z(900,900)
    const a = result.nodes.find((n) => n.id === "a")!;
    const b = result.nodes.find((n) => n.id === "b")!;
    const z = result.nodes.find((n) => n.id === "z")!;
    expect(a).toMatchObject({ x: 40, y: 40 });
    expect(b).toMatchObject({ x: 300, y: 40 });
    expect(z).toMatchObject({ x: 40, y: 180 });

    const fitted = result.frames.find((f) => f.id === "f1")!;
    expect(fitted.x).toBe(16); // 40 - 24 padding
    expect(fitted.y).toBe(16);
    expect(fitted.width).toBe(488); // (300+180) - 40 + 48
    expect(fitted.height).toBe(120); // 72 + 48

    const unchanged = result.frames.find((f) => f.id === "empty")!;
    expect(unchanged).toMatchObject({ x: 1500, y: 1500, width: 300, height: 200 });
  });

  it("auto-layout keeps frame membership based on original containment when frame is far from origin", () => {
    const frame = makeFrame({ id: "f1", x: 800, y: 800, width: 300, height: 200 });
    const inside = makeNode({ id: "a", x: 810, y: 810 });
    const outside = makeNode({ id: "b", x: 10, y: 10 });

    const result = autoLayoutGraph({ nodes: [inside, outside], frames: [frame] });

    const a = result.nodes.find((n) => n.id === "a")!;
    const b = result.nodes.find((n) => n.id === "b")!;
    // (y,x,id): b(10,10) < a(810,810)
    expect(b).toMatchObject({ x: 40, y: 40 });
    expect(a).toMatchObject({ x: 300, y: 40 });

    const fitted = result.frames.find((f) => f.id === "f1")!;
    expect(fitted.x).toBe(276);
    expect(fitted.y).toBe(16);
    expect(fitted.width).toBe(228);
    expect(fitted.height).toBe(120);
  });

  it("auto-layout does not create nested frames when partially overlapping frames share a contained node", () => {
    // Two partially overlapping frames (neither fully contains the other) that
    // both contain the same node center. Refit would make them identical.
    const frameA = makeFrame({ id: "fa", x: 0, y: 0, width: 200, height: 200 });
    const frameB = makeFrame({ id: "fb", x: 100, y: 0, width: 200, height: 200 });
    const shared = makeNode({ id: "n1", x: 60, y: 64 }); // center (150,100) inside both

    expect(isNodeInsideFrame(shared, frameA)).toBe(true);
    expect(isNodeInsideFrame(shared, frameB)).toBe(true);
    expect(frameNestsWithAny(frameA, [frameB], frameA.id)).toBe(false);

    const result = autoLayoutGraph({ nodes: [shared], frames: [frameA, frameB] });

    const a = result.frames.find((f) => f.id === "fa")!;
    const b = result.frames.find((f) => f.id === "fb")!;
    // Must not nest after auto-layout (identical rects would nest).
    const aRect = { x: a.x, y: a.y, width: a.width, height: a.height };
    const bRect = { x: b.x, y: b.y, width: b.width, height: b.height };
    const contains = (outer: typeof aRect, inner: typeof aRect) =>
      inner.x >= outer.x &&
      inner.y >= outer.y &&
      inner.x + inner.width <= outer.x + outer.width &&
      inner.y + inner.height <= outer.y + outer.height;
    expect(contains(aRect, bRect) || contains(bRect, aRect)).toBe(false);
  });

  it("auto-layout tie-breaks nodes by id when y and x are identical", () => {
    const a = makeNode({ id: "a", x: 10, y: 10 });
    const b = makeNode({ id: "b", x: 10, y: 10 });
    const result = autoLayoutGraph({ nodes: [b, a], frames: [] });
    expect(result.nodes.map((n) => n.id)).toEqual(["b", "a"]); // original order preserved
    // positions assigned by sorted order (a then b)
    expect(result.nodes.find((n) => n.id === "a")).toMatchObject({ x: 40, y: 40 });
    expect(result.nodes.find((n) => n.id === "b")).toMatchObject({ x: 300, y: 40 });
  });

  it("auto-layout keeps already-nested original frames unchanged (defensive no-op)", () => {
    // Invalid pre-state: frames already nest. Auto-layout must not worsen it;
    // safety net restores originals when nesting persists.
    const outer = makeFrame({ id: "outer", x: 0, y: 0, width: 400, height: 300 });
    const inner = makeFrame({ id: "inner", x: 20, y: 20, width: 100, height: 100 });
    const node = makeNode({ id: "n1", x: 900, y: 900 }); // outside both
    const result = autoLayoutGraph({ nodes: [node], frames: [outer, inner] });
    expect(result.frames.find((f) => f.id === "outer")).toMatchObject({ x: 0, y: 0, width: 400, height: 300 });
    expect(result.frames.find((f) => f.id === "inner")).toMatchObject({ x: 20, y: 20, width: 100, height: 100 });
  });

  it("detects nested frame rects", () => {
    const outer = makeFrame({ id: "outer", x: 0, y: 0, width: 400, height: 300 });
    const inner = makeFrame({ id: "inner", x: 20, y: 20, width: 100, height: 100 });
    const sibling = makeFrame({ id: "sib", x: 500, y: 500, width: 100, height: 100 });

    expect(frameNestsWithAny(inner, [outer], inner.id)).toBe(true);
    expect(frameNestsWithAny(outer, [inner], outer.id)).toBe(true);
    expect(frameNestsWithAny(sibling, [outer], sibling.id)).toBe(false);
  });

  it("coalesces consecutive move-node history entries for the same node", () => {
    const base = { nodes: [makeNode({ id: "n1", x: 0, y: 0 })], frames: [] };
    let h = createSpatialHistory();
    h = pushSpatialHistory(h, "Move node", base, { nodes: [makeNode({ id: "n1", x: 10, y: 0 })], frames: [] });
    h = pushSpatialHistory(
      h,
      "Move node",
      { nodes: [makeNode({ id: "n1", x: 10, y: 0 })], frames: [] },
      { nodes: [makeNode({ id: "n1", x: 20, y: 0 })], frames: [] },
    );
    expect(h.past).toHaveLength(1);
    expect(h.past[0]?.before.nodes[0]?.x).toBe(0);
    expect(h.past[0]?.after.nodes[0]?.x).toBe(20);
  });

  it("does not coalesce moves of different nodes or different labels", () => {
    const base = {
      nodes: [makeNode({ id: "n1", x: 0, y: 0 }), makeNode({ id: "n2", x: 0, y: 0 })],
      frames: [],
    };
    let h = createSpatialHistory();
    h = pushSpatialHistory(h, "Move node", base, {
      nodes: [makeNode({ id: "n1", x: 10, y: 0 }), makeNode({ id: "n2", x: 0, y: 0 })],
      frames: [],
    });
    h = pushSpatialHistory(
      h,
      "Move node",
      { nodes: [makeNode({ id: "n1", x: 10, y: 0 }), makeNode({ id: "n2", x: 0, y: 0 })], frames: [] },
      { nodes: [makeNode({ id: "n1", x: 10, y: 0 }), makeNode({ id: "n2", x: 5, y: 0 })], frames: [] },
    );
    expect(h.past).toHaveLength(2);

    let h2 = createSpatialHistory();
    h2 = pushSpatialHistory(h2, "Move node", base, {
      nodes: [makeNode({ id: "n1", x: 10, y: 0 }), makeNode({ id: "n2", x: 0, y: 0 })],
      frames: [],
    });
    h2 = pushSpatialHistory(
      h2,
      "Edit node",
      { nodes: [makeNode({ id: "n1", x: 10, y: 0 }), makeNode({ id: "n2", x: 0, y: 0 })], frames: [] },
      { nodes: [makeNode({ id: "n1", x: 10, y: 0, title: "X" }), makeNode({ id: "n2", x: 0, y: 0 })], frames: [] },
    );
    expect(h2.past).toHaveLength(2);
  });

  it("coalesces consecutive move-frame history entries for the same frame", () => {
    const base = {
      nodes: [makeNode({ id: "n1", x: 120, y: 120 })],
      frames: [makeFrame({ id: "f1", x: 100, y: 100, width: 200, height: 200 })],
    };
    let h = createSpatialHistory();
    h = pushSpatialHistory(h, "Move frame", base, {
      nodes: [makeNode({ id: "n1", x: 130, y: 120 })],
      frames: [makeFrame({ id: "f1", x: 110, y: 100, width: 200, height: 200 })],
    });
    h = pushSpatialHistory(
      h,
      "Move frame",
      { nodes: [makeNode({ id: "n1", x: 130, y: 120 })], frames: [makeFrame({ id: "f1", x: 110, y: 100, width: 200, height: 200 })] },
      { nodes: [makeNode({ id: "n1", x: 140, y: 120 })], frames: [makeFrame({ id: "f1", x: 120, y: 100, width: 200, height: 200 })] },
    );
    expect(h.past).toHaveLength(1);
    expect(h.past[0]?.before.frames[0]?.x).toBe(100);
    expect(h.past[0]?.after.frames[0]?.x).toBe(120);
    expect(h.past[0]?.after.nodes[0]?.x).toBe(140);
  });

  it("does not coalesce move history when structure or moved entity is ambiguous", () => {
    const base = {
      nodes: [makeNode({ id: "n1", x: 0, y: 0 }), makeNode({ id: "n2", x: 0, y: 0 })],
      frames: [makeFrame({ id: "f1", x: 0, y: 0 })],
    };
    // Multiple nodes moved in one step.
    let h = createSpatialHistory();
    h = pushSpatialHistory(h, "Move node", base, {
      nodes: [makeNode({ id: "n1", x: 1, y: 0 }), makeNode({ id: "n2", x: 2, y: 0 })],
      frames: [makeFrame({ id: "f1", x: 0, y: 0 })],
    });
    h = pushSpatialHistory(
      h,
      "Move node",
      { nodes: [makeNode({ id: "n1", x: 1, y: 0 }), makeNode({ id: "n2", x: 2, y: 0 })], frames: [makeFrame({ id: "f1", x: 0, y: 0 })] },
      { nodes: [makeNode({ id: "n1", x: 3, y: 0 }), makeNode({ id: "n2", x: 4, y: 0 })], frames: [makeFrame({ id: "f1", x: 0, y: 0 })] },
    );
    expect(h.past).toHaveLength(2);

    // Frame changed during a node-move label.
    let h2 = createSpatialHistory();
    h2 = pushSpatialHistory(h2, "Move node", base, {
      nodes: [makeNode({ id: "n1", x: 1, y: 0 }), makeNode({ id: "n2", x: 0, y: 0 })],
      frames: [makeFrame({ id: "f1", x: 5, y: 0 })],
    });
    h2 = pushSpatialHistory(
      h2,
      "Move node",
      { nodes: [makeNode({ id: "n1", x: 1, y: 0 }), makeNode({ id: "n2", x: 0, y: 0 })], frames: [makeFrame({ id: "f1", x: 5, y: 0 })] },
      { nodes: [makeNode({ id: "n1", x: 2, y: 0 }), makeNode({ id: "n2", x: 0, y: 0 })], frames: [makeFrame({ id: "f1", x: 5, y: 0 })] },
    );
    expect(h2.past).toHaveLength(2);

    // Move frame but no frame actually moved.
    let h3 = createSpatialHistory();
    h3 = pushSpatialHistory(h3, "Move frame", base, base);
    h3 = pushSpatialHistory(h3, "Move frame", base, base);
    expect(h3.past).toHaveLength(2);

    // Node id mismatch / structural change.
    let h4 = createSpatialHistory();
    h4 = pushSpatialHistory(h4, "Move node", base, {
      nodes: [makeNode({ id: "n1", x: 1, y: 0 }), makeNode({ id: "other", x: 0, y: 0 })],
      frames: [makeFrame({ id: "f1", x: 0, y: 0 })],
    });
    h4 = pushSpatialHistory(
      h4,
      "Move node",
      { nodes: [makeNode({ id: "n1", x: 1, y: 0 }), makeNode({ id: "other", x: 0, y: 0 })], frames: [makeFrame({ id: "f1", x: 0, y: 0 })] },
      { nodes: [makeNode({ id: "n1", x: 2, y: 0 }), makeNode({ id: "other", x: 0, y: 0 })], frames: [makeFrame({ id: "f1", x: 0, y: 0 })] },
    );
    expect(h4.past).toHaveLength(2);

    // Move frame with frame id mismatch.
    let h5 = createSpatialHistory();
    h5 = pushSpatialHistory(h5, "Move frame", base, {
      nodes: [makeNode({ id: "n1", x: 1, y: 0 }), makeNode({ id: "n2", x: 0, y: 0 })],
      frames: [makeFrame({ id: "fx", x: 1, y: 0 })],
    });
    h5 = pushSpatialHistory(
      h5,
      "Move frame",
      { nodes: [makeNode({ id: "n1", x: 1, y: 0 }), makeNode({ id: "n2", x: 0, y: 0 })], frames: [makeFrame({ id: "fx", x: 1, y: 0 })] },
      { nodes: [makeNode({ id: "n1", x: 2, y: 0 }), makeNode({ id: "n2", x: 0, y: 0 })], frames: [makeFrame({ id: "fx", x: 2, y: 0 })] },
    );
    expect(h5.past).toHaveLength(2);

    // Structural length mismatch.
    let h6 = createSpatialHistory();
    h6 = pushSpatialHistory(h6, "Move node", base, { nodes: [makeNode({ id: "n1", x: 1, y: 0 })], frames: [makeFrame({ id: "f1", x: 0, y: 0 })] });
    h6 = pushSpatialHistory(h6, "Move node", { nodes: [makeNode({ id: "n1", x: 1, y: 0 })], frames: [makeFrame({ id: "f1", x: 0, y: 0 })] }, { nodes: [makeNode({ id: "n1", x: 2, y: 0 })], frames: [makeFrame({ id: "f1", x: 0, y: 0 })] });
    expect(h6.past).toHaveLength(2);

    // Frame count mismatch.
    let h6b = createSpatialHistory();
    h6b = pushSpatialHistory(h6b, "Move node", { nodes: [makeNode({ id: "n1", x: 0, y: 0 })], frames: [] }, { nodes: [makeNode({ id: "n1", x: 1, y: 0 })], frames: [] });
    h6b = pushSpatialHistory(h6b, "Move node", { nodes: [makeNode({ id: "n1", x: 1, y: 0 })], frames: [] }, { nodes: [makeNode({ id: "n1", x: 2, y: 0 })], frames: [makeFrame({ id: "f1", x: 0, y: 0 })] });
    expect(h6b.past).toHaveLength(2);

    // Multiple frames moved.
    const twoFrames = {
      nodes: [makeNode({ id: "n1", x: 0, y: 0 }), makeNode({ id: "n2", x: 0, y: 0 })],
      frames: [makeFrame({ id: "f1", x: 0, y: 0 }), makeFrame({ id: "f2", x: 300, y: 0 })],
    };
    let h7 = createSpatialHistory();
    h7 = pushSpatialHistory(h7, "Move frame", twoFrames, {
      nodes: twoFrames.nodes,
      frames: [makeFrame({ id: "f1", x: 1, y: 0 }), makeFrame({ id: "f2", x: 301, y: 0 })],
    });
    h7 = pushSpatialHistory(
      h7,
      "Move frame",
      { nodes: twoFrames.nodes, frames: [makeFrame({ id: "f1", x: 1, y: 0 }), makeFrame({ id: "f2", x: 301, y: 0 })] },
      { nodes: twoFrames.nodes, frames: [makeFrame({ id: "f1", x: 2, y: 0 }), makeFrame({ id: "f2", x: 302, y: 0 })] },
    );
    expect(h7.past).toHaveLength(2);

    // Move node label but no node moved.
    let h8 = createSpatialHistory();
    h8 = pushSpatialHistory(h8, "Move node", base, base);
    h8 = pushSpatialHistory(h8, "Move node", base, base);
    expect(h8.past).toHaveLength(2);

    // Move frame with node id mismatch.
    let h9 = createSpatialHistory();
    h9 = pushSpatialHistory(h9, "Move frame", base, {
      nodes: [makeNode({ id: "n1", x: 1, y: 0 }), makeNode({ id: "other", x: 0, y: 0 })],
      frames: [makeFrame({ id: "f1", x: 1, y: 0 })],
    });
    h9 = pushSpatialHistory(
      h9,
      "Move frame",
      { nodes: [makeNode({ id: "n1", x: 1, y: 0 }), makeNode({ id: "other", x: 0, y: 0 })], frames: [makeFrame({ id: "f1", x: 1, y: 0 })] },
      { nodes: [makeNode({ id: "n1", x: 2, y: 0 }), makeNode({ id: "other", x: 0, y: 0 })], frames: [makeFrame({ id: "f1", x: 2, y: 0 })] },
    );
    expect(h9.past).toHaveLength(2);

    // Move frame with node count mismatch.
    let h10 = createSpatialHistory();
    h10 = pushSpatialHistory(h10, "Move frame", base, {
      nodes: [makeNode({ id: "n1", x: 1, y: 0 })],
      frames: [makeFrame({ id: "f1", x: 1, y: 0 })],
    });
    h10 = pushSpatialHistory(
      h10,
      "Move frame",
      { nodes: [makeNode({ id: "n1", x: 1, y: 0 })], frames: [makeFrame({ id: "f1", x: 1, y: 0 })] },
      { nodes: [makeNode({ id: "n1", x: 2, y: 0 })], frames: [makeFrame({ id: "f1", x: 2, y: 0 })] },
    );
    expect(h10.past).toHaveLength(2);
  });
});
