import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { SEEDED_EDGE_TYPES } from "./contracts";
import type {
  EdgeTypeDef,
  GraphEdge,
  GraphNode,
  GroupFrame,
  Project,
  ProjectExportFile,
  ProjectGraph,
} from "./contracts";
import {
  deleteProject,
  exportProject,
  importProject,
  listProjects,
  loadProject,
  saveProject,
} from "./store";

// Rich fixture: every ctr:graph@v2 field exercised, including nested
// JsonValue properties, multiple edges between the same pair, a custom
// edge type alongside the seeded set, and a group frame.
function makeGraph(projectId: string, name: string): ProjectGraph {
  const now = "2026-01-01T00:00:00.000Z";
  const project: Project = {
    id: projectId,
    name,
    createdAt: now,
    updatedAt: "2026-01-02T00:00:00.000Z",
  };
  const nodes: GraphNode[] = [
    {
      id: `${projectId}-node-1`,
      projectId,
      title: "Aria",
      presetType: "character",
      properties: {
        age: 34,
        alive: true,
        mentor: null,
        aliases: ["the fox", "A."],
        home: { city: "Porto", districts: ["Ribeira", 3] },
      },
      tags: ["protagonist", "north"],
      status: "canon",
      bodyMarkdown: "Mentions [[Porto]] and [[Maren]].",
      x: 120.5,
      y: -40.25,
    },
    {
      id: `${projectId}-node-2`,
      projectId,
      title: "Porto",
      presetType: "location",
      properties: {},
      tags: [],
      status: "draft",
      bodyMarkdown: "",
      x: 0,
      y: 0,
    },
    {
      id: `${projectId}-node-3`,
      projectId,
      title: "Maren",
      presetType: null,
      properties: { note: "custom preset keeps free properties" },
      tags: ["rival"],
      status: "conflict",
      bodyMarkdown: "[[Aria]]",
      x: -99,
      y: 42,
    },
  ];
  const customType: EdgeTypeDef = {
    id: "sworn-to",
    name: "sworn to",
    directedByDefault: true,
    builtin: false,
  };
  const edges: GraphEdge[] = [
    {
      id: `${projectId}-edge-1`,
      projectId,
      sourceId: nodes[0].id,
      targetId: nodes[1].id,
      typeId: "located-in",
      directed: true,
      properties: { since: 1200 },
    },
    {
      id: `${projectId}-edge-2`,
      projectId,
      sourceId: nodes[0].id,
      targetId: nodes[2].id,
      typeId: "opposes",
      directed: false,
      properties: {},
    },
    {
      // Multiple edges between the same pair (even same type) are legal.
      id: `${projectId}-edge-3`,
      projectId,
      sourceId: nodes[0].id,
      targetId: nodes[2].id,
      typeId: "opposes",
      directed: true,
      properties: { round: 2 },
    },
    {
      id: `${projectId}-edge-4`,
      projectId,
      sourceId: nodes[0].id,
      targetId: nodes[2].id,
      typeId: "sworn-to",
      directed: true,
      properties: {},
    },
  ];
  const frames: GroupFrame[] = [
    {
      id: `${projectId}-frame-1`,
      projectId,
      name: "Old town",
      x: -10,
      y: -10,
      width: 400,
      height: 300,
    },
  ];
  return {
    project,
    nodes,
    edges,
    edgeTypes: [...SEEDED_EDGE_TYPES.map((t) => ({ ...t })), customType],
    frames,
  };
}

