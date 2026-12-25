import { describe, expect, it } from "vitest";
import { SEEDED_EDGE_TYPES } from "./contracts";
import type { Project, ProjectGraph } from "./contracts";

describe("ctr:graph@v1 seeded edge types", () => {
  it("defines the six seeded edge types with stable ids", () => {
    expect(SEEDED_EDGE_TYPES.map((t) => t.id)).toEqual([
      "causes",
      "located-in",
      "allied-with",
      "precedes",
      "opposes",
      "mentions",
    ]);
  });

  it("marks all seeded types as builtin", () => {
    expect(SEEDED_EDGE_TYPES.every((t) => t.builtin)).toBe(true);
  });

  it("matches the contract direction defaults", () => {
    const byId = Object.fromEntries(SEEDED_EDGE_TYPES.map((t) => [t.id, t]));
    expect(byId["causes"].directedByDefault).toBe(true);
    expect(byId["located-in"].directedByDefault).toBe(true);
    expect(byId["allied-with"].directedByDefault).toBe(false);
    expect(byId["precedes"].directedByDefault).toBe(true);
    expect(byId["opposes"].directedByDefault).toBe(false);
    expect(byId["mentions"].directedByDefault).toBe(true);
  });
});

describe("ctr:graph@v1 shape smoke", () => {
  it("constructs a minimal valid project graph shape", () => {
    const now = "2026-01-01T00:00:00.000Z";
    const project: Project = {
      id: "p1",
      name: "Test",
      createdAt: now,
      updatedAt: now,
    };
    const graph: ProjectGraph = {
      project,
      nodes: [],
      edges: [],
      edgeTypes: [...SEEDED_EDGE_TYPES],
      frames: [],
    };

    expect(graph.project.id).toBe("p1");
    expect(graph.nodes).toEqual([]);
    expect(graph.edges).toEqual([]);
    expect(graph.frames).toEqual([]);
    expect(graph.edgeTypes).toHaveLength(6);
  });
});
