import "fake-indexeddb/auto";
import { openDB } from "idb";
import { describe, expect, it } from "vitest";
import { listProjects } from "./store";

// DB/store names must match src/store.ts. Isolated by Vitest so this
// file seeds its own v1 database before the store opens it as v2.
const DB_NAME = "node-graph-v1";
const STORE_NAME = "projects";

describe("ProjectStore v1 migration skips non-record values", () => {
  it("ignores a non-record value in the v1 store", async () => {
    const seed = await openDB(DB_NAME, 1, {
      upgrade(db) {
        // Out-of-line keys so we can store a primitive value.
        db.createObjectStore(STORE_NAME);
      },
    });
    await seed.put(STORE_NAME, 42, "not-a-record");
    seed.close();

    await expect(listProjects()).resolves.toEqual([]);
  });
});