describe("ProjectStore save/load/list/delete", () => {
  it("saves and loads a graph losslessly", async () => {
    const graph = makeGraph("p-save-load", "Save Load");
    await saveProject(graph);
    await expect(loadProject(graph.project.id)).resolves.toEqual(graph);
  });

  it("rejects saving an invalid graph shape", async () => {
    const graph = makeGraph("p-save-invalid", "Invalid Save");
    const bad = {
      ...structuredClone(graph),
      nodes: [{ ...graph.nodes[0], status: "maybe" }],
    } as unknown as ProjectGraph;
    await expect(saveProject(bad)).rejects.toThrow(/invalid/i);
    await expect(loadProject(graph.project.id)).resolves.toBeNull();
  });

  it("rejects saving a graph whose project field is not a record", async () => {
    const graph = makeGraph("p-save-bad-project", "Bad Project");
    const bad = { ...structuredClone(graph), project: "nope" } as unknown as ProjectGraph;
    await expect(saveProject(bad)).rejects.toThrow(/graph\.project is required/i);
    await expect(loadProject(graph.project.id)).resolves.toBeNull();
  });

  it("lists saved projects as Project records sorted by name", async () => {
    const zeta = makeGraph("p-list-zeta", "Zeta");
    const alpha = makeGraph("p-list-alpha", "Alpha");
    await saveProject(zeta);
    await saveProject(alpha);

    const listed = (await listProjects()).filter(
      (p) => p.id === zeta.project.id || p.id === alpha.project.id,
    );
    expect(listed).toEqual([alpha.project, zeta.project]);
    for (const project of listed) {
      expect(Object.keys(project).sort()).toEqual(
        ["createdAt", "id", "name", "updatedAt"],
      );
    }
  });

  it("overwrites an existing project on re-save", async () => {
    const graph = makeGraph("p-overwrite", "Before");
    await saveProject(graph);
    const updated: ProjectGraph = {
      ...structuredClone(graph),
      project: { ...graph.project, name: "After" },
    };
    await saveProject(updated);
    await expect(loadProject(graph.project.id)).resolves.toEqual(updated);
  });

  it("deletes a project so load, list, and export no longer see it", async () => {
    const graph = makeGraph("p-delete", "Delete Me");
    await saveProject(graph);
    await deleteProject(graph.project.id);

    await expect(loadProject(graph.project.id)).resolves.toBeNull();
    await expect(exportProject(graph.project.id)).resolves.toBeNull();
    const listed = await listProjects();
    expect(listed.some((p) => p.id === graph.project.id)).toBe(false);
  });

  it("returns null for load/export of a missing project and tolerates deleting one", async () => {
    await expect(loadProject("p-missing")).resolves.toBeNull();
    await expect(exportProject("p-missing")).resolves.toBeNull();
    await expect(deleteProject("p-missing")).resolves.toBeUndefined();
  });
});

