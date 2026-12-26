// @vitest-environment happy-dom
import "fake-indexeddb/auto";
import { describe, expect, it, vi } from "vitest";

async function flush(): Promise<void> {
  for (let i = 0; i < 20; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

function statusText(): string | undefined {
  return document.getElementById("project-status")?.textContent;
}

describe("main bootstrap", () => {
  it("creates a project, persists it, and reloads it on the next boot", async () => {
    vi.resetModules();
    document.body.innerHTML = "";
    await import("./main");
    await flush();
    expect(statusText()).toBe("No project loaded");

    document.getElementById("open-project")!.click();
    await flush();
    expect(statusText()).toBe("No projects found");

    document.getElementById("new-project")!.click();
    await flush();
    expect(statusText()).toMatch(
      /^Project: Project [0-9a-f]{8} - 0 nodes, 0 edges$/,
    );

    const store = await import("./store");
    const projects = await store.listProjects();
    expect(projects).toHaveLength(1);
    expect(statusText()).toContain(projects[0].name);

    // Reload: fresh modules and DOM, same database. Bootstrap should
    // auto-load the stored project.
    vi.resetModules();
    document.body.innerHTML = "";
    await import("./main");
    await flush();
    expect(statusText()).toContain(projects[0].name);
    expect(statusText()).toContain("0 nodes, 0 edges");

    document.getElementById("open-project")!.click();
    await flush();
    expect(statusText()).toContain(projects[0].name);
  });
});
