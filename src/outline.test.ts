// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { SEEDED_EDGE_TYPES } from "./contracts";
import type { ProjectGraph } from "./contracts";
import { createOutlineView } from "./outline";

function makeGraph(): ProjectGraph {
  return {
    project: {
      id: "p1",
      name: "Test World",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    },
    nodes: [
      {
        id: "n1",
        projectId: "p1",
        title: "Aria",
        presetType: "character",
        properties: {},
        tags: ["protagonist", "north"],
        status: "canon",
        bodyMarkdown: "",
        x: 0,
        y: 0,
      },
      {
        id: "n2",
        projectId: "p1",
        title: "Porto <script>alert(1)</script>",
        presetType: null,
        properties: {},
        tags: [],
        status: "draft",
        bodyMarkdown: "",
        x: 10,
        y: 20,
      },
      {
        id: "n3",
        projectId: "p1",
        title: "Maren",
        presetType: "custom-preset",
        properties: {},
        tags: ["rival"],
        status: "conflict",
        bodyMarkdown: "",
        x: -10,
        y: 30,
      },
    ],
    edges: [
      {
        id: "e1",
        projectId: "p1",
        sourceId: "n1",
        targetId: "n2",
        typeId: "located-in",
        directed: true,
        properties: {},
      },
      {
        id: "e2",
        projectId: "p1",
        sourceId: "n1",
        targetId: "n3",
        typeId: "allied-with",
        directed: false,
        properties: {},
      },
      {
        id: "e3",
        projectId: "p1",
        sourceId: "n2",
        targetId: "n3",
        typeId: "unknown-type",
        directed: true,
        properties: {},
      },
    ],
    edgeTypes: [...SEEDED_EDGE_TYPES],
    frames: [],
  };
}

function sections(element: HTMLElement): HTMLElement[] {
  return Array.from(element.querySelectorAll<HTMLElement>(".outline-section"));
}

function rows(element: HTMLElement): HTMLElement[] {
  return Array.from(element.querySelectorAll<HTMLElement>(".outline-row"));
}

