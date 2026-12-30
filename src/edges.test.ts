import { describe, expect, it } from "vitest";
import type { ProjectGraph } from "./contracts";
import { SEEDED_EDGE_TYPES } from "./contracts";
import {
  applyEdgeEdit,
  applyEdgeTypeEdit,
  canRedoEdgeHistory,
  canUndoEdgeHistory,
  createEdgeHistory,
  createEdgeType,
  createGraphEdge,
  deleteEdgeType,
  directedDefaultForType,
  edgeFieldsEqual,
  edgeSliceOf,
  editableFieldsOfEdge,
  MAX_EDGE_HISTORY_ENTRIES,
  pushEdgeHistory,
  redoEdgeHistory,
  reverseEdge,
  undoEdgeHistory,
  type EdgeGraphContext,
} from "./edges";

function makeGraph(overrides: Partial<ProjectGraph> = {}): ProjectGraph {
  return {
    project: {
      id: "p1",
      name: "Test World",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    },
    nodes: [
      {
        id: "n1", projectId: "p1", title: "Aria", presetType: "character",
        properties: {}, tags: [], status: "canon", bodyMarkdown: "", x: 0, y: 0,
      },
      {
        id: "n2", projectId: "p1", title: "Maren", presetType: "character",
        properties: {}, tags: [], status: "draft", bodyMarkdown: "", x: 10, y: 0,
      },
      {
        id: "foreign", projectId: "p2", title: "Outsider", presetType: null,
        properties: {}, tags: [], status: "draft", bodyMarkdown: "", x: 0, y: 0,
      },
    ],
    edges: [],
    edgeTypes: [...SEEDED_EDGE_TYPES],
    frames: [],
    ...overrides,
  };
}

describe("createGraphEdge", () => {
  it("defaults directed from the seeded type (directed and undirected)", () => {
    const graph = makeGraph();
    expect(
      createGraphEdge(graph, { sourceId: "n1", targetId: "n2", typeId: "causes" }).directed,
    ).toBe(true);
    expect(
      createGraphEdge(graph, { sourceId: "n1", targetId: "n2", typeId: "allied-with" }).directed,
    ).toBe(false);
    expect(
      createGraphEdge(graph, { sourceId: "n1", targetId: "n2", typeId: "opposes" }).directed,
    ).toBe(false);
    expect(
      createGraphEdge(graph, { sourceId: "n1", targetId: "n2", typeId: "mentions" }).directed,
    ).toBe(true);
  });

  it("lets an explicit directed value override the type default", () => {
    const graph = makeGraph();
    expect(
      createGraphEdge(graph, { sourceId: "n1", targetId: "n2", typeId: "causes", directed: false }).directed,
    ).toBe(false);
    expect(
      createGraphEdge(graph, { sourceId: "n1", targetId: "n2", typeId: "allied-with", directed: true }).directed,
    ).toBe(true);
  });

  it("allows multiple Edges between the same pair, even the same type", () => {
    const graph = makeGraph();
    const first = createGraphEdge(graph, { sourceId: "n1", targetId: "n2", typeId: "causes" });
    const withFirst: EdgeGraphContext = { ...graph, edges: [first] };
    const second = createGraphEdge(withFirst, { sourceId: "n1", targetId: "n2", typeId: "causes" });
    expect(second.id).not.toBe(first.id);
    expect(second.sourceId).toBe("n1");
    expect(second.targetId).toBe("n2");
  });

  it("allows a custom-typed Edge", () => {
    const graph = makeGraph();
    const type = createEdgeType(graph, { name: "Owes a debt to", directedByDefault: true });
    const withType: EdgeGraphContext = { ...graph, edgeTypes: [...graph.edgeTypes, type] };
    const edge = createGraphEdge(withType, { sourceId: "n1", targetId: "n2", typeId: type.id });
    expect(edge.typeId).toBe("owes-a-debt-to");
    expect(edge.directed).toBe(true);
  });

  it("allows a self-loop (source === target)", () => {
    const graph = makeGraph();
    const edge = createGraphEdge(graph, { sourceId: "n1", targetId: "n1", typeId: "mentions" });
    expect(edge.sourceId).toBe(edge.targetId);
  });

  it("rejects cross-Project source and target Nodes", () => {
    const graph = makeGraph();
    expect(() =>
      createGraphEdge(graph, { sourceId: "foreign", targetId: "n2", typeId: "causes" }),
    ).toThrow(/different Project/);
    expect(() =>
      createGraphEdge(graph, { sourceId: "n1", targetId: "foreign", typeId: "causes" }),
    ).toThrow(/different Project/);
  });

  it("rejects missing source/target Nodes and unknown types", () => {
    const graph = makeGraph();
    expect(() =>
      createGraphEdge(graph, { sourceId: "ghost", targetId: "n2", typeId: "causes" }),
    ).toThrow(/source Node not found/);
    expect(() =>
      createGraphEdge(graph, { sourceId: "n1", targetId: "ghost", typeId: "causes" }),
    ).toThrow(/target Node not found/);
    expect(() =>
      createGraphEdge(graph, { sourceId: "n1", targetId: "n2", typeId: "nope" }),
    ).toThrow(/Edge type not found/);
  });

  it("clones properties so later mutation cannot leak into the Edge", () => {
    const graph = makeGraph();
    const properties = { since: { year: 1900 } };
    const edge = createGraphEdge(graph, {
      sourceId: "n1", targetId: "n2", typeId: "causes",
      properties: properties as never,
    });
    (properties.since as { year: number }).year = 2000;
    expect(edge.properties).toEqual({ since: { year: 1900 } });
    expect(edge.projectId).toBe("p1");
  });

  it("rejects a duplicate explicit id", () => {
    const graph = makeGraph();
    const first = createGraphEdge(graph, { sourceId: "n1", targetId: "n2", typeId: "causes" }, { id: "e1" });
    const withFirst: EdgeGraphContext = { ...graph, edges: [first] };
    expect(() =>
      createGraphEdge(withFirst, { sourceId: "n1", targetId: "n2", typeId: "causes" }, { id: "e1" }),
    ).toThrow(/already exists/);
  });
});

