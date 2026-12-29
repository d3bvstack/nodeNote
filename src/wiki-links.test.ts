import { describe, expect, it } from "vitest";
import type { GraphEdge, GraphNode, ProjectGraph } from "./contracts";
import { SEEDED_EDGE_TYPES } from "./contracts";
import { createGraphEdge } from "./edges";
import {
  extractWikiLinkTitles,
  MENTIONS_EDGE_TYPE_ID,
  planWikiLinkSync,
} from "./wiki-links";

function makeNode(overrides: Partial<GraphNode> = {}): GraphNode {
  return {
    id: "n1",
    projectId: "p1",
    title: "Aria",
    presetType: "character",
    properties: {},
    tags: [],
    status: "canon",
    bodyMarkdown: "",
    x: 0,
    y: 0,
    ...overrides,
  };
}

function makeGraph(overrides: Partial<ProjectGraph> = {}): ProjectGraph {
  return {
    project: {
      id: "p1",
      name: "Test World",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    },
    nodes: [
      makeNode({ id: "n1", title: "Aria" }),
      makeNode({ id: "n2", title: "Maren", presetType: null, status: "draft" }),
    ],
    edges: [],
    edgeTypes: [...SEEDED_EDGE_TYPES],
    frames: [],
    ...overrides,
  };
}

describe("extractWikiLinkTitles", () => {
  it("extracts ordered, deduplicated, trimmed titles", () => {
    expect(
      extractWikiLinkTitles(
        "[[Aria]] met [[ Maren ]] near [[Porto]]. Then [[Aria]] left.",
      ),
    ).toEqual(["Aria", "Maren", "Porto"]);
  });

  it("ignores empty, whitespace-only, nested-bracket, and multiline links", () => {
    expect(
      extractWikiLinkTitles(
        "[[]] [[   ]] [[[Nested]]] [[Foo [bar]]] [[Two\nLines]] [[Aria]]] [[Aria]]",
      ),
    ).toEqual(["Aria"]);
    expect(extractWikiLinkTitles("No links here.")).toEqual([]);
  });

  it("is case-sensitive and preserves distinct titles", () => {
    expect(extractWikiLinkTitles("[[aria]] and [[Aria]]")).toEqual([
      "aria",
      "Aria",
    ]);
  });
});

describe("planWikiLinkSync - existing Node mentions rule", () => {
  it("creates one directed mentions Edge per resolved title, in body order", () => {
    const graph = makeGraph({
      nodes: [...makeGraph().nodes, makeNode({ id: "n3", title: "Porto", presetType: null })],
    });
    const plan = planWikiLinkSync(graph, "n1", "[[Maren]] and [[Porto]] and [[Aria]]");

    expect(plan.titles).toEqual(["Maren", "Porto", "Aria"]);
    expect(plan.resolvedTitles).toEqual(["Maren", "Porto", "Aria"]);
    expect(plan.unresolvedTitles).toEqual([]);
    expect(plan.newNodes).toEqual([]);
    expect(plan.newEdges.map((edge) => [edge.sourceId, edge.targetId, edge.typeId])).toEqual([
      ["n1", "n2", MENTIONS_EDGE_TYPE_ID],
      ["n1", "n3", MENTIONS_EDGE_TYPE_ID],
    ]);
    expect(plan.newEdges[0].projectId).toBe("p1");
    expect(plan.newEdges[0].directed).toBe(true);
    expect(plan.newEdges[0].properties).toEqual({});
  });

  it("resolves exact trimmed titles only, first Node in array order on duplicate titles", () => {
    const duplicate = makeNode({ id: "n3", title: "Aria" });
    const graph = makeGraph({ nodes: [...makeGraph().nodes, duplicate] });
    const plan = planWikiLinkSync(graph, "n3", "[[ Aria ]] and [[aria]]");

    expect(plan.resolvedTitles).toEqual(["Aria"]);
    expect(plan.unresolvedTitles).toEqual(["aria"]);
    expect(plan.newEdges.map((edge) => edge.targetId)).toEqual(["n1"]);
  });

  it("does not resolve Nodes from another Project", () => {
    const foreign = makeNode({ id: "foreign", projectId: "p2", title: "Outsider" });
    const graph = makeGraph({ nodes: [...makeGraph().nodes, foreign] });
    const plan = planWikiLinkSync(graph, "n1", "[[Outsider]]");

    expect(plan.titles).toEqual(["Outsider"]);
    expect(plan.resolvedTitles).toEqual([]);
    expect(plan.unresolvedTitles).toEqual(["Outsider"]);
    expect(plan.newNodes).toEqual([]);
    expect(plan.newEdges).toEqual([]);
  });

  it("takes directed default from the EdgeTypeDef, not a hardcoded value", () => {
    const graph = makeGraph({
      edgeTypes: [
        { id: MENTIONS_EDGE_TYPE_ID, name: "mentions", directedByDefault: false, builtin: true },
      ],
    });
    const plan = planWikiLinkSync(graph, "n1", "[[Maren]]");
    expect(plan.newEdges[0].directed).toBe(false);
  });

  it("throws explicitly when the mentions EdgeTypeDef is missing", () => {
    const graph = makeGraph({ edgeTypes: [] });
    expect(() => planWikiLinkSync(graph, "n1", "[[Maren]]")).toThrow(
      "Edge type not found: mentions",
    );
  });

  it("throws explicitly when the source Node is not in the Project", () => {
    const graph = makeGraph();
    expect(() => planWikiLinkSync(graph, "missing", "[[Maren]]")).toThrow(
      "Edge source Node not found: missing",
    );
  });
});

