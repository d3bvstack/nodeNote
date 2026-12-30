import type { GraphNode, ProjectGraph } from "./contracts";
import type {
  EdgeCreateFields,
  EdgeEditFields,
  EdgeTypeCreateFields,
  EdgeTypeEditFields,
} from "./edges";
import { createEdgeInspector, type EdgeInspector } from "./edge-inspector";
import { createNodeInspector, type NodeInspector } from "./inspector";
import type { NodeEditFields } from "./nodes";

export interface OutlineSelection {
  kind: "node" | "edge";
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

const STATUS_LABELS: Record<GraphNode["status"], string> = {
  canon: "Canon",
  draft: "Draft",
  conflict: "Conflict",
};

const PRESET_CLASSES: Record<string, string> = {
  character: "badge-preset-character",
  scene: "badge-preset-scene",
  location: "badge-preset-location",
  event: "badge-preset-event",
  lore: "badge-preset-lore",
  note: "badge-preset-note",
};

function createEl<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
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
    if (!rowEl || (kind !== "node" && kind !== "edge") || !id) return;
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
      const titles = new Map(nodes.map((node) => [node.id, node.title]));
      const edgeTypeNames = new Map(
        (graph?.edgeTypes ?? []).map((type) => [type.id, type.name]),
      );

      const nodesSection = createEl("div", "outline-section");
      nodesSection.append(sectionHeading("Nodes", nodes.length));
      if (nodes.length === 0) {
        nodesSection.append(createEl("p", "outline-empty", "No Nodes yet"));
      } else {
        const list = createEl("ul", "outline-list");
        list.setAttribute("role", "listbox");
        list.setAttribute("aria-label", "Nodes");
        for (const node of nodes) {
          const preset = node.presetType ?? "No preset";
          const presetClass = Object.hasOwn(PRESET_CLASSES, preset)
            ? PRESET_CLASSES[preset]
            : "badge-preset-custom";
          const meta = [
            badge(preset, presetClass),
            badge(STATUS_LABELS[node.status], `badge-status-${node.status}`),
            ...node.tags.map((tag) => createEl("span", "outline-tag", tag)),
          ];
          list.append(
            row(
              "node",
              node.id,
              node.title,
              meta,
              selection?.kind === "node" && selection.id === node.id,
            ),
          );
        }
        nodesSection.append(list);
      }

      const edgesSection = createEl("div", "outline-section");
      edgesSection.append(sectionHeading("Edges", edges.length));
      if (edges.length === 0) {
        edgesSection.append(createEl("p", "outline-empty", "No Edges yet"));
      } else {
        const list = createEl("ul", "outline-list");
        list.setAttribute("role", "listbox");
        list.setAttribute("aria-label", "Edges");
        for (const edge of edges) {
          const source = titles.get(edge.sourceId) ?? edge.sourceId;
          const target = titles.get(edge.targetId) ?? edge.targetId;
          const pair = `${source} ${edge.directed ? "→" : "↔"} ${target}`;
          const meta = [
            badge(edgeTypeNames.get(edge.typeId) ?? edge.typeId, "badge-edge-type"),
            badge(edge.directed ? "directed" : "undirected", "badge-edge-direction"),
          ];
          list.append(
            row(
              "edge",
              edge.id,
              pair,
              meta,
              selection?.kind === "edge" && selection.id === edge.id,
            ),
          );
        }
        edgesSection.append(list);
      }

      if (!hasExternalNodeInspector) {
        nodeInspector.sync(graph, selection?.kind === "node" ? selection.id : null);
      }
      if (!hasExternalEdgeInspector) {
        edgeInspector.sync(graph, selection, {
          canUndoEdges: options?.canUndoEdges,
          canRedoEdges: options?.canRedoEdges,
        });
      }
      element.replaceChildren(
        toolbar,
        nodesSection,
        edgesSection,
        ...(hasExternalNodeInspector ? [] : [nodeInspector.element]),
        ...(hasExternalEdgeInspector ? [] : [edgeInspector.element]),
      );
    },
  };
}
