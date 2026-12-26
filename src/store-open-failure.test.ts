import "fake-indexeddb/auto";
import { deleteDB, openDB } from "idb";
import { describe, expect, it } from "vitest";
import { listProjects } from "./store";

// DB/store names must match src/store.ts. Isolated by Vitest like the
// migration tests, so this file can seed its own database state.
const DB_NAME = "node-graph-v1";
const STORE_NAME = "projects";

describe("ProjectStore database open failure", () => {
  it("does not cache a rejected connection: a later call retries the open", async () => {
    const seed = await openDB(DB_NAME, 99, {
      upgrade(db) {
        db.createObjectStore(STORE_NAME);
      },
    });
    seed.close();

    await expect(listProjects()).rejects.toThrow(/version/i);

    await deleteDB(DB_NAME);
    await expect(listProjects()).resolves.toEqual([]);
  });
});
