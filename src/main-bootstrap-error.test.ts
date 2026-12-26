// @vitest-environment happy-dom
import "fake-indexeddb/auto";
import { openDB } from "idb";
import { describe, expect, it, vi } from "vitest";

async function flush(): Promise<void> {
  for (let i = 0; i < 20; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

describe("main bootstrap failure", () => {
  it("shows an error status and logs when the database cannot be opened", async () => {
    const seed = await openDB("node-graph-v1", 99, {
      upgrade(db) {
        db.createObjectStore("projects");
      },
    });
    seed.close();

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await import("./main");
      await flush();
      expect(document.getElementById("project-status")?.textContent).toBe(
        "Error loading project",
      );
      expect(errorSpy).toHaveBeenCalledTimes(1);
      expect(String(errorSpy.mock.calls[0][0])).toContain(
        "Failed to bootstrap Node Graph PWA",
      );
    } finally {
      errorSpy.mockRestore();
    }
  });
});