describe("directedDefaultForType", () => {
  it("returns the type default and throws for unknown types", () => {
    const graph = makeGraph();
    expect(directedDefaultForType(graph, "precedes")).toBe(true);
    expect(directedDefaultForType(graph, "allied-with")).toBe(false);
    expect(() => directedDefaultForType(graph, "ghost")).toThrow(/not found/);
  });
});

describe("applyEdgeEdit / reverseEdge / equality", () => {
  it("edit preserves id and projectId and revalidates references", () => {
    const graph = makeGraph();
    const edge = createGraphEdge(graph, { sourceId: "n1", targetId: "n2", typeId: "causes" }, { id: "e1" });
    const edited = applyEdgeEdit(edge, {
      sourceId: "n2", targetId: "n1", typeId: "opposes", directed: true,
      properties: { note: "rivalry" },
    }, graph);
    expect(edited.id).toBe("e1");
    expect(edited.projectId).toBe("p1");
    expect(edited).toMatchObject({ sourceId: "n2", targetId: "n1", typeId: "opposes", directed: true });

    expect(() =>
      applyEdgeEdit(edge, {
        sourceId: "foreign", targetId: "n2", typeId: "causes", directed: true, properties: {},
      }, graph),
    ).toThrow(/different Project/);
    expect(() =>
      applyEdgeEdit(edge, {
        sourceId: "n1", targetId: "n2", typeId: "ghost", directed: true, properties: {},
      }, graph),
    ).toThrow(/Edge type not found/);
  });

  it("editableFieldsOfEdge round-trips and equality detects no-ops", () => {
    const graph = makeGraph();
    const edge = createGraphEdge(graph, {
      sourceId: "n1", targetId: "n2", typeId: "located-in", properties: { depth: 2 },
    });
    const fields = editableFieldsOfEdge(edge);
    expect(edgeFieldsEqual(fields, editableFieldsOfEdge(edge))).toBe(true);
    expect(edgeFieldsEqual(fields, { ...fields, directed: false })).toBe(false);
    expect(edgeFieldsEqual(fields, { ...fields, properties: { depth: 3 } })).toBe(false);
  });

  it("reverseEdge swaps source and target only", () => {
    const graph = makeGraph();
    const edge = createGraphEdge(graph, { sourceId: "n1", targetId: "n2", typeId: "causes" });
    const reversed = reverseEdge(edge);
    expect(reversed).toMatchObject({ sourceId: "n2", targetId: "n1", typeId: "causes", directed: true });
    expect(edge.sourceId).toBe("n1");
  });

  it("reverseEdge clones properties so mutating the reversal cannot leak back", () => {
    const graph = makeGraph();
    const edge = createGraphEdge(graph, {
      sourceId: "n1", targetId: "n2", typeId: "causes",
      properties: { since: { year: 1900 }, tags: ["a"] },
    });
    const reversed = reverseEdge(edge);
    (reversed.properties.since as { year: number }).year = 2000;
    (reversed.properties.tags as string[]).push("b");
    expect(edge.properties).toEqual({ since: { year: 1900 }, tags: ["a"] });
  });

  it("edgeFieldsEqual is insensitive to property key order, including nested objects", () => {
    const graph = makeGraph();
    const edge = createGraphEdge(graph, {
      sourceId: "n1", targetId: "n2", typeId: "causes",
      properties: { a: 1, nested: { x: 1, y: 2 }, list: [{ p: 1, q: 2 }] },
    });
    const fields = editableFieldsOfEdge(edge);
    expect(edgeFieldsEqual(fields, {
      ...fields,
      properties: { list: [{ q: 2, p: 1 }], nested: { y: 2, x: 1 }, a: 1 },
    })).toBe(true);
    expect(edgeFieldsEqual(fields, {
      ...fields, properties: { ...fields.properties, nested: { x: 1, y: 3 } },
    })).toBe(false);
    expect(edgeFieldsEqual(fields, {
      ...fields, properties: { a: 1, nested: { x: 1, y: 2 }, list: [{ p: 1, q: 2 }, { p: 3, q: 4 }] },
    })).toBe(false);
    // Fully reversed key order exercises every sort comparison direction.
    expect(edgeFieldsEqual(
      { ...fields, properties: { zebra: 1, mango: 2, alpha: { deep: true, also: [3, 2, 1] } } },
      { ...fields, properties: { alpha: { also: [3, 2, 1], deep: true }, mango: 2, zebra: 1 } },
    )).toBe(true);
  });

  it("edgeFieldsEqual treats a top-level undefined as null via canonicalJson", () => {
    // JSON.stringify(undefined) returns undefined, so canonicalJson falls back to "null".
    const fields = { sourceId: "n1", targetId: "n2", typeId: "causes", directed: true, properties: {} };
    expect(edgeFieldsEqual(
      { ...fields, properties: { x: undefined as unknown as string } },
      { ...fields, properties: { x: undefined as unknown as string } },
    )).toBe(true);
    // Mixed key order forces comparator to return both -1 and 1 (no single-run shortcut).
    expect(edgeFieldsEqual(
      { ...fields, properties: { b: 1, a: 2, c: 3 } },
      { ...fields, properties: { c: 3, a: 2, b: 1 } },
    )).toBe(true);
  });
});

