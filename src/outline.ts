import type { GraphEdge, GraphNode, ProjectGraph } from "./contracts";
import type {
  EdgeCreateFields,
  EdgeEditFields,
  EdgeTypeCreateFields,
  EdgeTypeEditFields,
} from "./edges";
import { createEdgeInspector, type EdgeInspector } from "./edge-inspector";
import { createNodeInspector, type NodeInspector } from "./inspector";
import type { NodeEditFields } from "./nodes";
import { createEl } from "./dom";
import { STATUS_LABELS, presetBadgeClass } from "./node-display";

export interface OutlineSelection {
  kind: "node" | "edge" | "frame";
  id: string;
}

export interface OutlineRenderOptions {
  canUndo?: boolean;
  canRedo?: boolean;
  canUndoEdges?: boolean;
  canRedoEdges?: boolean;
}

export interface OutlineHandlers {
  onCreateNode?: () => void;
  onSaveNode?: (
    nodeId: string,
    fields: NodeEditFields,
    confirmedTitles?: readonly string[],
  ) => Promise<boolean> | boolean | void;
  onUndo?: () => void;
  onRedo?: () => void;
  onCreateEdge?: (
    fields: EdgeCreateFields,
  ) => Promise<string | null> | string | null | void;
  onSaveEdge?: (edgeId: string, fields: EdgeEditFields) => Promise<boolean> | boolean | void;
  onDeleteEdge?: (edgeId: string) => Promise<boolean> | boolean | void;
  onReverseEdge?: (edgeId: string) => Promise<boolean> | boolean | void;
  onCreateEdgeType?: (
    fields: EdgeTypeCreateFields,
  ) => Promise<string | null> | string | null | void;
  onSaveEdgeType?: (
    typeId: string,
    fields: EdgeTypeEditFields,
  ) => Promise<boolean> | boolean | void;
  onDeleteEdgeType?: (typeId: string) => Promise<boolean> | boolean | void;
  onUndoEdge?: () => void;
  onRedoEdge?: () => void;
}

export interface OutlineView {
  element: HTMLElement;
  render(
    graph: ProjectGraph | null,
    selection: OutlineSelection | null,
    options?: OutlineRenderOptions,
  ): void;
}



function badge(text: string, className: string): HTMLElement {
  return createEl("span", `badge ${className}`, text);
}

function sectionHeading(title: string, count: number): HTMLElement {
  const header = createEl("div", "outline-header");
  header.append(
    createEl("h2", "outline-heading", title),
    createEl("span", "outline-count", String(count)),
  );
  return header;
}

function row(
  kind: OutlineSelection["kind"],
  id: string,
  title: string,
  meta: HTMLElement[],
  selected: boolean,
): HTMLLIElement {
  const item = createEl("li", undefined, undefined);
  item.setAttribute("role", "presentation");

  const button = createEl("button", "outline-row");
  button.type = "button";
  button.setAttribute("role", "option");
  button.dataset.outlineKind = kind;
  button.dataset.outlineId = id;
  button.setAttribute("aria-selected", String(selected));
  button.append(createEl("span", "outline-row-title", title));

  const metaContainer = createEl("span", "outline-row-meta");
  metaContainer.append(...meta);
  button.append(metaContainer);
  item.append(button);
  return item;
}

function nodeRow(node: GraphNode, selection: OutlineSelection | null): HTMLLIElement {
  const preset = node.presetType ?? "No preset";
  const meta = [
    badge(preset, presetBadgeClass(preset)),
    badge(STATUS_LABELS[node.status], `badge-status-${node.status}`),
    ...node.tags.map((tag) => createEl("span", "outline-tag", tag)),
  ];
  return row("node", node.id, node.title, meta, selection?.kind === "node" && selection.id === node.id);
}

function edgeRow(
  edge: GraphEdge,
  titles: ReadonlyMap<string, string>,
  edgeTypeNames: ReadonlyMap<string, string>,
  selection: OutlineSelection | null,
): HTMLLIElement {
  const source = titles.get(edge.sourceId) ?? edge.sourceId;
  const target = titles.get(edge.targetId) ?? edge.targetId;
  const pair = `${source} ${edge.directed ? "→" : "↔"} ${target}`;
  const meta = [
    badge(edgeTypeNames.get(edge.typeId) ?? edge.typeId, "badge-edge-type"),
    badge(edge.directed ? "directed" : "undirected", "badge-edge-direction"),
  ];
  return row("edge", edge.id, pair, meta, selection?.kind === "edge" && selection.id === edge.id);
}

function frameRow(
  frame: { id: string; name: string; width: number; height: number },
  selection: OutlineSelection | null,
): HTMLLIElement {
  const meta = [badge(`${Math.round(frame.width)}×${Math.round(frame.height)}`, "badge-edge-type")];
  return row("frame", frame.id, frame.name, meta, selection?.kind === "frame" && selection.id === frame.id);
}

