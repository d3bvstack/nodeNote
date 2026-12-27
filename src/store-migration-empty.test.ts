import "fake-indexeddb/auto";
import { openDB } from "idb";
import { describe, expect, it } from "vitest";
import { SEEDED_EDGE_TYPES } from "./contracts";
import type { ProjectGraph } from "./contracts";
import { listProjects, loadProject, saveProject } from "./store";

// DB name must match src/store.ts. Isolated by Vitest like
// store-migration.test.ts, so this file can seed its own database state.
const DB_NAME = "node-graph-v1";

describe("ProjectStore opening a store-less v1 database", () => {
  it("creates the v2 store when the v1 database has no projects store", async () => {
    const seed = await openDB(DB_NAME, 1);
    seed.close();

    await expect(listProjects()).resolves.toEqual([]);

    const now = "2026-01-01T00:00:00.000Z";
    const graph: ProjectGraph = {
      project: { id: "p-after-empty", name: "After Empty", createdAt: now, updatedAt: now },
      nodes: [],
      edges: [],
      edgeTypes: [...SEEDED_EDGE_TYPES],
      frames: [],
    };
    await saveProject(graph);
    await expect(loadProject(graph.project.id)).resolves.toEqual(graph);
  });
});