describe("custom Edge types", () => {
  it("createEdgeType slugifies, trims, marks non-builtin, and rejects collisions/empty names", () => {
    const graph = makeGraph();
    expect(createEdgeType(graph, { name: "  Sworn Enemy Of ", directedByDefault: false })).toEqual({
      id: "sworn-enemy-of", name: "Sworn Enemy Of", directedByDefault: false, builtin: false,
    });
    // Exact (case-insensitive) name collisions are rejected...
    expect(() =>
      createEdgeType(graph, { name: "CAUSES", directedByDefault: true }),
    ).toThrow(/already exists/);
    expect(() =>
      createEdgeType(graph, { name: "   ", directedByDefault: true }),
    ).toThrow(/must not be empty/);
  });

  it("createEdgeType accepts non-ASCII names via a Unicode-aware slug", () => {
    const graph = makeGraph();
    // Chinese and Cyrillic names slugify to themselves, not to "".
    expect(createEdgeType(graph, { name: "敌对", directedByDefault: false })).toEqual({
      id: "敌对", name: "敌对", directedByDefault: false, builtin: false,
    });
    expect(createEdgeType(graph, { name: "Вражда", directedByDefault: true }).id).toBe("вражда");
    // Accented letters are kept, so Café and Caf no longer collide.
    const cafe = createEdgeType(graph, { name: "Café", directedByDefault: true });
    const caf = createEdgeType(graph, { name: "Caf", directedByDefault: true });
    expect(cafe.id).toBe("café");
    expect(caf.id).toBe("caf");
    expect(cafe.id).not.toBe(caf.id);
  });

  it("createEdgeType falls back to a UUID when the slug is empty or duplicated", () => {
    const graph = makeGraph();
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
    // Punctuation-only name: empty slug.
    const punctuation = createEdgeType(graph, { name: "!!!", directedByDefault: true });
    expect(punctuation.name).toBe("!!!");
    expect(punctuation.id).toMatch(uuid);
    // Slug duplicates a seeded id but the name itself does not collide.
    const withBang = createEdgeType(graph, { name: "Causes!!", directedByDefault: true });
    expect(withBang.id).toMatch(uuid);
    expect(withBang.id).not.toBe("causes");
    // Slug duplicates an existing custom type's slug.
    const first = createEdgeType(graph, { name: "Sworn Enemy", directedByDefault: true });
    expect(first.id).toBe("sworn-enemy");
    const withFirst: EdgeGraphContext = { ...graph, edgeTypes: [...graph.edgeTypes, first] };
    const second = createEdgeType(withFirst, { name: "Sworn-Enemy", directedByDefault: true });
    expect(second.id).toMatch(uuid);
    expect(second.id).not.toBe(first.id);
  });

  it("createEdgeType rejects a case-insensitive name matching another custom type", () => {
    const graph = makeGraph();
    const type = createEdgeType(graph, { name: "Debt", directedByDefault: true });
    const withType: EdgeGraphContext = { ...graph, edgeTypes: [...graph.edgeTypes, type] };
    expect(() =>
      createEdgeType(withType, { name: " debt ", directedByDefault: false }),
    ).toThrow(/already exists/);
  });

  it("createEdgeType still rejects an explicit empty or duplicate id", () => {
    const graph = makeGraph();
    expect(() =>
      createEdgeType(graph, { name: "Debt", directedByDefault: true }, { id: "" }),
    ).toThrow(/non-empty id/);
    expect(() =>
      createEdgeType(graph, { name: "Debt", directedByDefault: true }, { id: "causes" }),
    ).toThrow(/already exists/);
  });

  it("name collisions are detected across Unicode normalization forms (NFD existing vs NFC incoming)", () => {
    // Existing type name stored decomposed (NFD: "Cafe" + combining acute).
    const nfdName = "Cafe\u0301";
    const existing = { id: "x1", name: nfdName, directedByDefault: true, builtin: false };
    const graph = makeGraph({ edgeTypes: [...SEEDED_EDGE_TYPES, existing] });
    // Incoming composed (NFC) spelling of the same name must collide.
    expect(() =>
      createEdgeType(graph, { name: "Café", directedByDefault: false }),
    ).toThrow(/already exists/);
    const other = createEdgeType(makeGraph(), { name: "Bond", directedByDefault: true });
    const graph2 = makeGraph({ edgeTypes: [...SEEDED_EDGE_TYPES, existing, other] });
    expect(() =>
      applyEdgeTypeEdit(graph2, "bond", { name: "Café", directedByDefault: true }),
    ).toThrow(/already exists/);
  });

  it("applyEdgeTypeEdit renames custom types, keeps the id, and refuses builtin types", () => {
    const type = createEdgeType(makeGraph(), { name: "Debt", directedByDefault: true });
    const graph = makeGraph({ edgeTypes: [...SEEDED_EDGE_TYPES, type] });
    const edited = applyEdgeTypeEdit(graph, "debt", { name: "Owed Debt", directedByDefault: false });
    expect(edited).toEqual({ id: "debt", name: "Owed Debt", directedByDefault: false, builtin: false });
    expect(() =>
      applyEdgeTypeEdit(graph, "causes", { name: "Nope", directedByDefault: false }),
    ).toThrow(/Built-in/);
    expect(() =>
      applyEdgeTypeEdit(graph, "ghost", { name: "Nope", directedByDefault: false }),
    ).toThrow(/not found/);
  });

  it("applyEdgeTypeEdit rejects renaming onto another type's name (case-insensitive, trimmed)", () => {
    const debt = createEdgeType(makeGraph(), { name: "Debt", directedByDefault: true });
    const bond = createEdgeType(makeGraph(), { name: "Bond", directedByDefault: true });
    const graph = makeGraph({ edgeTypes: [...SEEDED_EDGE_TYPES, debt, bond] });
    // Onto a built-in type's name.
    expect(() =>
      applyEdgeTypeEdit(graph, "debt", { name: "causes", directedByDefault: true }),
    ).toThrow(/already exists/);
    expect(() =>
      applyEdgeTypeEdit(graph, "debt", { name: "  CAUSES ", directedByDefault: true }),
    ).toThrow(/already exists/);
    expect(() =>
      applyEdgeTypeEdit(graph, "debt", { name: "Located In", directedByDefault: true }),
    ).toThrow(/already exists/);
    // Onto another custom type's name.
    expect(() =>
      applyEdgeTypeEdit(graph, "debt", { name: "bond", directedByDefault: true }),
    ).toThrow(/already exists/);
    // Keeping its own name, even recased, is allowed (self is excluded).
    expect(applyEdgeTypeEdit(graph, "debt", { name: "DEBT", directedByDefault: false })).toEqual({
      id: "debt", name: "DEBT", directedByDefault: false, builtin: false,
    });
  });

  it("changing directedByDefault does not retro-change existing Edges", () => {
    const graph = makeGraph();
    const type = createEdgeType(graph, { name: "Debt", directedByDefault: true });
    const withType = makeGraph({ edgeTypes: [...SEEDED_EDGE_TYPES, type] });
    const edge = createGraphEdge(withType, { sourceId: "n1", targetId: "n2", typeId: "debt" });
    const editedType = applyEdgeTypeEdit(withType, "debt", { name: "Debt", directedByDefault: false });
    expect(editedType.directedByDefault).toBe(false);
    expect(edge.directed).toBe(true);
  });

  it("deleteEdgeType blocks builtin and in-use types, allows unused custom types", () => {
    const graph = makeGraph();
    const unused = createEdgeType(graph, { name: "Unused", directedByDefault: true });
    const used = createEdgeType(graph, { name: "Used", directedByDefault: true });
    const withTypes = makeGraph({
      edgeTypes: [...SEEDED_EDGE_TYPES, unused, used],
      edges: [createGraphEdge(
        { ...graph, edgeTypes: [...SEEDED_EDGE_TYPES, used] },
        { sourceId: "n1", targetId: "n2", typeId: "used" },
      )],
    });
    expect(() => deleteEdgeType(withTypes, "causes")).toThrow(/Built-in/);
    expect(() => deleteEdgeType(withTypes, "used")).toThrow(/still in use/);
    expect(() => deleteEdgeType(withTypes, "ghost")).toThrow(/not found/);
    const remaining = deleteEdgeType(withTypes, "unused");
    expect(remaining.map((t) => t.id)).not.toContain("unused");
    expect(remaining.map((t) => t.id)).toContain("used");
  });
});

