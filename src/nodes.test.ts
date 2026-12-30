import { describe, expect, it } from "vitest";
import type { GraphNode } from "./contracts";
import {
  applyNodeEdit,
  applyNodeMove,
  canRedoNodeHistory,
  canUndoNodeHistory,
  createGraphNode,
  createNodeHistory,
  editableFieldsOf,
  formatPropertyValue,
  MAX_NODE_HISTORY_ENTRIES,
  nodeFieldsEqual,
  normalizePresetType,
  normalizeTags,
  parsePropertyValue,
  parseTagsInput,
  pushNodeHistory,
  redoNodeHistory,
  retypeNode,
  seedPresetProperties,
  setNodeStatus,
  undoNodeHistory,
} from "./nodes";

function makeNode(overrides: Partial<GraphNode> = {}): GraphNode {
  return {
    id: "n1",
    projectId: "p1",
    title: "Aria",
    presetType: "character",
    properties: { age: 29, alive: true, notes: { rank: "lead" } },
    tags: ["protagonist", "north"],
    status: "canon",
    bodyMarkdown: "## Aria\n\nShe sails north.",
    x: 12,
    y: 34,
    ...overrides,
  };
}

describe("createGraphNode", () => {
  it("defaults to an Untitled draft Node with no preset, properties, tags, or body", () => {
    const node = createGraphNode("p1", {}, { id: "n-new" });
    expect(node).toEqual({
      id: "n-new",
      projectId: "p1",
      title: "Untitled Node",
      presetType: null,
      properties: {},
      tags: [],
      status: "draft",
      bodyMarkdown: "",
      x: 0,
      y: 0,
    });
  });

  it("normalizes title, preset, and tags and clones properties", () => {
    const properties = { motto: "hold fast" };
    const node = createGraphNode("p1", {
      title: "  Porto  ",
      presetType: "  location ",
      properties,
      tags: [" port ", "port", "", "south"],
      bodyMarkdown: "A harbour city.",
    });
    expect(node.title).toBe("Porto");
    expect(node.presetType).toBe("location");
    expect(node.tags).toEqual(["port", "south"]);
    expect(node.bodyMarkdown).toBe("A harbour city.");
    properties.motto = "changed after creation";
    expect(node.properties).toEqual({ motto: "hold fast", region: "", features: "" });
  });

  it("treats a blank preset as no preset and places the Node when given a position", () => {
    const node = createGraphNode("p1", { presetType: "   " }, { x: 48, y: 96 });
    expect(node.presetType).toBeNull();
    expect([node.x, node.y]).toEqual([48, 96]);
  });
});

