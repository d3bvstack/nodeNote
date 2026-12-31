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

function pointerDownEvent(): MouseEvent {
  return new MouseEvent("pointerdown", {
    bubbles: true,
    cancelable: true,
    button: 0,
    clientX: 0,
    clientY: 0,
  });
}

function keyDownEvent(key: string): MouseEvent {
  const event = new MouseEvent("keydown", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "key", { value: key });
  return event;
}

function pointerEvent(
  type: string,
  init: { clientX: number; clientY: number; button?: number; pointerId?: number },
): MouseEvent {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    button: init.button ?? 0,
    clientX: init.clientX,
    clientY: init.clientY,
  });
  if (init.pointerId !== undefined) {
    Object.defineProperty(event, "pointerId", { value: init.pointerId });
  }
  return event;
}

function titleInputValue(): string {
  return (document.getElementById("node-title") as HTMLInputElement).value;
}

function buttonDisabled(id: string): boolean {
  return (document.getElementById(id) as HTMLButtonElement).disabled;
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

  it("defaults to Outline and toggles to Canvas preserving shared selection and inspector", async () => {
    vi.resetModules();
    document.body.innerHTML = "";
    await import("./main");
    await flush();

    expect(document.getElementById("view-toggle-canvas")?.getAttribute("data-view")).toBe("canvas");
    expect(document.getElementById("view-toggle-outline")?.getAttribute("data-view")).toBe("outline");
    expect(document.getElementById("view-toggle-outline")?.getAttribute("aria-pressed")).toBe("true");
    expect(document.getElementById("view-toggle-canvas")?.getAttribute("aria-pressed")).toBe("false");
    expect(document.getElementById("outline-host")?.hidden).toBe(false);
    expect(document.getElementById("canvas-host")?.hidden).toBe(true);
    expect(document.getElementById("canvas-toolbar")?.hidden).toBe(true);

    // Overlay layout: view toggle and inspector float over the view pane.
    const layout = document.querySelector<HTMLElement>(".workspace-layout")!;
    expect(layout).not.toBeNull();
    const pane = layout.querySelector<HTMLElement>(".view-pane")!;
    expect(pane.querySelector("#outline-host")).not.toBeNull();
    expect(pane.querySelector("#canvas-host")).not.toBeNull();
    expect(pane.querySelector("#inspector-host")).not.toBeNull();
    expect(pane.querySelector(".view-toggle")).not.toBeNull();
    expect(document.getElementById("inspector-host")?.hidden).toBe(true);

    document.getElementById("new-project")!.click();
    await flush();
    const id = selectValue();

    const store = await import("./store");
    const graph = makeFixtureGraph(id, "Canvas World");
    graph.nodes.push({
      id: `${id}-n2`,
      projectId: id,
      title: "Second Node",
      presetType: "character",
      properties: {},
      tags: [],
      status: "draft",
      bodyMarkdown: "",
      x: 300,
      y: 40,
    });
    await store.saveProject(graph);

    const select = document.getElementById("project-select") as HTMLSelectElement;
    select.value = id;
    select.dispatchEvent(new Event("change"));
    await flush();
    expect(statusText()).toContain("2 nodes");

    (document.querySelectorAll<HTMLElement>(".outline-row")[0] as HTMLElement).click();
    await flush();
    expect(titleInputValue()).toBe("The Harbor");
    expect(document.querySelector<HTMLElement>(".node-inspector")?.hidden).toBe(false);
    expect(document.getElementById("inspector-host")?.hidden).toBe(false);

    document.getElementById("view-toggle-canvas")!.click();
    await flush();
    expect(document.getElementById("canvas-host")?.hidden).toBe(false);
    expect(document.getElementById("outline-host")?.hidden).toBe(true);
    expect(document.getElementById("canvas-toolbar")?.hidden).toBe(false);
    expect(document.getElementById("view-toggle-canvas")?.getAttribute("aria-pressed")).toBe("true");
    expect(document.getElementById("view-toggle-outline")?.getAttribute("aria-pressed")).toBe("false");

    const cards = document.querySelectorAll<HTMLElement>(".canvas-node-card");
    expect(cards).toHaveLength(2);
    expect(cards[0].dataset.selected).toBe("true");
    expect(cards[0].classList.contains("canvas-node-card-selected")).toBe(true);
    expect(cards[1].dataset.selected).toBe("false");
    expect(titleInputValue()).toBe("The Harbor");

    cards[1].dispatchEvent(pointerDownEvent());
    await flush();
    expect(titleInputValue()).toBe("Second Node");
    const updatedCards = document.querySelectorAll<HTMLElement>(".canvas-node-card");
    expect(updatedCards[1].dataset.selected).toBe("true");
    expect(updatedCards[0].dataset.selected).toBe("false");

    document.getElementById("view-toggle-outline")!.click();
    await flush();
    expect(document.getElementById("outline-host")?.hidden).toBe(false);
    expect(document.getElementById("canvas-host")?.hidden).toBe(true);
    expect(document.getElementById("canvas-toolbar")?.hidden).toBe(true);
    expect(document.getElementById("view-toggle-outline")?.getAttribute("aria-pressed")).toBe("true");
    expect(document.getElementById("view-toggle-canvas")?.getAttribute("aria-pressed")).toBe("false");
    const rows = document.querySelectorAll<HTMLElement>(".outline-row");
    expect(rows[1].getAttribute("aria-selected")).toBe("true");
    expect(titleInputValue()).toBe("Second Node");
  });

  it("pins the floating overlay workspace layout in the stylesheet", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const css = readFileSync(resolve(process.cwd(), "src/styles.css"), "utf8");

    // View fills space; inspector and view toggle float over the pane.
    expect(css).toMatch(/\.workspace-layout\s*\{[^}]*display:\s*flex/);
    expect(css).toMatch(/\.view-pane\s*\{[^}]*position:\s*relative/);
    expect(css).toMatch(/#inspector-host\s*\{[^}]*position:\s*absolute/);
    expect(css).toMatch(/\.view-toggle\s*\{[^}]*position:\s*absolute/);
    expect(css).toMatch(/#canvas-host\s*\{[^}]*flex:\s*1/);
    expect(css).toMatch(/\.canvas-view\s*\{[^}]*height:\s*100%/);
  });

  it("creates and moves Nodes on Canvas, persists position, undoes/redoes via toolbar, and clears selection on project switch", async () => {
    vi.resetModules();
    document.body.innerHTML = "";
    await import("./main");
    await flush();

    document.getElementById("new-project")!.click();
    await flush();
    const id = selectValue();

    const store = await import("./store");
    await store.saveProject(makeFixtureGraph(id, "Move World"));

    const select = document.getElementById("project-select") as HTMLSelectElement;
    select.value = id;
    select.dispatchEvent(new Event("change"));
    await flush();
    expect(statusText()).toContain("1 nodes");

    document.getElementById("view-toggle-canvas")!.click();
    await flush();
    expect(buttonDisabled("canvas-new-node")).toBe(false);
    expect(buttonDisabled("canvas-undo")).toBe(true);
    expect(buttonDisabled("canvas-redo")).toBe(true);

    document.getElementById("canvas-new-node")!.click();
    await flush();
    expect(statusText()).toContain("2 nodes");
    expect(titleInputValue()).toBe("Untitled Node");
    expect(buttonDisabled("canvas-undo")).toBe(false);
    expect(buttonDisabled("canvas-redo")).toBe(true);

    const card = document.querySelectorAll<HTMLElement>(".canvas-node-card")[0];
    card.focus();
    card.dispatchEvent(keyDownEvent("ArrowRight"));
    await flush();
    const saved = await store.loadProject(id);
    const moved = saved?.nodes.find((node) => node.id === `${id}-n1`);
    expect(moved?.x).toBe(20);
    expect(moved?.y).toBe(20);
    expect(buttonDisabled("canvas-undo")).toBe(false);

    document.getElementById("canvas-undo")!.click();
    await flush();
    const afterUndo = await store.loadProject(id);
    expect(afterUndo?.nodes.find((node) => node.id === `${id}-n1`)?.x).toBe(10);
    expect(buttonDisabled("canvas-redo")).toBe(false);

    document.getElementById("canvas-redo")!.click();
    await flush();
    const afterRedo = await store.loadProject(id);
    expect(afterRedo?.nodes.find((node) => node.id === `${id}-n1`)?.x).toBe(20);
    expect(buttonDisabled("canvas-redo")).toBe(true);

    document.getElementById("new-project")!.click();
    await flush();
    expect(statusText()).toContain("0 nodes");
    expect(document.querySelectorAll(".canvas-node-card")).toHaveLength(0);
    expect(document.querySelector<HTMLElement>(".node-inspector")?.hidden).toBe(true);
    expect(buttonDisabled("canvas-new-node")).toBe(false);
  });

  it("shows the edge inspector as a side panel when an edge is selected in Outline", async () => {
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

    // Select a node to access edge-create, then create an edge (selects it).
    (document.querySelectorAll<HTMLElement>(".outline-row")[0] as HTMLElement).click();
    await flush();
    document.querySelector<HTMLButtonElement>(".outline-create-edge")!.click();
    await flush();

    const inspectorHost = document.getElementById("inspector-host") as HTMLElement;
    const edgeInspector = document.querySelector<HTMLElement>(".edge-inspector")!;
    const nodeInspector = document.querySelector<HTMLElement>(".node-inspector")!;

    // Edge selected => edge inspector shown as side panel; node inspector hidden.
    expect(edgeInspector.hidden).toBe(false);
    expect(nodeInspector.hidden).toBe(true);
    expect(inspectorHost.hidden).toBe(false);
    expect(inspectorHost.contains(edgeInspector)).toBe(true);
    expect(inspectorHost.querySelector("#edge-source")).not.toBeNull();
  });

  it("creates an edge on Canvas via connect handle and supports edge undo/redo toolbar buttons", async () => {
    vi.resetModules();
    document.body.innerHTML = "";
    await import("./main");
    await flush();

    document.getElementById("new-project")!.click();
    await flush();
    const id = selectValue();
    const store = await import("./store");
    const graph = makeFixtureGraph(id, "Edge World");
    graph.nodes.push({
      id: `${id}-n2`,
      projectId: id,
      title: "Second Node",
      presetType: "character",
      properties: {},
      tags: [],
      status: "draft",
      bodyMarkdown: "",
      x: 300,
      y: 40,
    });
    await store.saveProject(graph);

    const select = document.getElementById("project-select") as HTMLSelectElement;
    select.value = id;
    select.dispatchEvent(new Event("change"));
    await flush();

    document.getElementById("view-toggle-canvas")!.click();
    await flush();

    expect(buttonDisabled("canvas-undo-edge")).toBe(true);
    expect(buttonDisabled("canvas-redo-edge")).toBe(true);

    const handles = document.querySelectorAll<HTMLElement>(".canvas-node-connect");
    expect(handles).toHaveLength(2);
    const targetCard = document.querySelectorAll<HTMLElement>(".canvas-node-card")[1];
    const originalElementFromPoint = document.elementFromPoint;
    document.elementFromPoint = vi.fn(() => targetCard);

    handles[0].dispatchEvent(pointerEvent("pointerdown", { clientX: 10, clientY: 10, pointerId: 1 }));
    document.querySelector<HTMLElement>(".canvas-viewport")!.dispatchEvent(
      pointerEvent("pointermove", { clientX: 120, clientY: 120, pointerId: 1 }),
    );
    document.querySelector<HTMLElement>(".canvas-viewport")!.dispatchEvent(
      pointerEvent("pointerup", { clientX: 120, clientY: 120, pointerId: 1 }),
    );
    await flush();

    expect(statusText()).toContain("1 edges");
    expect(buttonDisabled("canvas-undo-edge")).toBe(false);
    expect(buttonDisabled("canvas-redo-edge")).toBe(true);

    document.getElementById("canvas-undo-edge")!.click();
    await flush();
    expect(statusText()).toContain("0 edges");
    expect(buttonDisabled("canvas-undo-edge")).toBe(true);
    expect(buttonDisabled("canvas-redo-edge")).toBe(false);

    document.getElementById("canvas-redo-edge")!.click();
    await flush();
    expect(statusText()).toContain("1 edges");
    expect(buttonDisabled("canvas-redo-edge")).toBe(true);

    document.elementFromPoint = originalElementFromPoint;
  });

  it("selecting an edge on Canvas shows the edge inspector and hides the node inspector", async () => {
    vi.resetModules();
    document.body.innerHTML = "";
    await import("./main");
    await flush();

    document.getElementById("new-project")!.click();
    await flush();
    const id = selectValue();
    const store = await import("./store");
    const graph = makeFixtureGraph(id, "Edge Select World");
    graph.nodes.push({
      id: `${id}-n2`,
      projectId: id,
      title: "Second Node",
      presetType: "character",
      properties: {},
      tags: [],
      status: "draft",
      bodyMarkdown: "",
      x: 300,
      y: 40,
    });
    graph.edges = [
      {
        id: `${id}-e1`,
        projectId: id,
        sourceId: `${id}-n1`,
        targetId: `${id}-n2`,
        typeId: "causes",
        directed: true,
        properties: {},
      },
    ];
    await store.saveProject(graph);

    const select = document.getElementById("project-select") as HTMLSelectElement;
    select.value = id;
    select.dispatchEvent(new Event("change"));
    await flush();

    document.getElementById("view-toggle-canvas")!.click();
    await flush();
    expect(statusText()).toContain("1 edges");

    const edgeHit = document.querySelector<SVGElement>(".canvas-edge-hit");
    expect(edgeHit).not.toBeNull();
    edgeHit!.dispatchEvent(pointerEvent("pointerdown", { clientX: 10, clientY: 10, pointerId: 1 }));
    await flush();

    const edgeInspector = document.querySelector<HTMLElement>(".edge-inspector")!;
    const nodeInspector = document.querySelector<HTMLElement>(".node-inspector")!;
    expect(edgeInspector.hidden).toBe(false);
    expect(nodeInspector.hidden).toBe(true);
    expect(document.getElementById("inspector-host")?.hidden).toBe(false);
  });

  it("deletes a selected Canvas edge via keyboard and undo restores it", async () => {
    vi.resetModules();
    document.body.innerHTML = "";
    await import("./main");
    await flush();

    document.getElementById("new-project")!.click();
    await flush();
    const id = selectValue();
    const store = await import("./store");
    const graph = makeFixtureGraph(id, "Edge Delete World");
    graph.nodes.push({
      id: `${id}-n2`,
      projectId: id,
      title: "Second Node",
      presetType: "character",
      properties: {},
      tags: [],
      status: "draft",
      bodyMarkdown: "",
      x: 300,
      y: 40,
    });
    graph.edges = [
      {
        id: `${id}-e1`,
        projectId: id,
        sourceId: `${id}-n1`,
        targetId: `${id}-n2`,
        typeId: "causes",
        directed: true,
        properties: {},
      },
    ];
    await store.saveProject(graph);

    const select = document.getElementById("project-select") as HTMLSelectElement;
    select.value = id;
    select.dispatchEvent(new Event("change"));
    await flush();
    document.getElementById("view-toggle-canvas")!.click();
    await flush();

    const edgeHit = document.querySelector<SVGElement>(".canvas-edge-hit");
    edgeHit!.dispatchEvent(pointerEvent("pointerdown", { clientX: 10, clientY: 10, pointerId: 1 }));
    await flush();

    const viewport = document.querySelector<HTMLElement>(".canvas-viewport")!;
    viewport.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true, cancelable: true }));
    await flush();
    expect(statusText()).toContain("0 edges");

    document.getElementById("canvas-undo-edge")!.click();
    await flush();
    expect(statusText()).toContain("1 edges");
  });

  it("toggles edge tool mode from the canvas toolbar button", async () => {
    vi.resetModules();
    document.body.innerHTML = "";
    await import("./main");
    await flush();

    document.getElementById("new-project")!.click();
    await flush();

    document.getElementById("view-toggle-canvas")!.click();
    await flush();

    const btn = document.getElementById("canvas-edge-tool") as HTMLButtonElement;
    const viewport = document.querySelector<HTMLElement>(".canvas-viewport")!;
    const status = document.querySelector<HTMLElement>(".canvas-connect-status")!;

    expect(btn.getAttribute("aria-pressed")).toBe("false");
    expect(btn.classList.contains("btn-primary")).toBe(false);
    expect(viewport.dataset.edgeTool).toBe("false");
    expect(status.textContent).toBe("");

    btn.click();
    await flush();

    expect(btn.getAttribute("aria-pressed")).toBe("true");
    expect(btn.classList.contains("btn-primary")).toBe(true);
    expect(viewport.dataset.edgeTool).toBe("true");
    expect(status.textContent).toContain("Edge tool active");

    btn.click();
    await flush();

    expect(btn.getAttribute("aria-pressed")).toBe("false");
    expect(btn.classList.contains("btn-primary")).toBe(false);
    expect(viewport.dataset.edgeTool).toBe("false");
    expect(status.textContent).toBe("");
  });

  it("drags a selected edge bend handle and persists the update through workspace wiring", async () => {
    vi.resetModules();
    document.body.innerHTML = "";
    await import("./main");
    await flush();

    document.getElementById("new-project")!.click();
    await flush();
    const id = selectValue();
    const store = await import("./store");
    const graph = makeFixtureGraph(id, "Bend World");
    graph.nodes.push({
      id: `${id}-n2`,
      projectId: id,
      title: "Second Node",
      presetType: "character",
      properties: {},
      tags: [],
      status: "draft",
      bodyMarkdown: "",
      x: 300,
      y: 40,
    });
    graph.edges = [
      {
        id: `${id}-e1`,
        projectId: id,
        sourceId: `${id}-n1`,
        targetId: `${id}-n2`,
        typeId: "causes",
        directed: true,
        properties: {},
        bend: 10,
      },
    ];
    await store.saveProject(graph);

    const select = document.getElementById("project-select") as HTMLSelectElement;
    select.value = id;
    select.dispatchEvent(new Event("change"));
    await flush();

    document.getElementById("view-toggle-canvas")!.click();
    await flush();

    const edgeHit = document.querySelector<SVGElement>(".canvas-edge-hit");
    edgeHit!.dispatchEvent(pointerEvent("pointerdown", { clientX: 10, clientY: 10, pointerId: 1 }));
    await flush();

    const bend = document.querySelector<SVGCircleElement>(
      `.canvas-edge-handle-bend[data-edge-id="${id}-e1"]`,
    );
    expect(bend).not.toBeNull();

    const viewport = document.querySelector<HTMLElement>(".canvas-viewport")!;
    bend!.dispatchEvent(pointerEvent("pointerdown", { clientX: 200, clientY: 200, pointerId: 7 }));
    viewport.dispatchEvent(pointerEvent("pointermove", { clientX: 220, clientY: 160, pointerId: 7 }));
    viewport.dispatchEvent(pointerEvent("pointerup", { clientX: 220, clientY: 160, pointerId: 7 }));
    await flush();

    const saved = await store.loadProject(id);
    const edge = saved?.edges.find((item) => item.id === `${id}-e1`);
    expect(edge?.bend).toEqual(expect.any(Number));
    expect(edge?.bend).not.toBe(10);
  });

  it("routes canvas keyboard undo/redo shortcuts to node and edge history handlers", async () => {
    vi.resetModules();
    document.body.innerHTML = "";
    await import("./main");
    await flush();

    document.getElementById("new-project")!.click();
    await flush();
    const id = selectValue();
    const store = await import("./store");
    const graph = makeFixtureGraph(id, "Keyboard World");
    graph.nodes.push({
      id: `${id}-n2`,
      projectId: id,
      title: "Second Node",
      presetType: "character",
      properties: {},
      tags: [],
      status: "draft",
      bodyMarkdown: "",
      x: 300,
      y: 40,
    });
    await store.saveProject(graph);

    const select = document.getElementById("project-select") as HTMLSelectElement;
    select.value = id;
    select.dispatchEvent(new Event("change"));
    await flush();

    document.getElementById("view-toggle-canvas")!.click();
    await flush();

    const viewport = document.querySelector<HTMLElement>(".canvas-viewport")!;

    document.getElementById("canvas-new-node")!.click();
    await flush();
    expect(statusText()).toContain("3 nodes");
    expect(buttonDisabled("canvas-undo")).toBe(false);

    viewport.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true }));
    await flush();
    expect(statusText()).toContain("2 nodes");
    expect(buttonDisabled("canvas-redo")).toBe(false);

    viewport.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true }));
    await flush();
    expect(statusText()).toContain("3 nodes");

    const handles = document.querySelectorAll<HTMLElement>(".canvas-node-connect");
    const targetCard = document.querySelectorAll<HTMLElement>(".canvas-node-card")[1];
    const originalElementFromPoint = document.elementFromPoint;
    document.elementFromPoint = vi.fn(() => targetCard);
    handles[0].dispatchEvent(pointerEvent("pointerdown", { clientX: 10, clientY: 10, pointerId: 1 }));
    viewport.dispatchEvent(pointerEvent("pointermove", { clientX: 120, clientY: 120, pointerId: 1 }));
    viewport.dispatchEvent(pointerEvent("pointerup", { clientX: 120, clientY: 120, pointerId: 1 }));
    await flush();
    expect(statusText()).toContain("1 edges");
    expect(buttonDisabled("canvas-undo-edge")).toBe(false);

    viewport.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true }));
    await flush();
    expect(statusText()).toContain("0 edges");
    expect(buttonDisabled("canvas-redo-edge")).toBe(false);

    viewport.dispatchEvent(new KeyboardEvent("keydown", { key: "y", ctrlKey: true, bubbles: true, cancelable: true }));
    await flush();
    expect(statusText()).toContain("1 edges");
    expect(buttonDisabled("canvas-redo-edge")).toBe(true);

    document.elementFromPoint = originalElementFromPoint;
  });

  it("routes global Ctrl+Z undo/redo when focus is outside the canvas viewport", async () => {
    vi.resetModules();
    document.body.innerHTML = "";
    await import("./main");
    await flush();

    document.getElementById("new-project")!.click();
    await flush();
    document.getElementById("view-toggle-canvas")!.click();
    await flush();

    document.getElementById("canvas-new-node")!.click();
    await flush();
    expect(statusText()).toContain("1 nodes");

    const outlineToggle = document.getElementById("view-toggle-outline") as HTMLButtonElement;
    outlineToggle.focus();
    outlineToggle.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true }));
    await flush();
    expect(statusText()).toContain("0 nodes");

    outlineToggle.dispatchEvent(new KeyboardEvent("keydown", { key: "y", ctrlKey: true, bubbles: true, cancelable: true }));
    await flush();
    expect(statusText()).toContain("1 nodes");
  });

  it("does not steal Ctrl+Z from editable targets outside the canvas", async () => {
    vi.resetModules();
    document.body.innerHTML = "";
    await import("./main");
    await flush();

    document.getElementById("new-project")!.click();
    await flush();
    document.getElementById("view-toggle-canvas")!.click();
    await flush();
    document.getElementById("canvas-new-node")!.click();
    await flush();
    expect(statusText()).toContain("1 nodes");

    const input = document.createElement("input");
    document.body.append(input);
    input.focus();
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true }));
    await flush();
    expect(statusText()).toContain("1 nodes");

    const textarea = document.createElement("textarea");
    document.body.append(textarea);
    textarea.focus();
    textarea.dispatchEvent(new KeyboardEvent("keydown", { key: "z", metaKey: true, bubbles: true, cancelable: true }));
    await flush();
    expect(statusText()).toContain("1 nodes");

    const editable = document.createElement("div");
    editable.contentEditable = "true";
    document.body.append(editable);
    editable.focus();
    Object.defineProperty(editable, "isContentEditable", { value: true, configurable: true });
    editable.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true }));
    await flush();
    expect(statusText()).toContain("1 nodes");

    // Non-shortcut keys are ignored.
    document.getElementById("view-toggle-outline")!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "a", ctrlKey: true, bubbles: true, cancelable: true }),
    );
    await flush();
    expect(statusText()).toContain("1 nodes");

    // Missing meta key is ignored.
    document.getElementById("view-toggle-outline")!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "z", bubbles: true, cancelable: true }),
    );
    await flush();
    expect(statusText()).toContain("1 nodes");

    // Already-prevented events are ignored.
    const prevented = new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true });
    prevented.preventDefault();
    document.getElementById("view-toggle-outline")!.dispatchEvent(prevented);
    await flush();
    expect(statusText()).toContain("1 nodes");

    // Document-target dispatch (non-Element target path) still routes undo.
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true }));
    await flush();
    expect(statusText()).toContain("0 nodes");
  });

  it("exercises outline edge handler wiring and dismiss/confirm/import guard branches", async () => {
    vi.resetModules();
    document.body.innerHTML = "";

    let capturedOutlineHandlers: Record<string, (...args: unknown[]) => unknown> | null = null;
    let capturedEdgeInspectorHandlers: Record<string, (...args: unknown[]) => unknown> | null = null;

    vi.doMock("./outline", async () => {
      const actual = await vi.importActual<typeof import("./outline")>("./outline");
      return {
        ...actual,
        createOutlineView: (onSelect: unknown, handlers: unknown, options: unknown) => {
          capturedOutlineHandlers = handlers as Record<string, (...args: unknown[]) => unknown>;
          return (actual.createOutlineView as (...a: unknown[]) => unknown)(onSelect, handlers, options);
        },
      };
    });
    vi.doMock("./edge-inspector", async () => {
      const actual = await vi.importActual<typeof import("./edge-inspector")>("./edge-inspector");
      return {
        ...actual,
        createEdgeInspector: (handlers: unknown) => {
          capturedEdgeInspectorHandlers = handlers as Record<string, (...args: unknown[]) => unknown>;
          return (actual.createEdgeInspector as (...a: unknown[]) => unknown)(handlers);
        },
      };
    });

    await import("./main");
    await flush();

    expect(capturedOutlineHandlers).not.toBeNull();
    expect(capturedEdgeInspectorHandlers).not.toBeNull();

    // Create a project with two nodes so edge operations can succeed.
    document.getElementById("new-project")!.click();
    await flush();
    const id = selectValue();
    const store = await import("./store");
    const graph = makeFixtureGraph(id, "!!!");
    graph.nodes.push({
      id: `${id}-n2`,
      projectId: id,
      title: "Second Node",
      presetType: "character",
      properties: {},
      tags: [],
      status: "draft",
      bodyMarkdown: "",
      x: 300,
      y: 40,
    });
    await store.saveProject(graph);
    const select = document.getElementById("project-select") as HTMLSelectElement;
    select.value = id;
    select.dispatchEvent(new Event("change"));
    await flush();

    // Outline edge handlers (wired in main.ts) — invoke directly.
    expect(capturedOutlineHandlers).toBeTruthy();
    expect(capturedEdgeInspectorHandlers).toBeTruthy();
    const outlineHandlers = capturedOutlineHandlers!;
    const edgeInspectorHandlers = capturedEdgeInspectorHandlers!;
    const edgeId = await outlineHandlers.onCreateEdge({
      sourceId: `${id}-n1`,
      targetId: `${id}-n2`,
      typeId: "causes",
      directed: true,
      properties: {},
    });
    expect(typeof edgeId).toBe("string");
    await outlineHandlers.onSaveEdge(edgeId, {
      sourceId: `${id}-n1`,
      targetId: `${id}-n2`,
      typeId: "causes",
      directed: false,
      properties: { note: "x" },
    });
    await outlineHandlers.onReverseEdge(edgeId);
    const typeId = await outlineHandlers.onCreateEdgeType({
      name: "Mentors",
      directedByDefault: true,
    });
    expect(typeof typeId).toBe("string");
    await outlineHandlers.onSaveEdgeType(typeId, {
      name: "Mentored by",
      directedByDefault: true,
    });
    await outlineHandlers.onDeleteEdge(edgeId as string);
    await outlineHandlers.onDeleteEdgeType(typeId as string);
    outlineHandlers.onUndoEdge();
    outlineHandlers.onRedoEdge();
    await flush();

    // Edge inspector delete wiring (main.ts) via captured handler.
    const edgeId2 = await edgeInspectorHandlers.onCreateEdge({
      sourceId: `${id}-n1`,
      targetId: `${id}-n2`,
      typeId: "causes",
      directed: true,
      properties: {},
    });
    expect(typeof edgeId2).toBe("string");
    await edgeInspectorHandlers.onDeleteEdge(edgeId2);
    edgeInspectorHandlers.onUndoEdge();
    edgeInspectorHandlers.onRedoEdge();
    await flush();

    // Export with a name that slugifies to empty to hit fileBaseName fallback.
    document.getElementById("export-project")!.click();
    await flush();

    // Import change with no file (early return branch).
    const importInput = document.getElementById("import-file") as HTMLInputElement;
    Object.defineProperty(importInput, "files", { value: [], configurable: true });
    importInput.dispatchEvent(new Event("change"));
    await flush();

    // Invalid JSON import triggers error alert; dismiss it.
    const badFile = new File(["{not json"], "bad.json", { type: "application/json" });
    Object.defineProperty(importInput, "files", { value: [badFile], configurable: true });
    importInput.dispatchEvent(new Event("change"));
    await flush();
    const alert = document.querySelector("#alert-region .alert");
    expect(alert).not.toBeNull();
    expect(alert?.getAttribute("role")).toBe("alert");
    (alert?.querySelector("button") as HTMLButtonElement).click();
    await flush();
    expect(document.querySelector("#alert-region .alert")).toBeNull();

    // Import collision: confirm import path.
    const exportFile = {
      format: "node-graph/project",
      formatVersion: 1,
      exportedAt: "2026-01-01T00:00:00.000Z",
      graph: makeFixtureGraph(id, "Collision Confirm"),
    };
    const colliding = new File([JSON.stringify(exportFile)], "proj.json", { type: "application/json" });
    Object.defineProperty(importInput, "files", { value: [colliding], configurable: true });
    importInput.dispatchEvent(new Event("change"));
    await flush();
    const confirmImport = document.querySelector("#confirm-bar .btn-danger") as HTMLButtonElement;
    expect(confirmImport?.textContent).toContain("Confirm import");
    confirmImport.click();
    await flush();

    // Delete confirm path.
    document.getElementById("delete-project")!.click();
    await flush();
    const confirmDelete = document.querySelector("#confirm-bar .btn-danger") as HTMLButtonElement;
    expect(confirmDelete?.textContent).toContain("Confirm delete");
    confirmDelete.click();
    await flush();
    expect(document.querySelector("#confirm-bar .confirm-bar")).toBeNull();

    vi.doUnmock("./outline");
    vi.doUnmock("./edge-inspector");
  });

  it("shows bootstrap error when init fails (status element present)", async () => {
    vi.resetModules();
    document.body.innerHTML = "";
    const err = new Error("boom");
    vi.doMock("./workspace", async () => {
      const actual = await vi.importActual<typeof import("./workspace")>("./workspace");
      return {
        ...actual,
        createWorkspace: () => {
          const ws = actual.createWorkspace();
          return {
            ...ws,
            init: async () => {
              throw err;
            },
          };
        },
      };
    });
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    await import("./main");
    await flush();
    expect(statusText()).toBe("Error loading project");
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
    vi.doUnmock("./workspace");
  });

  it("handles bootstrap error when status element is missing", async () => {
    vi.resetModules();
    document.body.innerHTML = "";
    const err = new Error("boom");
    vi.doMock("./workspace", async () => {
      const actual = await vi.importActual<typeof import("./workspace")>("./workspace");
      return {
        ...actual,
        createWorkspace: () => {
          const ws = actual.createWorkspace();
          return {
            ...ws,
            init: async () => {
              document.getElementById("project-status")?.remove();
              throw err;
            },
          };
        },
      };
    });
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    await import("./main");
    await flush();
    expect(document.getElementById("project-status")).toBeNull();
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
    vi.doUnmock("./workspace");
  });

  it("covers guarded UI branches for empty select/delete/export and null workspace results", async () => {
    vi.resetModules();
    document.body.innerHTML = "";

    let capturedEdgeInspectorHandlers: Record<string, (...args: unknown[]) => unknown> | null = null;
    let capturedCanvasHandlers: Record<string, (...args: unknown[]) => unknown> | null = null;

    vi.doMock("./edge-inspector", async () => {
      const actual = await vi.importActual<typeof import("./edge-inspector")>("./edge-inspector");
      return {
        ...actual,
        createEdgeInspector: (handlers: unknown) => {
          capturedEdgeInspectorHandlers = handlers as Record<string, (...args: unknown[]) => unknown>;
          return (actual.createEdgeInspector as (...a: unknown[]) => unknown)(handlers);
        },
      };
    });
    vi.doMock("./canvas", async () => {
      const actual = await vi.importActual<typeof import("./canvas")>("./canvas");
      return {
        ...actual,
        createCanvasView: (options: unknown) => {
          capturedCanvasHandlers = options as Record<string, (...args: unknown[]) => unknown>;
          return (actual.createCanvasView as (...a: unknown[]) => unknown)(options);
        },
      };
    });

    const fakeState: Record<string, unknown> = {
      projects: [],
      activeProjectId: null,
      activeGraph: null,
      pendingDeleteId: "missing-id",
      pendingImport: null,
      alert: null,
      canUndo: false,
      canRedo: false,
      canUndoEdges: false,
      canRedoEdges: false,
    };

    const listeners = new Set<(s: unknown) => void>();
    vi.doMock("./workspace", async () => {
      return {
        createWorkspace: () => ({
          subscribe: (cb: (s: unknown) => void) => {
            listeners.add(cb);
            return () => listeners.delete(cb);
          },
          getState: () => fakeState,
          init: async () => {},
          createNode: vi.fn(async () => null),
          createEdge: vi.fn(async () => null),
          updateNode: vi.fn(async () => false),
          updateEdge: vi.fn(async () => false),
          deleteEdge: vi.fn(async () => false),
          reverseEdge: vi.fn(async () => false),
          createEdgeType: vi.fn(async () => null),
          updateEdgeType: vi.fn(async () => false),
          deleteEdgeType: vi.fn(async () => false),
          undoEdgeChange: vi.fn(async () => false),
          redoEdgeChange: vi.fn(async () => false),
          undoNodeChange: vi.fn(async () => false),
          redoNodeChange: vi.fn(async () => false),
          moveNode: vi.fn(async () => false),
          switchProject: vi.fn(async () => {}),
          createProject: vi.fn(async () => {}),
          requestDelete: vi.fn(async () => {}),
          exportActiveProject: vi.fn(async () => null),
          importJsonText: vi.fn(async () => {}),
          dismissAlert: vi.fn(),
          confirmImport: vi.fn(async () => {}),
          cancelImport: vi.fn(),
          confirmDelete: vi.fn(async () => {}),
          cancelDelete: vi.fn(),
        }),
      };
    });

    await import("./main");
    await flush();

    // Rerender with a pendingDeleteId that has no matching project (name fallback).
    for (const cb of listeners) cb(fakeState);
    await flush();
    expect(document.getElementById("confirm-bar")?.textContent).toContain("Delete \"missing-id\"?");

    // select change with empty value (guard branch).
    const select = document.getElementById("project-select") as HTMLSelectElement;
    select.value = "";
    select.dispatchEvent(new Event("change"));
    await flush();

    // delete click with no active project (guard branch).
    const deleteBtn = document.getElementById("delete-project") as HTMLButtonElement;
    deleteBtn.disabled = false;
    deleteBtn.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await flush();

    // export returns null (no download).
    const exportBtn = document.getElementById("export-project") as HTMLButtonElement;
    exportBtn.disabled = false;
    exportBtn.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await flush();

    // createNodeAndSelect when createNode returns null.
    const newNodeBtn = document.getElementById("canvas-new-node") as HTMLButtonElement;
    newNodeBtn.disabled = false;
    newNodeBtn.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await flush();

    // canvas onCreateEdge returns null (no selection update).
    expect(capturedCanvasHandlers).not.toBeNull();
    const canvasHandlers = capturedCanvasHandlers!;
    const created = await canvasHandlers.onCreateEdge({
      sourceId: "n1", targetId: "n2", typeId: "causes", directed: true, properties: {},
    });
    expect(created).toBeNull();

    // canvas onDeleteEdge returns false and selection does not match -> no clear.
    const g = makeFixtureGraph("p1", "World");
    g.edges = [{
      id: "e1", projectId: "p1", sourceId: "p1-n1", targetId: "p1-n1",
      typeId: "causes", directed: true, properties: {},
    }];
    fakeState.activeGraph = g;
    for (const cb of listeners) cb(fakeState);
    await flush();
    const deleted = await canvasHandlers.onDeleteEdge("e1");
    expect(deleted).toBe(false);

    // edge inspector onDeleteEdge wiring (main.ts line 141).
    expect(capturedEdgeInspectorHandlers).not.toBeNull();
    await capturedEdgeInspectorHandlers!.onDeleteEdge("e1");

    vi.doUnmock("./workspace");
    vi.doUnmock("./canvas");
    vi.doUnmock("./edge-inspector");
  });

  it("creates a frame from the canvas toolbar and selects it", async () => {
    vi.resetModules();
    document.body.innerHTML = "";
    await import("./main");
    await flush();

    document.getElementById("new-project")!.click();
    await flush();

    const newFrame = document.getElementById("canvas-new-frame") as HTMLButtonElement;
    expect(newFrame.disabled).toBe(false);
    newFrame.click();
    await flush();

    const frameInspector = document.querySelector<HTMLElement>(".frame-inspector");
    expect(frameInspector?.hidden).toBe(false);
    expect(document.getElementById("frame-name")).not.toBeNull();
  });
});