describe("Edge history", () => {
  it("undo/redo across create, edit and type operations restores both collections", () => {
    const graph = makeGraph();
    const s0 = edgeSliceOf(graph);
    const type = createEdgeType(graph, { name: "Debt", directedByDefault: true });
    const s1 = { edges: [], edgeTypes: [...graph.edgeTypes, type] };
    const edge = createGraphEdge(makeGraph({ edgeTypes: s1.edgeTypes }), {
      sourceId: "n1", targetId: "n2", typeId: "debt",
    });
    const s2 = { edges: [edge], edgeTypes: s1.edgeTypes };
    const edited = applyEdgeEdit(edge, { ...editableFieldsOfEdge(edge), properties: { amt: 5 } },
      makeGraph({ edgeTypes: s1.edgeTypes }));
    const s3 = { edges: [edited], edgeTypes: s1.edgeTypes };

    let history = createEdgeHistory();
    expect(canUndoEdgeHistory(history)).toBe(false);
    history = pushEdgeHistory(history, "Create edge type", s0, s1);
    history = pushEdgeHistory(history, "Create edge", s1, s2);
    history = pushEdgeHistory(history, "Edit edge", s2, s3);
    expect(canUndoEdgeHistory(history)).toBe(true);
    expect(canRedoEdgeHistory(history)).toBe(false);

    const undo1 = undoEdgeHistory(history)!;
    expect(undo1.label).toBe("Edit edge");
    expect(undo1.slice.edges[0]?.properties).toEqual({});
    const undo2 = undoEdgeHistory(undo1.history)!;
    expect(undo2.slice.edges).toEqual([]);
    expect(undo2.slice.edgeTypes.map((t) => t.id)).toContain("debt");
    const undo3 = undoEdgeHistory(undo2.history)!;
    expect(undo3.slice).toEqual(s0);
    expect(undoEdgeHistory(undo3.history)).toBeNull();

    // Redo restores type + edge together (no orphaned interim state).
    const redo1 = redoEdgeHistory(undo3.history)!;
    expect(redo1.slice.edgeTypes.map((t) => t.id)).toContain("debt");
    const redo2 = redoEdgeHistory(redo1.history)!;
    expect(redo2.slice.edges).toHaveLength(1);
    const redo3 = redoEdgeHistory(redo2.history)!;
    expect(redo3.slice.edges[0]?.properties).toEqual({ amt: 5 });
    expect(redoEdgeHistory(redo3.history)).toBeNull();
  });

  it("a new push clears the redo stack", () => {
    const graph = makeGraph();
    const s0 = edgeSliceOf(graph);
    const edge = createGraphEdge(graph, { sourceId: "n1", targetId: "n2", typeId: "causes" });
    const s1 = { edges: [edge], edgeTypes: graph.edgeTypes };
    let history = pushEdgeHistory(createEdgeHistory(), "Create edge", s0, s1);
    history = undoEdgeHistory(history)!.history;
    expect(canRedoEdgeHistory(history)).toBe(true);
    history = pushEdgeHistory(history, "Create edge again", s0, s1);
    expect(canRedoEdgeHistory(history)).toBe(false);
  });

  it("snapshots are isolated from later mutation and the cap is enforced", () => {
    const graph = makeGraph();
    const s0 = edgeSliceOf(graph);
    let history = pushEdgeHistory(createEdgeHistory(), "x", s0, s0);
    s0.edges.push(createGraphEdge(graph, { sourceId: "n1", targetId: "n2", typeId: "causes" }));
    expect(history.past[0]?.before.edges).toEqual([]);

    for (let i = 0; i < MAX_EDGE_HISTORY_ENTRIES + 5; i += 1) {
      history = pushEdgeHistory(history, `step-${i}`, s0, s0);
    }
    expect(history.past).toHaveLength(MAX_EDGE_HISTORY_ENTRIES);
    expect(history.past[0]?.label).toBe("step-5");
  });
});