describe("applyNodeEdit / retypeNode / setNodeStatus", () => {
  it("replaces editable fields while preserving id, Project, position, and Edges-relevant identity", () => {
    const node = makeNode();
    const edited = applyNodeEdit(node, {
      title: "Aria the Bold",
      presetType: "event",
      properties: { age: 30 },
      tags: ["sailor"],
      status: "draft",
      bodyMarkdown: "Updated.",
    });
    expect(edited.id).toBe(node.id);
    expect(edited.projectId).toBe(node.projectId);
    expect([edited.x, edited.y]).toEqual([12, 34]);
    expect(edited.title).toBe("Aria the Bold");
    expect(edited.presetType).toBe("event");
    expect(edited.properties).toEqual({ age: 30 });
    expect(edited.tags).toEqual(["sailor"]);
    expect(edited.status).toBe("draft");
    expect(edited.bodyMarkdown).toBe("Updated.");
    expect(node.status).toBe("canon");
  });

  it("re-typing preserves properties, tags, body, Status, and position", () => {
    const node = makeNode();
    const retyped = retypeNode(node, "scene");
    expect(retyped.presetType).toBe("scene");
    expect(retyped.tags).toEqual(node.tags);
    expect(retyped.bodyMarkdown).toBe(node.bodyMarkdown);
    expect(retyped.status).toBe(node.status);
    expect([retyped.x, retyped.y]).toEqual([node.x, node.y]);

    const untyped = retypeNode(retyped, null);
    expect(untyped.presetType).toBeNull();
    expect(untyped.status).toBe("canon");
  });

  it("changes Status only through the explicit author action and never auto-sets conflict", () => {
    const created = createGraphNode("p1", { title: "Fresh" });
    expect(created.status).toBe("draft");

    const retyped = retypeNode(created, "lore");
    expect(retyped.status).toBe("draft");

    const editedKeep = applyNodeEdit(created, {
      ...editableFieldsOf(created),
      title: "Fresh, renamed",
    });
    expect(editedKeep.status).toBe("draft");

    const authorSet = setNodeStatus(created, "conflict");
    expect(authorSet.status).toBe("conflict");
    expect(authorSet.title).toBe("Fresh");

    const backToDraft = setNodeStatus(authorSet, "draft");
    expect(backToDraft.status).toBe("draft");
  });

  it("compares fields after normalization", () => {
    const node = makeNode({ presetType: null, tags: ["a"] });
    const fields = editableFieldsOf(node);
    expect(nodeFieldsEqual(fields, { ...fields, presetType: "  " })).toBe(true);
    expect(nodeFieldsEqual(fields, { ...fields, tags: ["a", " a ", ""] })).toBe(true);
    expect(nodeFieldsEqual(fields, { ...fields, title: "Different" })).toBe(false);
    expect(nodeFieldsEqual(fields, { ...fields, status: "draft" })).toBe(false);
  });

  it("moves position only, preserving every other field without mutating the input", () => {
    const node = makeNode();
    const moved = applyNodeMove(node, -120.5, 4000);
    expect([moved.x, moved.y]).toEqual([-120.5, 4000]);
    expect({ ...moved, x: node.x, y: node.y }).toEqual(node);

    moved.properties.notes = { rank: "mutated" };
    moved.tags.push("mutated");
    expect(node.properties.notes).toEqual({ rank: "lead" });
    expect(node.tags).toEqual(["protagonist", "north"]);
    expect([node.x, node.y]).toEqual([12, 34]);
  });
});

describe("seedPresetProperties", () => {
  it("adds missing starter keys with empty values without touching existing ones", () => {
    const input = { role: "captain", extra: 1 };
    const seeded = seedPresetProperties("character", input);
    expect(seeded).toEqual({ role: "captain", extra: 1, traits: "" });
  });

  it("seeds nothing for custom or missing presets", () => {
    expect(seedPresetProperties("custom-kind", { a: 1 })).toEqual({ a: 1 });
    expect(seedPresetProperties(null, { a: 1 })).toEqual({ a: 1 });
  });

  it("re-typing a custom-preset Node to a seeded preset preserves data and seeds missing keys", () => {
    const node = makeNode({ presetType: "custom-kind", properties: { mood: "calm" } });
    const retyped = retypeNode(node, "scene");
    expect(retyped.properties).toEqual({ mood: "calm", setting: "" });
    expect(retyped.presetType).toBe("scene");
  });
});

describe("property value formatting and parsing", () => {
  it("formats strings raw and other JSON values as JSON text", () => {
    expect(formatPropertyValue("plain")).toBe("plain");
    expect(formatPropertyValue(42)).toBe("42");
    expect(formatPropertyValue(true)).toBe("true");
    expect(formatPropertyValue(null)).toBe("null");
    expect(formatPropertyValue([1, "two"])).toBe('[1,"two"]');
    expect(formatPropertyValue({ a: 1 })).toBe('{"a":1}');
  });

  it("parses JSON literals back to typed values and leaves other text as strings", () => {
    expect(parsePropertyValue("42")).toBe(42);
    expect(parsePropertyValue("true")).toBe(true);
    expect(parsePropertyValue("null")).toBeNull();
    expect(parsePropertyValue('"quoted"')).toBe("quoted");
    expect(parsePropertyValue("[1,2]")).toEqual([1, 2]);
    expect(parsePropertyValue('{"a":1}')).toEqual({ a: 1 });
    expect(parsePropertyValue("plain words")).toBe("plain words");
    expect(parsePropertyValue("")).toBe("");
    expect(parsePropertyValue("12-hoops")).toBe("12-hoops");
  });

  it("round-trips formatted values", () => {
    const values = ["text", 3.5, false, null, ["x"], { nested: [true] }];
    for (const value of values) {
      expect(parsePropertyValue(formatPropertyValue(value))).toEqual(value);
    }
  });

  it("quotes string values that would otherwise re-parse as non-strings", () => {
    const stringValues = ["42", "true", "[1,2]", '"quoted"', "null", ""];
    for (const value of stringValues) {
      expect(parsePropertyValue(formatPropertyValue(value))).toBe(value);
    }
    expect(formatPropertyValue("42")).toBe('"42"');
    expect(formatPropertyValue("true")).toBe('"true"');
    expect(formatPropertyValue("plain")).toBe("plain");
    expect(formatPropertyValue("")).toBe("");
  });
});