describe("ProjectStore export/import", () => {
  it("exports a valid ProjectExportFile carrying the seeded and custom edge types", async () => {
    const graph = makeGraph("p-export", "Exportable");
    await saveProject(graph);

    const file = await exportProject(graph.project.id);
    expect(file).not.toBeNull();
    expect(file?.format).toBe("node-graph/project");
    expect(file?.formatVersion).toBe(1);
    expect(typeof file?.exportedAt).toBe("string");
    expect(file?.graph).toEqual(graph);
    expect(file?.graph.edgeTypes.map((t) => t.id)).toEqual([
      ...SEEDED_EDGE_TYPES.map((t) => t.id),
      "sworn-to",
    ]);
  });

  it("round-trips export -> import -> export losslessly, including exportedAt", async () => {
    const graph = makeGraph("p-roundtrip", "Round Trip");
    await saveProject(graph);
    const first = await exportProject(graph.project.id);
    expect(first).not.toBeNull();

    // Import as a new record: remove the original first so the imported
    // record stands on its own, exactly like a restore from backup.
    await deleteProject(graph.project.id);
    const wireCopy = JSON.parse(JSON.stringify(first)) as ProjectExportFile;
    const imported = await importProject(wireCopy);
    expect(imported).toEqual(graph);

    await expect(loadProject(graph.project.id)).resolves.toEqual(graph);
    const second = await exportProject(graph.project.id);
    expect(second).toEqual(first);
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
  });

  it("preserves the exported file when importing over the same project id", async () => {
    const graph = makeGraph("p-reimport", "Reimport");
    await saveProject(graph);
    const first = await exportProject(graph.project.id);
    expect(first).not.toBeNull();

    await importProject(JSON.parse(JSON.stringify(first)) as ProjectExportFile);
    await expect(exportProject(graph.project.id)).resolves.toEqual(first);
  });

  it("stores an imported file verbatim under its project id, preserving exportedAt", async () => {
    const graph = makeGraph("p-verbatim-import", "Verbatim Import");
    const file: ProjectExportFile = {
      format: "node-graph/project",
      formatVersion: 1,
      exportedAt: "2001-02-03T04:05:06.000Z",
      graph,
    };
    expect("id" in file).toBe(false);
    await expect(importProject(file)).resolves.toEqual(graph);
    await expect(loadProject(graph.project.id)).resolves.toEqual(graph);
    const exported = await exportProject(graph.project.id);
    expect(exported).toEqual(file);
    expect(exported?.exportedAt).toBe("2001-02-03T04:05:06.000Z");
  });

  it("rejects invalid format and formatVersion without persisting anything", async () => {
    const graph = makeGraph("p-invalid", "Invalid");
    const valid: ProjectExportFile = {
      format: "node-graph/project",
      formatVersion: 1,
      exportedAt: "2026-01-03T00:00:00.000Z",
      graph,
    };
    const variants: Array<[string, unknown]> = [
      ["wrong format", { ...valid, format: "other/format" }],
      ["wrong version", { ...valid, formatVersion: 2 }],
      ["string version", { ...valid, formatVersion: "1" }],
      ["missing format", { formatVersion: 1, graph }],
      ["null file", null],
      ["missing graph", { ...valid, graph: undefined }],
      [
        "missing project id",
        {
          ...valid,
          graph: { ...structuredClone(graph), project: { ...graph.project, id: "" } },
        },
      ],
      [
        "non-string project id",
        {
          ...valid,
          graph: { ...structuredClone(graph), project: { ...graph.project, id: 1 } },
        },
      ],
      ["non-string exportedAt", { ...valid, exportedAt: 42 }],
      ["missing exportedAt", { ...valid, exportedAt: undefined }],
      [
        "missing project name",
        {
          ...valid,
          graph: {
            ...structuredClone(graph),
            project: { ...graph.project, name: undefined },
          },
        },
      ],
      [
        "non-string project createdAt",
        {
          ...valid,
          graph: {
            ...structuredClone(graph),
            project: { ...graph.project, createdAt: 42 },
          },
        },
      ],
      [
        "non-string project updatedAt",
        {
          ...valid,
          graph: {
            ...structuredClone(graph),
            project: { ...graph.project, updatedAt: null },
          },
        },
      ],
      [
        "non-array nodes",
        { ...valid, graph: { ...structuredClone(graph), nodes: "nope" } },
      ],
      [
        "non-array edges",
        { ...valid, graph: { ...structuredClone(graph), edges: {} } },
      ],
      [
        "non-array edgeTypes",
        { ...valid, graph: { ...structuredClone(graph), edgeTypes: undefined } },
      ],
      [
        "non-array frames",
        { ...valid, graph: { ...structuredClone(graph), frames: null } },
      ],
      [
        "node missing required field",
        {
          ...valid,
          graph: {
            ...structuredClone(graph),
            nodes: [{ ...graph.nodes[0], title: 123 }],
          },
        },
      ],
      [
        "node invalid status",
        {
          ...valid,
          graph: {
            ...structuredClone(graph),
            nodes: [{ ...graph.nodes[0], status: "maybe" }],
          },
        },
      ],
      [
        "node projectId mismatch",
        {
          ...valid,
          graph: {
            ...structuredClone(graph),
            nodes: [{ ...graph.nodes[0], projectId: "other" }],
          },
        },
      ],
      [
        "duplicate node ids",
        {
          ...valid,
          graph: {
            ...structuredClone(graph),
            nodes: [graph.nodes[0], { ...graph.nodes[1], id: graph.nodes[0].id }],
          },
        },
      ],
      [
        "edge broken source reference",
        {
          ...valid,
          graph: {
            ...structuredClone(graph),
            edges: [{ ...graph.edges[0], sourceId: "missing" }],
          },
        },
      ],
      [
        "edge broken type reference",
        {
          ...valid,
          graph: {
            ...structuredClone(graph),
            edges: [{ ...graph.edges[0], typeId: "missing-type" }],
          },
        },
      ],
      [
        "edge projectId mismatch",
        {
          ...valid,
          graph: {
            ...structuredClone(graph),
            edges: [{ ...graph.edges[0], projectId: "other" }],
          },
        },
      ],
      [
        "frame invalid shape",
        {
          ...valid,
          graph: {
            ...structuredClone(graph),
            frames: [{ ...graph.frames[0], width: "wide" }],
          },
        },
      ],
      [
        "frame non-positive size",
        {
          ...valid,
          graph: {
            ...structuredClone(graph),
            frames: [{ ...graph.frames[0], width: 0 }],
          },
        },
      ],
      [
        "frame projectId mismatch",
        {
          ...valid,
          graph: {
            ...structuredClone(graph),
            frames: [{ ...graph.frames[0], projectId: "other" }],
          },
        },
      ],
      [
        "edgeType invalid record",
        {
          ...valid,
          graph: {
            ...structuredClone(graph),
            edgeTypes: [{ id: "x", name: 123, directedByDefault: true, builtin: false }],
          },
        },
      ],
      [
        "duplicate edgeType ids",
        {
          ...valid,
          graph: {
            ...structuredClone(graph),
            edgeTypes: [graph.edgeTypes[0], { ...graph.edgeTypes[1], id: graph.edgeTypes[0]!.id }],
          },
        },
      ],
      [
        "duplicate edge ids",
        {
          ...valid,
          graph: {
            ...structuredClone(graph),
            edges: [graph.edges[0], { ...graph.edges[1], id: graph.edges[0]!.id }],
          },
        },
      ],
      [
        "duplicate frame ids",
        {
          ...valid,
          graph: {
            ...structuredClone(graph),
            frames: [graph.frames[0], { ...graph.frames[0], name: "Other" }],
          },
        },
      ],
      [
        "node property non-json value",
        {
          ...valid,
          graph: {
            ...structuredClone(graph),
            nodes: [{ ...graph.nodes[0], properties: { bad: undefined } }],
          },
        },
      ],
    ];
    for (const [label, file] of variants) {
      await expect(
        importProject(file as ProjectExportFile),
        label,
      ).rejects.toThrow(/invalid/i);
      await expect(loadProject(graph.project.id), label).resolves.toBeNull();
    }
    // Nothing invalid was persisted, so listing cannot throw on a
    // project with a missing/non-string name.
    const listed = await listProjects();
    expect(listed.some((p) => p.id === graph.project.id)).toBe(false);
  });
});