function outlineSection(title: string, emptyText: string, rows: HTMLLIElement[]): HTMLElement {
  const section = createEl("div", "outline-section");
  section.append(sectionHeading(title, rows.length));
  if (rows.length === 0) {
    section.append(createEl("p", "outline-empty", emptyText));
    return section;
  }
  const list = createEl("ul", "outline-list");
  list.setAttribute("role", "listbox");
  list.setAttribute("aria-label", title);
  list.append(...rows);
  section.append(list);
  return section;
}


export function createOutlineView(
  onSelect?: (selection: OutlineSelection) => void,
  handlers?: OutlineHandlers,
  options?: { nodeInspector?: NodeInspector; edgeInspector?: EdgeInspector },
): OutlineView {
  const element = createEl("section", "outline");
  element.setAttribute("aria-label", "Outline");

  const newNodeButton = createEl("button", "btn btn-primary outline-new-node", "New Node");
  newNodeButton.type = "button";
  newNodeButton.disabled = true;
  newNodeButton.addEventListener("click", () => handlers?.onCreateNode?.());

  const undoButton = createEl("button", "btn outline-undo", "Undo");
  undoButton.type = "button";
  undoButton.disabled = true;
  undoButton.addEventListener("click", () => handlers?.onUndo?.());

  const redoButton = createEl("button", "btn outline-redo", "Redo");
  redoButton.type = "button";
  redoButton.disabled = true;
  redoButton.addEventListener("click", () => handlers?.onRedo?.());

  const toolbar = createEl("div", "outline-toolbar");
  toolbar.append(newNodeButton, undoButton, redoButton);

  const nodeInspector =
    options?.nodeInspector ??
    createNodeInspector({ onSaveNode: handlers?.onSaveNode });
  const hasExternalNodeInspector = options?.nodeInspector !== undefined;

  const edgeInspector =
    options?.edgeInspector ??
    createEdgeInspector({
      onSelect,
      onCreateEdge: handlers?.onCreateEdge,
      onSaveEdge: handlers?.onSaveEdge,
      onDeleteEdge: handlers?.onDeleteEdge,
      onReverseEdge: handlers?.onReverseEdge,
      onCreateEdgeType: handlers?.onCreateEdgeType,
      onSaveEdgeType: handlers?.onSaveEdgeType,
      onDeleteEdgeType: handlers?.onDeleteEdgeType,
      onUndoEdge: handlers?.onUndoEdge,
      onRedoEdge: handlers?.onRedoEdge,
    });
  const hasExternalEdgeInspector = options?.edgeInspector !== undefined;

  element.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const rowEl = target.closest<HTMLElement>(".outline-row");
    const kind = rowEl?.dataset.outlineKind;
    const id = rowEl?.dataset.outlineId;
    if (!rowEl || (kind !== "node" && kind !== "edge" && kind !== "frame") || !id) return;
    onSelect?.({ kind, id });
  });

  return {
    element,
    render(graph, selection, options) {
      newNodeButton.disabled = !graph || !handlers?.onCreateNode;
      undoButton.disabled = !graph || !options?.canUndo || !handlers?.onUndo;
      redoButton.disabled = !graph || !options?.canRedo || !handlers?.onRedo;

      const nodes = graph?.nodes ?? [];
      const edges = graph?.edges ?? [];
      const frames = graph?.frames ?? [];
      const titles = new Map(nodes.map((node) => [node.id, node.title]));
      const edgeTypeNames = new Map(
        (graph?.edgeTypes ?? []).map((type) => [type.id, type.name]),
      );

      const nodesSection = outlineSection(
        "Nodes",
        "No Nodes yet",
        nodes.map((node) => nodeRow(node, selection)),
      );
      const edgesSection = outlineSection(
        "Edges",
        "No Edges yet",
        edges.map((edge) => edgeRow(edge, titles, edgeTypeNames, selection)),
      );
      const framesSection = outlineSection(
        "Frames",
        "No Frames yet",
        frames.map((frame) => frameRow(frame, selection)),
      );

      if (!hasExternalNodeInspector) {
        nodeInspector.sync(graph, selection?.kind === "node" ? selection.id : null);
      }
      if (!hasExternalEdgeInspector) {
        edgeInspector.sync(
          graph,
          selection?.kind === "node" || selection?.kind === "edge" ? selection : null,
          {
            canUndoEdges: options?.canUndoEdges,
            canRedoEdges: options?.canRedoEdges,
          },
        );
      }
      element.replaceChildren(
        toolbar,
        nodesSection,
        edgesSection,
        framesSection,
        ...(hasExternalNodeInspector ? [] : [nodeInspector.element]),
        ...(hasExternalEdgeInspector ? [] : [edgeInspector.element]),
      );
    },
  };
}