describe("tag and preset normalization", () => {
  it("parses comma-separated tags with trimming, empty-drop, and dedupe", () => {
    expect(parseTagsInput(" alpha, beta ,, alpha , gamma ")).toEqual([
      "alpha",
      "beta",
      "gamma",
    ]);
    expect(parseTagsInput("")).toEqual([]);
    expect(normalizeTags([" x ", "", "x", "y"])).toEqual(["x", "y"]);
  });

  it("normalizes blank and padded presets", () => {
    expect(normalizePresetType(null)).toBeNull();
    expect(normalizePresetType("  ")).toBeNull();
    expect(normalizePresetType("  custom-kind ")).toBe("custom-kind");
  });
});

describe("Node history", () => {
  it("undoes and redoes create/edit snapshots", () => {
    const node = makeNode();
    const edited = applyNodeEdit(node, { ...editableFieldsOf(node), title: "Renamed" });
    let history = createNodeHistory();
    expect(canUndoNodeHistory(history)).toBe(false);
    expect(undoNodeHistory(history)).toBeNull();
    expect(redoNodeHistory(history)).toBeNull();

    history = pushNodeHistory(history, "Create node", [], [node]);
    history = pushNodeHistory(history, "Edit node", [node], [edited]);
    expect(canUndoNodeHistory(history)).toBe(true);

    const undoneEdit = undoNodeHistory(history);
    expect(undoneEdit?.label).toBe("Edit node");
    expect(undoneEdit?.nodes).toEqual([node]);
    history = undoneEdit!.history;
    expect(canRedoNodeHistory(history)).toBe(true);

    const undoneCreate = undoNodeHistory(history);
    expect(undoneCreate?.nodes).toEqual([]);
    history = undoneCreate!.history;
    expect(canUndoNodeHistory(history)).toBe(false);

    const redoneCreate = redoNodeHistory(history);
    expect(redoneCreate?.nodes).toEqual([node]);
    history = redoneCreate!.history;
    const redoneEdit = redoNodeHistory(history);
    expect(redoneEdit?.nodes).toEqual([edited]);
    expect(redoNodeHistory(redoneEdit!.history)).toBeNull();
  });

  it("clears the redo stack when a new command is pushed after undo", () => {
    const node = makeNode();
    let history = pushNodeHistory(createNodeHistory(), "Create node", [], [node]);
    history = undoNodeHistory(history)!.history;
    expect(canRedoNodeHistory(history)).toBe(true);
    history = pushNodeHistory(history, "Create other", [], [makeNode({ id: "n2" })]);
    expect(canRedoNodeHistory(history)).toBe(false);
  });

  it("isolates snapshots from later mutation of returned nodes", () => {
    const node = makeNode();
    const history = pushNodeHistory(createNodeHistory(), "Create node", [], [node]);
    node.title = "Mutated after push";
    const undone = undoNodeHistory(history);
    expect(undone?.nodes).toEqual([]);
    const redone = redoNodeHistory(undone!.history);
    expect(redone?.nodes[0].title).toBe("Aria");
    redone!.nodes[0].title = "Mutated after redo";
    const undoneAgain = undoNodeHistory(redone!.history);
    expect(undoneAgain?.nodes).toEqual([]);
    expect(redoNodeHistory(undoneAgain!.history)?.nodes[0].title).toBe("Aria");
  });

  it("caps history at the maximum number of entries", () => {
    let history = createNodeHistory();
    for (let i = 0; i < MAX_NODE_HISTORY_ENTRIES + 5; i += 1) {
      history = pushNodeHistory(history, `Edit ${i}`, [], [makeNode({ title: `T${i}` })]);
    }
    expect(history.past).toHaveLength(MAX_NODE_HISTORY_ENTRIES);
    expect(history.past[0].label).toBe("Edit 5");
  });
});