describe("ProjectStore edge anchors/bend validation", () => {
  it("round-trips edges with valid anchors and bend", async () => {
    const graph = makeGraph("anchor-project", "Anchors");
    graph.edges[0] = {
      ...graph.edges[0],
      sourceAnchor: { side: "right", t: 0.25 },
      targetAnchor: { side: "left", t: 0.75 },
      bend: -18,
    };
    await saveProject(graph);
    const loaded = await loadProject("anchor-project");
    expect(loaded?.edges[0].sourceAnchor).toEqual({ side: "right", t: 0.25 });
    expect(loaded?.edges[0].targetAnchor).toEqual({ side: "left", t: 0.75 });
    expect(loaded?.edges[0].bend).toBe(-18);
  });

  it("rejects invalid edge anchors and bend on import", async () => {
    const base = makeGraph("bad-anchor", "Bad anchor");
    const badAnchor: ProjectExportFile = {
      format: "node-graph/project",
      formatVersion: 1,
      exportedAt: "2026-01-03T00:00:00.000Z",
      graph: {
        ...base,
        edges: [{ ...base.edges[0], sourceAnchor: { side: "diagonal", t: 0.5 } as never }],
      },
    };
    await expect(importProject(badAnchor)).rejects.toThrow(/invalid records/);

    const badBend: ProjectExportFile = {
      format: "node-graph/project",
      formatVersion: 1,
      exportedAt: "2026-01-03T00:00:00.000Z",
      graph: {
        ...base,
        edges: [{ ...base.edges[0], bend: "nope" as never }],
      },
    };
    await expect(importProject(badBend)).rejects.toThrow(/invalid records/);
  });

  it("accepts anchors on all sides with boundary t values and round-trips via import", async () => {
    const graph = makeGraph("p-anchor-boundary", "Anchor Boundary");
    graph.edges = [
      {
        ...graph.edges[0],
        sourceAnchor: { side: "top", t: 0 },
        targetAnchor: { side: "bottom", t: 1 },
        bend: 0,
      },
      {
        ...graph.edges[1],
        sourceAnchor: { side: "left", t: 0.5 },
        targetAnchor: { side: "right", t: 0 },
        bend: -12.5,
      },
    ];

    await saveProject(graph);
    await expect(loadProject(graph.project.id)).resolves.toEqual(graph);

    const exported = await exportProject(graph.project.id);
    expect(exported).not.toBeNull();
    await deleteProject(graph.project.id);
    const imported = await importProject(structuredClone(exported) as ProjectExportFile);
    expect(imported.edges[0]).toMatchObject({
      sourceAnchor: { side: "top", t: 0 },
      targetAnchor: { side: "bottom", t: 1 },
      bend: 0,
    });
    expect(imported.edges[1]).toMatchObject({
      sourceAnchor: { side: "left", t: 0.5 },
      targetAnchor: { side: "right", t: 0 },
      bend: -12.5,
    });
  });

  it("rejects invalid anchor and bend shapes on import", async () => {
    const base = makeGraph("p-bad-anchor-shapes", "Bad Anchor Shapes");
    const file = (edges: ProjectGraph["edges"]): ProjectExportFile => ({
      format: "node-graph/project",
      formatVersion: 1,
      exportedAt: "2026-01-03T00:00:00.000Z",
      graph: { ...structuredClone(base), edges },
    });

    const badAnchors: Array<[string, unknown]> = [
      ["missing side", { t: 0.5 }],
      ["missing t", { side: "top" }],
      ["bad side", { side: "diagonal", t: 0.5 }],
      ["non-number t", { side: "top", t: "0.5" }],
      ["NaN t", { side: "top", t: Number.NaN }],
      ["Infinity t", { side: "top", t: Number.POSITIVE_INFINITY }],
      ["t below 0", { side: "top", t: -0.1 }],
      ["t above 1", { side: "bottom", t: 1.1 }],
      ["not an object", 42],
      ["null", null],
      ["array", ["left", 0.5]],
    ];

    for (const [label, anchor] of badAnchors) {
      await expect(
        importProject(file([{ ...base.edges[0], sourceAnchor: anchor as never }])),
        `sourceAnchor ${label}`,
      ).rejects.toThrow(/invalid records/);
      await expect(
        importProject(file([{ ...base.edges[0], targetAnchor: anchor as never }])),
        `targetAnchor ${label}`,
      ).rejects.toThrow(/invalid records/);
    }

    const badBends: Array<[string, unknown]> = [
      ["string", "nope"],
      ["NaN", Number.NaN],
      ["Infinity", Number.POSITIVE_INFINITY],
      ["-Infinity", Number.NEGATIVE_INFINITY],
      ["object", { value: 1 }],
      ["boolean", true],
    ];
    for (const [label, bend] of badBends) {
      await expect(
        importProject(file([{ ...base.edges[0], bend: bend as never }])),
        `bend ${label}`,
      ).rejects.toThrow(/invalid records/);
    }
  });
});
