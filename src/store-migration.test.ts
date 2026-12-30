import "fake-indexeddb/auto";
import { openDB } from "idb";
import { describe, expect, it } from "vitest";
import { SEEDED_EDGE_TYPES } from "./contracts";
import type { ProjectExportFile, ProjectGraph } from "./contracts";
import { exportProject, listProjects, loadProject } from "./store";

// DB/store names must match src/store.ts. This file is isolated by
// Vitest, so it can seed a v1 database before the store opens it as v2.
const DB_NAME = "node-graph-v1";
const STORE_NAME = "projects";

function makeGraph(projectId: string): ProjectGraph {
  const now = "2026-01-01T00:00:00.000Z";
  return {
    project: { id: projectId, name: `Legacy ${projectId}`, createdAt: now, updatedAt: now },
    nodes: [
      {
        id: `${projectId}-node`,
        projectId,
        title: "Legacy node",
        presetType: "note",
        properties: { legacy: true },
        tags: ["v1"],
        status: "draft",
        bodyMarkdown: "",
        x: 1,
        y: 2,
      },
    ],
    edges: [],
    edgeTypes: [...SEEDED_EDGE_TYPES],
    frames: [],
  };
}

describe("ProjectStore v1 -> v2 migration", () => {
  it("salvages v1 records into the v2 out-of-line-key store", async () => {
    const graphWithFile = makeGraph("p-legacy-file");
    const file: ProjectExportFile = {
      format: "node-graph/project",
      formatVersion: 1,
      exportedAt: "2026-01-01T00:00:00.000Z",
      graph: graphWithFile,
    };
    const bareGraph = makeGraph("p-legacy-bare");
    const now = "2026-01-01T00:00:00.000Z";

    const seed = await openDB(DB_NAME, 1, {
      upgrade(db) {
        db.createObjectStore(STORE_NAME, { keyPath: "id" });
      },
    });
    // The only shapes a keyPath:"id" v1 store could ever have held: a
    // record carrying a top-level id next to the payload.
    await seed.put(STORE_NAME, { ...file, id: graphWithFile.project.id });
    // Projectless records (top-level id only, no valid graph.project.id)
    // are unsalvageable: migration must skip them, not abort trying to
    // key the migrated record by a missing project id.
    await seed.put(STORE_NAME, { id: "p-legacy-projectless", graph: { nodes: [] } });
    await seed.put(STORE_NAME, {
      id: "p-legacy-bare-projectless",
      project: {
        name: "Legacy bare projectless",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
      nodes: [],
      edges: [],
      edgeTypes: [],
      frames: [],
    });
    await seed.put(STORE_NAME, { id: "p-legacy-shapeless", nodes: [] });
    await seed.put(STORE_NAME, { ...bareGraph, id: bareGraph.project.id });
    // Records whose graph fails the same structural validation import
    // applies (string id/name/createdAt/updatedAt, valid node/edge/frame
    // records, referential integrity) are unsalvageable: migration must
    // skip them instead of persisting malformed data listProjects() or
    // consumers would crash on.
    await seed.put(STORE_NAME, {
      id: "p-legacy-bad-name",
      project: { id: "p-legacy-bad-name", name: 42, createdAt: now, updatedAt: now },
      nodes: [],
      edges: [],
      edgeTypes: [],
      frames: [],
    });
    await seed.put(STORE_NAME, {
      id: "p-legacy-blank-name",
      project: { id: "p-legacy-blank-name", name: "   ", createdAt: now, updatedAt: now },
      nodes: [],
      edges: [],
      edgeTypes: [],
      frames: [],
    });
    await seed.put(STORE_NAME, {
      id: "p-legacy-bad-nodes",
      project: { id: "p-legacy-bad-nodes", name: "Bad Nodes", createdAt: now, updatedAt: now },
      nodes: "nope",
      edges: [],
      edgeTypes: [],
      frames: [],
    });
    // Blank createdAt / updatedAt are contract-shaped strings and remain salvageable.
    await seed.put(STORE_NAME, {
      id: "p-legacy-blank-createdat",
      project: { id: "p-legacy-blank-createdat", name: "Blank createdAt", createdAt: "", updatedAt: now },
      nodes: [],
      edges: [],
      edgeTypes: [],
      frames: [],
    });
    await seed.put(STORE_NAME, {
      id: "p-legacy-blank-updatedat",
      project: { id: "p-legacy-blank-updatedat", name: "Blank updatedAt", createdAt: now, updatedAt: "   " },
      nodes: [],
      edges: [],
      edgeTypes: [],
      frames: [],
    });

    // Legacy: wrapped export missing exportedAt -> defaulted on migration.
    await seed.put(STORE_NAME, {
      id: "p-legacy-no-exportedat",
      format: "node-graph/project",
      formatVersion: 1,
      graph: makeGraph("p-legacy-no-exportedat"),
    });
    await seed.put(STORE_NAME, {
      id: "p-legacy-wrapped-bad-edges",
      format: "node-graph/project",
      formatVersion: 1,
      exportedAt: now,
      graph: {
        project: { id: "p-legacy-wrapped-bad-edges", name: "Bad Edges", createdAt: now, updatedAt: now },
        nodes: [],
        edges: {},
        edgeTypes: [],
        frames: [],
      },
    });
    await seed.put(STORE_NAME, {
      id: "p-legacy-wrapped-blank-exportedat",
      format: "node-graph/project",
      formatVersion: 1,
      exportedAt: "",
      graph: makeGraph("p-legacy-wrapped-blank-exportedat"),
    });
    seed.close();

    await expect(loadProject("p-legacy-file")).resolves.toEqual(graphWithFile);
    await expect(loadProject("p-legacy-bare")).resolves.toEqual(bareGraph);

    const migratedFile = await exportProject("p-legacy-file");
    expect(migratedFile).toEqual(file);
    expect(migratedFile).not.toHaveProperty("id");

    const wrapped = await exportProject("p-legacy-bare");
    expect(wrapped?.format).toBe("node-graph/project");
    expect(wrapped?.formatVersion).toBe(1);
    expect(typeof wrapped?.exportedAt).toBe("string");
    expect(wrapped?.graph).toEqual(bareGraph);

    const blankExportedAtMigrated = await exportProject("p-legacy-wrapped-blank-exportedat");
    expect(blankExportedAtMigrated).not.toBeNull();
    // Contract-shaped string is preserved losslessly, even if blank.
    expect(blankExportedAtMigrated?.exportedAt).toBe("");

    const noExportedAt = await exportProject("p-legacy-no-exportedat");
    expect(noExportedAt?.format).toBe("node-graph/project");
    expect(typeof noExportedAt?.exportedAt).toBe("string");

    await expect(loadProject("p-legacy-projectless")).resolves.toBeNull();
    await expect(loadProject("p-legacy-bare-projectless")).resolves.toBeNull();
    await expect(loadProject("p-legacy-shapeless")).resolves.toBeNull();
    await expect(loadProject("p-legacy-bad-name")).resolves.toBeNull();
    // Blank strings are contract-shaped strings and are salvageable.
    await expect(loadProject("p-legacy-blank-name")).resolves.not.toBeNull();
    await expect(loadProject("p-legacy-bad-nodes")).resolves.toBeNull();
    await expect(loadProject("p-legacy-blank-createdat")).resolves.not.toBeNull();
    await expect(loadProject("p-legacy-blank-updatedat")).resolves.not.toBeNull();
    await expect(loadProject("p-legacy-wrapped-bad-edges")).resolves.toBeNull();

    const listed = await listProjects();
    expect(listed.map((p) => p.id)).toContain("p-legacy-file");
    expect(listed.map((p) => p.id)).toContain("p-legacy-bare");
    expect(listed.map((p) => p.id)).not.toContain("p-legacy-projectless");
    expect(listed.map((p) => p.id)).not.toContain("p-legacy-bare-projectless");
    expect(listed.map((p) => p.id)).not.toContain("p-legacy-shapeless");
    expect(listed.map((p) => p.id)).not.toContain("p-legacy-bad-name");
    expect(listed.map((p) => p.id)).toContain("p-legacy-blank-name");
    expect(listed.map((p) => p.id)).not.toContain("p-legacy-bad-nodes");
    expect(listed.map((p) => p.id)).toContain("p-legacy-blank-createdat");
    expect(listed.map((p) => p.id)).toContain("p-legacy-blank-updatedat");
    expect(listed.map((p) => p.id)).not.toContain("p-legacy-wrapped-bad-edges");
  });
});
