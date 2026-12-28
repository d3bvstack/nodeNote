// @vitest-environment happy-dom
import "fake-indexeddb/auto";
import { describe, expect, it, vi } from "vitest";
import type { ProjectGraph } from "./contracts";
import { SEEDED_EDGE_TYPES } from "./contracts";

async function flush(): Promise<void> {
  for (let i = 0; i < 20; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

function statusText(): string | undefined {
  return document.getElementById("project-status")?.textContent;
}

function selectValue(): string {
  return (document.getElementById("project-select") as HTMLSelectElement).value;
}

function makeFixtureGraph(id: string, name: string): ProjectGraph {
  const now = new Date().toISOString();
  return {
    project: { id, name, createdAt: now, updatedAt: now },
    nodes: [
      {
        id: `${id}-n1`,
        projectId: id,
        title: "The Harbor",
        presetType: "location",
        properties: { climate: "misty" },
        tags: ["coast"],
        status: "canon",
        bodyMarkdown: "A quiet port.",
        x: 10,
        y: 20,
      },
    ],
    edges: [],
    edgeTypes: [...SEEDED_EDGE_TYPES],
    frames: [],
  };
}

describe("main bootstrap", () => {
  it("creates a project, persists it, and reloads it on the next boot", async () => {
    vi.resetModules();
    document.body.innerHTML = "";
    await import("./main");
    await flush();
    expect(statusText()).toBe("No project loaded");

    document.getElementById("import-project")!.click();
    await flush();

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

    document.getElementById("import-project")!.click();
    await flush();
  });

  it("clicks a node row in the outline to trigger selection callback and exports project (lines 45-57, 65-66)", async () => {
    vi.resetModules();
    document.body.innerHTML = "";
    await import("./main");
    await flush();

    document.getElementById("new-project")!.click();
    await flush();
    const id = selectValue();

    const store = await import("./store");
    await store.saveProject(makeFixtureGraph(id, "Test World"));

    const select = document.getElementById("project-select") as HTMLSelectElement;
    select.value = id;
    select.dispatchEvent(new Event("change"));
    await flush();

    const row = document.querySelector(".outline-row") as HTMLElement;
    expect(row).not.toBeNull();
    row.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await flush();
    expect(statusText()).toContain("Test World");

    document.getElementById("export-project")!.click();
    await flush();

    document.getElementById("delete-project")!.click();
    await flush();
    const cancelBtn = document.querySelector("#confirm-bar .btn:not(.btn-danger)") as HTMLButtonElement;
    if (cancelBtn) {
      cancelBtn.click();
      await flush();
    }
  });

  it("imports JSON with colliding project id showing confirm bar (lines 106-110)", async () => {
    vi.resetModules();
    document.body.innerHTML = "";
    await import("./main");
    await flush();

    document.getElementById("new-project")!.click();
    await flush();
    const id = selectValue();

    const input = document.getElementById("import-file") as HTMLInputElement;
    const exportFile = {
      format: "node-graph/project",
      formatVersion: 1,
      exportedAt: "2026-01-01T00:00:00.000Z",
      graph: makeFixtureGraph(id, "Collision World"),
    };
    const file = new File([JSON.stringify(exportFile)], "proj.json", { type: "application/json" });
    Object.defineProperty(input, "files", { value: [file], configurable: true });
    input.dispatchEvent(new Event("change"));
    await flush();

    const confirmBar = document.getElementById("confirm-bar");
    expect(confirmBar?.textContent).toContain('Import "Collision World"?');

    const cancelBtn = confirmBar?.querySelector(".btn:not(.btn-danger)") as HTMLButtonElement;
    cancelBtn.click();
    await flush();
  });

  it("creates and edits a Node through the Outline inspector, undoes/redoes, and persists across reload", async () => {
    vi.resetModules();
    document.body.innerHTML = "";
    await import("./main");
    await flush();

    document.getElementById("new-project")!.click();
    await flush();

    document.querySelector<HTMLButtonElement>(".outline-new-node")!.click();
    await flush();

    const inspector = document.querySelector<HTMLElement>(".node-inspector")!;
    expect(inspector.hidden).toBe(false);
    expect(document.getElementById("node-title") instanceof HTMLInputElement).toBe(true);
    expect((document.getElementById("node-title") as HTMLInputElement).value).toBe(
      "Untitled Node",
    );
    expect((document.getElementById("node-status") as HTMLSelectElement).value).toBe("draft");

    (document.getElementById("node-title") as HTMLInputElement).value = "New Hero";
    (document.getElementById("node-preset") as HTMLSelectElement).value = "character";
    (document.getElementById("node-tags") as HTMLInputElement).value = "protagonist, north";
    (document.getElementById("node-status") as HTMLSelectElement).value = "canon";
    (document.getElementById("node-body") as HTMLTextAreaElement).value = "A new hero.";
    document.querySelector<HTMLButtonElement>(".outline-save-node")!.click();
    await flush();

    expect(document.querySelector(".outline-row-title")?.textContent).toBe("New Hero");
    expect(document.querySelector(".badge-status-canon")?.textContent).toBe("Canon");
    expect(statusText()).toContain("1 nodes");

    document.querySelector<HTMLButtonElement>(".outline-undo")!.click();
    await flush();
    expect(document.querySelector(".outline-row-title")?.textContent).toBe("Untitled Node");

    document.querySelector<HTMLButtonElement>(".outline-redo")!.click();
    await flush();
    expect(document.querySelector(".outline-row-title")?.textContent).toBe("New Hero");

    vi.resetModules();
    document.body.innerHTML = "";
    await import("./main");
    await flush();
    expect(document.querySelector(".outline-row-title")?.textContent).toBe("New Hero");
    expect(document.querySelector(".badge-status-canon")?.textContent).toBe("Canon");
  });

  it("creates, edits, reverses and deletes Edges and custom types through the Outline, persisting across reload", async () => {
    vi.resetModules();
    document.body.innerHTML = "";
    await import("./main");
    await flush();

    document.getElementById("new-project")!.click();
    await flush();
    document.querySelector<HTMLButtonElement>(".outline-new-node")!.click();
    await flush();
    document.querySelector<HTMLButtonElement>(".outline-new-node")!.click();
    await flush();
    expect(statusText()).toContain("2 nodes");

    const edgeBox = () => document.querySelector<HTMLElement>(".edge-inspector")!;
    const setSelect = (id: string, value: string) => {
      const el = document.getElementById(id) as HTMLSelectElement;
      el.value = value;
      el.dispatchEvent(new Event("change", { bubbles: true }));
    };

    // Select the first Node row, then create a custom type and an Edge.
    (document.querySelectorAll<HTMLElement>(".outline-row")[0] as HTMLElement).click();
    await flush();
    expect(edgeBox().hidden).toBe(false);

    setSelect("edge-type", "causes");
    (document.getElementById("edge-type-name") as HTMLInputElement).value = "Owes debt";
    document.querySelector<HTMLButtonElement>(".outline-create-edge-type")!.click();
    await flush();

    setSelect("edge-type", "owes-debt");
    document.querySelector<HTMLButtonElement>(".outline-create-edge")!.click();
    await flush();
    expect(statusText()).toContain("1 edges");

    // The new Edge is selected: edit its type, save, then reverse it.
    setSelect("edge-type", "causes");
    document.querySelector<HTMLButtonElement>(".outline-save-edge")!.click();
    await flush();
    document.querySelector<HTMLButtonElement>(".outline-reverse-edge")!.click();
    await flush();

    // Edge undo/redo.
    document.querySelector<HTMLButtonElement>(".outline-undo-edge")!.click();
    await flush();
    document.querySelector<HTMLButtonElement>(".outline-redo-edge")!.click();
    await flush();

    // Custom type: rename it, then try deleting it while... the Edge now
    // uses "causes", so the type is unused and deletion succeeds.
    (document.getElementById("edge-type-edit-name") as HTMLInputElement).value = "Owed debt";
    document.querySelector<HTMLButtonElement>(".outline-save-edge-type")!.click();
    await flush();
    document.querySelector<HTMLButtonElement>(".outline-delete-edge-type")!.click();
    await flush();

    // Delete the Edge.
    document.querySelector<HTMLButtonElement>(".outline-delete-edge")!.click();
    await flush();
    expect(statusText()).toContain("0 edges");

    // Undo the delete: the Edge is back and persists across a reload.
    document.querySelectorAll<HTMLButtonElement>(".outline-undo-edge");
    const nodeRow = document.querySelectorAll<HTMLElement>(".outline-row")[0] as HTMLElement;
    nodeRow.click();
    await flush();
    document.querySelector<HTMLButtonElement>(".outline-undo-edge")!.click();
    await flush();
    expect(statusText()).toContain("1 edges");

    vi.resetModules();
    document.body.innerHTML = "";
    await import("./main");
    await flush();
    expect(statusText()).toContain("1 edges");
  });
});