describe("edge anchors and bend", () => {
  it("creates edge with normalized anchors and bend", () => {
    const graph = makeGraph();
    const edge = createGraphEdge(graph, {
      sourceId: "n1",
      targetId: "n2",
      typeId: "causes",
      sourceAnchor: { side: "right", t: 1.2 },
      targetAnchor: { side: "left", t: -1 },
      bend: 42,
    });
    expect(edge.sourceAnchor).toEqual({ side: "right", t: 1 });
    expect(edge.targetAnchor).toEqual({ side: "left", t: 0 });
    expect(edge.bend).toBe(42);
  });

  it("omits bend when 0 and omits anchors when undefined", () => {
    const graph = makeGraph();
    const edge = createGraphEdge(graph, {
      sourceId: "n1",
      targetId: "n2",
      typeId: "causes",
      bend: 0,
    });
    expect(edge).not.toHaveProperty("bend");
    expect(edge).not.toHaveProperty("sourceAnchor");
    expect(edge).not.toHaveProperty("targetAnchor");
  });

  it("rejects invalid anchors and bend", () => {
    const graph = makeGraph();
    expect(() =>
      createGraphEdge(graph, {
        sourceId: "n1",
        targetId: "n2",
        typeId: "causes",
        sourceAnchor: null as never,
      }),
    ).toThrow(/anchor/);
    expect(() =>
      createGraphEdge(graph, {
        sourceId: "n1",
        targetId: "n2",
        typeId: "causes",
        sourceAnchor: { side: "nope" as never, t: 0.5 },
      }),
    ).toThrow(/anchor/);
    expect(() =>
      createGraphEdge(graph, {
        sourceId: "n1",
        targetId: "n2",
        typeId: "causes",
        targetAnchor: { side: "top", t: Number.NaN },
      }),
    ).toThrow(/anchor/);
    expect(() =>
      createGraphEdge(graph, {
        sourceId: "n1",
        targetId: "n2",
        typeId: "causes",
        bend: "x" as never,
      }),
    ).toThrow(/bend/);
    expect(() =>
      createGraphEdge(graph, {
        sourceId: "n1",
        targetId: "n2",
        typeId: "causes",
        bend: Number.POSITIVE_INFINITY,
      }),
    ).toThrow(/bend/);
  });

  it("editable/apply/reverse preserve and transform anchors and bend", () => {
    const graph = makeGraph();
    const edge = createGraphEdge(graph, {
      sourceId: "n1",
      targetId: "n2",
      typeId: "causes",
      sourceAnchor: { side: "right", t: 0.25 },
      targetAnchor: { side: "left", t: 0.75 },
      bend: 30,
    });
    const fields = editableFieldsOfEdge(edge);
    expect(fields.sourceAnchor).toEqual({ side: "right", t: 0.25 });
    expect(fields.targetAnchor).toEqual({ side: "left", t: 0.75 });
    expect(fields.bend).toBe(30);

    const edited = applyEdgeEdit(edge, { ...fields, bend: -10, sourceAnchor: undefined }, graph);
    expect(edited.bend).toBe(-10);
    expect(edited).not.toHaveProperty("sourceAnchor");
    expect(edited.targetAnchor).toEqual({ side: "left", t: 0.75 });

    const reversed = reverseEdge(edge);
    expect(reversed.sourceId).toBe("n2");
    expect(reversed.targetId).toBe("n1");
    expect(reversed.sourceAnchor).toEqual({ side: "left", t: 0.75 });
    expect(reversed.targetAnchor).toEqual({ side: "right", t: 0.25 });
    expect(reversed.bend).toBe(-30);
  });

  it("applyEdgeEdit can add anchors/bend and clear them", () => {
    const graph = makeGraph();
    const edge = createGraphEdge(graph, {
      sourceId: "n1",
      targetId: "n2",
      typeId: "causes",
    });
    const withAnchors = applyEdgeEdit(edge, {
      ...editableFieldsOfEdge(edge),
      sourceAnchor: { side: "top", t: 0.2 },
      targetAnchor: { side: "bottom", t: 0.8 },
      bend: 15,
    }, graph);
    expect(withAnchors.sourceAnchor).toEqual({ side: "top", t: 0.2 });
    expect(withAnchors.targetAnchor).toEqual({ side: "bottom", t: 0.8 });
    expect(withAnchors.bend).toBe(15);

    const cleared = applyEdgeEdit(withAnchors, {
      ...editableFieldsOfEdge(withAnchors),
      sourceAnchor: undefined,
      targetAnchor: undefined,
      bend: 0,
    }, graph);
    expect(cleared).not.toHaveProperty("sourceAnchor");
    expect(cleared).not.toHaveProperty("targetAnchor");
    expect(cleared).not.toHaveProperty("bend");
  });

  it("reverseEdge preserves a zero bend and absent anchors", () => {
    const graph = makeGraph();
    const edge = createGraphEdge(graph, {
      sourceId: "n1",
      targetId: "n2",
      typeId: "causes",
    });
    const reversed = reverseEdge({ ...edge, bend: 0 });
    expect(reversed.sourceAnchor).toBeUndefined();
    expect(reversed.targetAnchor).toBeUndefined();
    expect(reversed.bend).toBe(0);
  });
});
