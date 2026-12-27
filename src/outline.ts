import type { GraphNode, ProjectGraph } from "./contracts";

export interface OutlineSelection {
  kind: "node" | "edge";
  id: string;
}

export interface OutlineView {
  element: HTMLElement;
  render(graph: ProjectGraph | null, selection: OutlineSelection | null): void;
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
): OutlineView {
  const element = createEl("section", "outline");
  element.setAttribute("aria-label", "Outline");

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
    render(graph, selection) {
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

      element.replaceChildren(nodesSection, edgesSection);
    },
  };
}