describe("planWikiLinkSync - explicit confirmation rule", () => {
  it("never creates Nodes implicitly for unresolved titles", () => {
    const graph = makeGraph();
    const plan = planWikiLinkSync(graph, "n1", "[[Maren]] and [[New Place]] and [[  ]]");

    expect(plan.titles).toEqual(["Maren", "New Place"]);
    expect(plan.resolvedTitles).toEqual(["Maren"]);
    expect(plan.unresolvedTitles).toEqual(["New Place"]);
    expect(plan.newNodes).toEqual([]);
    expect(plan.newEdges.map((edge) => edge.targetId)).toEqual(["n2"]);
  });

  it("creates Nodes only for confirmed unresolved titles and links to them", () => {
    const graph = makeGraph();
    const plan = planWikiLinkSync(
      graph,
      "n1",
      "[[Maren]] [[New Place]] [[Unconfirmed]] [[Maren]]",
      { confirmedTitles: [" New Place ", "  ", "Maren"] },
    );

    expect(plan.titles).toEqual(["Maren", "New Place", "Unconfirmed"]);
    expect(plan.unresolvedTitles).toEqual(["New Place", "Unconfirmed"]);
    expect(plan.newNodes).toHaveLength(1);
    expect(plan.newNodes[0]).toMatchObject({
      projectId: "p1",
      title: "New Place",
      presetType: null,
      status: "draft",
      bodyMarkdown: "",
    });
    expect(graph.nodes).toHaveLength(2);
    expect(plan.newEdges.map((edge) => [edge.sourceId, edge.targetId, edge.typeId])).toEqual([
      ["n1", "n2", MENTIONS_EDGE_TYPE_ID],
      ["n1", plan.newNodes[0].id, MENTIONS_EDGE_TYPE_ID],
    ]);
    expect(plan.newEdges[1].directed).toBe(true);
  });
});

describe("planWikiLinkSync - create-or-keep and no edge deletion rule", () => {
  it("skips self-links", () => {
    const graph = makeGraph();
    const plan = planWikiLinkSync(graph, "n1", "[[Aria]] and [[Maren]]");
    expect(plan.newEdges.map((edge) => edge.targetId)).toEqual(["n2"]);
  });

  it("deduplicates mentions Edges already present, preserving author properties and direction", () => {
    const existing: GraphEdge = createGraphEdge(
      makeGraph(),
      { sourceId: "n1", targetId: "n2", typeId: MENTIONS_EDGE_TYPE_ID },
      { id: "e1" },
    );
    const authored: GraphEdge = {
      ...existing,
      directed: false,
      properties: { strength: "strong", note: "author edited" },
    };
    const graph = makeGraph({ edges: [authored] });
    const plan = planWikiLinkSync(graph, "n1", "[[Maren]] [[Maren]]");

    expect(plan.newEdges).toEqual([]);
    expect(graph.edges).toEqual([authored]);
  });

  it("is idempotent: a second sync with the resulting Edges creates nothing", () => {
    const graph = makeGraph();
    const first = planWikiLinkSync(graph, "n1", "[[Maren]]", {
      confirmedTitles: ["Maren"],
    });
    const second = planWikiLinkSync(
      { ...graph, edges: [...graph.edges, ...first.newEdges] },
      "n1",
      "[[Maren]]",
      { confirmedTitles: ["Maren"] },
    );
    expect(second.newEdges).toEqual([]);
  });

  it("does not delete or alter Edges when link text is removed", () => {
    const graph = makeGraph();
    const mentions = createGraphEdge(graph, {
      sourceId: "n1",
      targetId: "n2",
      typeId: MENTIONS_EDGE_TYPE_ID,
    });
    const other = createGraphEdge(graph, {
      sourceId: "n1",
      targetId: "n2",
      typeId: "causes",
    });
    const withEdges = { ...graph, edges: [mentions, other] };
    const plan = planWikiLinkSync(withEdges, "n1", "No links remain.");

    expect(plan.titles).toEqual([]);
    expect(plan.newEdges).toEqual([]);
    expect(plan.newNodes).toEqual([]);
    expect(withEdges.edges).toEqual([mentions, other]);
  });

  it("still creates a mentions Edge when another Edge type connects the same pair", () => {
    const graph = makeGraph();
    const causes = createGraphEdge(graph, {
      sourceId: "n1",
      targetId: "n2",
      typeId: "causes",
    });
    const plan = planWikiLinkSync(
      { ...graph, edges: [causes] },
      "n1",
      "[[Maren]]",
    );
    expect(plan.newEdges).toHaveLength(1);
    expect(plan.newEdges[0].typeId).toBe(MENTIONS_EDGE_TYPE_ID);
    expect(plan.newEdges[0].id).not.toBe(causes.id);
  });

  it("creates only one Edge when distinct titles resolve to the same Node", () => {
    const graph = makeGraph({ nodes: [...makeGraph().nodes, makeNode({ id: "n3", title: "Aria" })] });
    const plan = planWikiLinkSync(graph, "n2", "[[Aria]] [[Aria]]");
    expect(plan.newEdges).toHaveLength(1);
    expect(plan.newEdges[0].targetId).toBe("n1");
  });
});