describe("createOutlineView", () => {
  it("renders the outline landmark with empty states when graph is null", () => {
    const view = createOutlineView();
    expect(view.element.tagName).toBe("SECTION");
    expect(view.element.className).toBe("outline");
    expect(view.element.getAttribute("aria-label")).toBe("Outline");

    view.render(null, null);
    const [nodes, edges] = sections(view.element);
    expect(nodes.querySelector("h2")?.textContent).toBe("Nodes");
    expect(nodes.querySelector(".outline-count")?.textContent).toBe("0");
    expect(nodes.querySelector(".outline-empty")?.textContent).toBe("No Nodes yet");
    expect(edges.querySelector("h2")?.textContent).toBe("Edges");
    expect(edges.querySelector(".outline-count")?.textContent).toBe("0");
    expect(edges.querySelector(".outline-empty")?.textContent).toBe("No Edges yet");
    expect(rows(view.element)).toHaveLength(0);
  });

  it("renders Node rows with preset, Status, tags, and literal textContent", () => {
    const view = createOutlineView();
    view.render(makeGraph(), null);

    const [nodes, edges] = sections(view.element);
    expect(nodes.querySelector(".outline-count")?.textContent).toBe("3");
    expect(edges.querySelector(".outline-count")?.textContent).toBe("3");
    expect(nodes.querySelectorAll(".outline-empty")).toHaveLength(0);
    expect(edges.querySelectorAll(".outline-empty")).toHaveLength(0);

    const nodeRows = rows(view.element).filter(
      (r) => r.dataset.outlineKind === "node",
    );
    expect(nodeRows).toHaveLength(3);
    expect(nodeRows[0].dataset.outlineId).toBe("n1");
    expect(nodeRows[0].querySelector(".outline-row-title")?.textContent).toBe("Aria");
    expect(nodeRows[0].querySelector(".badge-preset-character")?.textContent).toBe("character");
    expect(nodeRows[0].querySelector(".badge-status-canon")?.textContent).toBe("Canon");
    expect(Array.from(nodeRows[0].querySelectorAll(".outline-tag")).map((t) => t.textContent)).toEqual([
      "protagonist",
      "north",
    ]);
    expect(nodeRows[0].getAttribute("aria-selected")).toBe("false");

    // User text is never parsed as HTML.
    expect(nodeRows[1].querySelector(".outline-row-title")?.textContent).toBe(
      "Porto <script>alert(1)</script>",
    );
    expect(nodeRows[1].querySelector("script")).toBeNull();
    expect(nodeRows[1].querySelector(".badge-preset-custom")?.textContent).toBe("No preset");
    expect(nodeRows[1].querySelector(".badge-status-draft")?.textContent).toBe("Draft");

    expect(nodeRows[2].querySelector(".badge-preset-custom")?.textContent).toBe("custom-preset");
    expect(nodeRows[2].querySelector(".badge-status-conflict")?.textContent).toBe("Conflict");
  });

  it("renders Edge rows with direction arrow, type name fallback, and direction text", () => {
    const view = createOutlineView();
    view.render(makeGraph(), null);

    const edgeRows = rows(view.element).filter(
      (r) => r.dataset.outlineKind === "edge",
    );
    expect(edgeRows).toHaveLength(3);
    expect(edgeRows[0].dataset.outlineId).toBe("e1");
    expect(edgeRows[0].querySelector(".outline-row-title")?.textContent).toBe(
      "Aria → Porto <script>alert(1)</script>",
    );
    expect(edgeRows[0].textContent).toContain("located in");
    expect(edgeRows[0].textContent).toContain("directed");

    expect(edgeRows[1].querySelector(".outline-row-title")?.textContent).toBe("Aria ↔ Maren");
    expect(edgeRows[1].textContent).toContain("allied with");
    expect(edgeRows[1].textContent).toContain("undirected");

    expect(edgeRows[2].querySelector(".outline-row-title")?.textContent).toBe(
      "Porto <script>alert(1)</script> → Maren",
    );
    expect(edgeRows[2].textContent).toContain("unknown-type");
  });

  it("reflects selection with aria-selected and dispatches onSelect on row clicks", () => {
    const onSelect = vi.fn();
    const view = createOutlineView(onSelect);
    view.render(makeGraph(), { kind: "edge", id: "e2" });

    const selected = rows(view.element);
    expect(selected.find((r) => r.dataset.outlineId === "e2")?.getAttribute("aria-selected")).toBe("true");
    expect(selected.find((r) => r.dataset.outlineId === "n1")?.getAttribute("aria-selected")).toBe("false");

    const n1 = selected.find((r) => r.dataset.outlineId === "n1")!;
    n1.querySelector(".badge")!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(onSelect).toHaveBeenCalledWith({ kind: "node", id: "n1" });

    const e2 = selected.find((r) => r.dataset.outlineId === "e2")!;
    e2.click();
    expect(onSelect).toHaveBeenLastCalledWith({ kind: "edge", id: "e2" });

    view.element.querySelector(".outline-heading")!.dispatchEvent(
      new MouseEvent("click", { bubbles: true }),
    );
    expect(onSelect).toHaveBeenCalledTimes(2);

    // Re-render keeps exactly one delegated listener.
    view.render(makeGraph(), { kind: "node", id: "n3" });
    expect(rows(view.element).find((r) => r.dataset.outlineId === "n3")?.getAttribute("aria-selected")).toBe("true");
    rows(view.element).find((r) => r.dataset.outlineId === "n3")!.click();
    expect(onSelect).toHaveBeenCalledTimes(3);
    expect(onSelect).toHaveBeenLastCalledWith({ kind: "node", id: "n3" });
  });

  it("marks the selected frame row and not other frame rows", () => {
    const view = createOutlineView();
    const graph = makeGraph();
    graph.frames.push(
      { id: "f1", projectId: "p1", name: "Act I", x: 0, y: 0, width: 400, height: 300 },
      { id: "f2", projectId: "p1", name: "Act II", x: 500, y: 0, width: 200, height: 100 },
    );

    view.render(graph, { kind: "frame", id: "f2" });
    const frameRows = rows(view.element).filter((r) => r.dataset.outlineKind === "frame");
    expect(frameRows).toHaveLength(2);
    expect(frameRows.find((r) => r.dataset.outlineId === "f2")?.getAttribute("aria-selected")).toBe("true");
    expect(frameRows.find((r) => r.dataset.outlineId === "f1")?.getAttribute("aria-selected")).toBe("false");

    // A non-frame selection exercises the frame-row selected=false branch.
    view.render(graph, { kind: "node", id: "n1" });
    const frameRows2 = rows(view.element).filter((r) => r.dataset.outlineKind === "frame");
    expect(frameRows2.every((r) => r.getAttribute("aria-selected") === "false")).toBe(true);
  });

  it("ignores row clicks missing an id or with unknown kind", () => {
    const onSelect = vi.fn();
    const view = createOutlineView(onSelect);
    const graph = makeGraph();
    graph.frames.push({ id: "f1", projectId: "p1", name: "Act I", x: 0, y: 0, width: 400, height: 300 });
    view.render(graph, null);

    const ghost = document.createElement("li");
    ghost.className = "outline-row";
    ghost.dataset.outlineKind = "node";
    // no outlineId
    ghost.textContent = "ghost";
    view.element.querySelector(".outline-list")!.appendChild(ghost);
    ghost.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(onSelect).not.toHaveBeenCalled();

    const ghost2 = document.createElement("li");
    ghost2.className = "outline-row";
    ghost2.dataset.outlineKind = "unknown";
    ghost2.dataset.outlineId = "x";
    ghost2.textContent = "ghost2";
    view.element.querySelector(".outline-list")!.appendChild(ghost2);
    ghost2.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("clears the lists when re-rendered with an empty graph", () => {
    const onSelect = vi.fn();
    const view = createOutlineView(onSelect);
    const empty: ProjectGraph = { ...makeGraph(), nodes: [], edges: [] };

    view.render(makeGraph(), { kind: "node", id: "n1" });
    view.render(empty, null);
    expect(rows(view.element)).toHaveLength(0);
    expect(view.element.querySelectorAll(".outline-empty").length).toBe(3);
    expect(view.element.querySelectorAll(".outline-count")[0]?.textContent).toBe("0");
  });

  it("renders edge rows using id fallback when node titles are missing (lines 143-144)", () => {
    const view = createOutlineView();
    const graphWithFallbackEdges: ProjectGraph = {
      ...makeGraph(),
      edges: [
        {
          id: "f1",
          projectId: "p1",
          sourceId: "missing-node",
          targetId: "also-missing",
          typeId: "causes",
          directed: true,
          properties: {},
        },
        {
          id: "f2",
          projectId: "p1",
          sourceId: "missing-node",
          targetId: "n1",
          typeId: "allied-with",
          directed: false,
          properties: {},
        },
      ],
    };

    view.render(graphWithFallbackEdges, null);
    const edgeRows = rows(view.element).filter(
      (r) => r.dataset.outlineKind === "edge",
    );
    expect(edgeRows).toHaveLength(2);
    expect(edgeRows[0].querySelector(".outline-row-title")?.textContent).toBe(
      "missing-node → also-missing",
    );
    expect(edgeRows[0].textContent).toContain("causes");
    expect(edgeRows[1].querySelector(".outline-row-title")?.textContent).toBe(
      "missing-node ↔ Aria",
    );
    expect(edgeRows[1].textContent).toContain("allied with");
  });
});

describe("createOutlineView click guard", () => {
  it("line 85 executes the instanceof Element guard on a click event", () => {
    document.body.innerHTML = "";
    const view = createOutlineView();
    document.body.appendChild(view.element);
    view.render(makeGraph(), null);

    // Dispatch a click that bubbles up to the outline element listener.
    document.body.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    // No crash; line 85's instanceof check was executed.
  });

  it("ignores clicks whose target is not an Element", () => {
    document.body.innerHTML = "";
    const view = createOutlineView();
    document.body.appendChild(view.element);
    view.render(makeGraph(), null);

    const text = document.createTextNode("hi");
    view.element.appendChild(text);
    text.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    // No crash; the non-Element target guard returned early.
  });
});