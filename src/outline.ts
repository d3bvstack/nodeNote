import type {
  EdgeTypeDef,
  GraphEdge,
  GraphNode,
  ProjectGraph,
} from "./contracts";
import type {
  EdgeCreateFields,
  EdgeEditFields,
  EdgeTypeCreateFields,
  EdgeTypeEditFields,
} from "./edges";
import { createNodeInspector, type NodeInspector } from "./inspector";
import {
  formatPropertyValue,
  parsePropertyValue,
  type NodeEditFields,
} from "./nodes";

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

function field(
  labelText: string,
  id: string,
  control: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement,
): HTMLDivElement {
  control.id = id;
  control.className = "node-input";
  const label = createEl("label", "node-field-label", labelText);
  label.htmlFor = id;
  const wrapper = createEl("div", "node-field");
  wrapper.append(label, control);
  return wrapper;
}

export function createOutlineView(
  onSelect?: (selection: OutlineSelection) => void,
  handlers?: OutlineHandlers,
  options?: { nodeInspector?: NodeInspector },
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

  // --- Edge inspector -------------------------------------------------------
  // Shown for a selected Node (create an Edge from it) or a selected Edge
  // (edit/delete/reverse it). Custom Edge types are managed in the same
  // panel. Mirrors the Node inspector's explicit-save + dirty tracking.
  let edgeInspectorKey: string | null = null;
  let edgeInspectorEdgeId: string | null = null;
  let edgeDirty = false;
  let edgeEditSeq = 0;
  let edgeCanUndo = false;
  let edgeCanRedo = false;
  let loadedEditTypeId: string | null = null;
  let currentEdgeNodes: GraphNode[] = [];
  let currentEdgeTypes: EdgeTypeDef[] = [];

  function markEdgeDirty(): void {
    edgeDirty = true;
    edgeEditSeq += 1;
  }

  const edgeInspector = createEl("section", "edge-inspector");
  edgeInspector.setAttribute("role", "complementary");
  edgeInspector.setAttribute("aria-label", "Edge inspector");
  edgeInspector.hidden = true;

  function checkboxField(
    labelText: string,
    id: string,
    control: HTMLInputElement,
  ): HTMLDivElement {
    control.id = id;
    control.className = "edge-directed-input";
    const label = createEl("label", "node-field-label edge-field-label", labelText);
    label.htmlFor = id;
    const wrapper = createEl("div", "node-field edge-field");
    wrapper.append(label, control);
    return wrapper;
  }

  const edgeSourceSelect = createEl("select");
  const edgeTargetSelect = createEl("select");
  const edgeTypeSelect = createEl("select");
  const edgeDirectedInput = createEl("input");
  edgeDirectedInput.type = "checkbox";

  // Changing the type resets Directed to the new type's default; the author
  // can still override it afterwards.
  edgeTypeSelect.addEventListener("change", () => {
    const type = currentEdgeTypes.find((candidate) => candidate.id === edgeTypeSelect.value);
    if (type) edgeDirectedInput.checked = type.directedByDefault;
  });

  const edgePropertiesRows = createEl("div", "node-properties-rows edge-properties-rows");

  function appendEdgePropertyRow(key: string, value: string): void {
    const keyInput = createEl("input", "node-input property-key");
    keyInput.type = "text";
    keyInput.value = key;
    keyInput.setAttribute("aria-label", "Edge property key");
    const valueInput = createEl("input", "node-input property-value");
    valueInput.type = "text";
    valueInput.value = value;
    valueInput.setAttribute("aria-label", "Edge property value");
    const removeButton = createEl("button", "btn btn-ghost edge-property-remove", "Remove");
    removeButton.type = "button";
    removeButton.addEventListener("click", () => {
      removeButton.closest<HTMLElement>(".property-row")?.remove();
      markEdgeDirty();
    });
    const propertyRow = createEl("div", "property-row edge-property-row");
    propertyRow.append(keyInput, valueInput, removeButton);
    edgePropertiesRows.append(propertyRow);
  }

  const addEdgePropertyButton = createEl("button", "btn outline-add-edge-property", "Add property");
  addEdgePropertyButton.type = "button";
  addEdgePropertyButton.addEventListener("click", () => {
    appendEdgePropertyRow("", "");
    markEdgeDirty();
  });

  const createEdgeButton = createEl("button", "btn btn-primary outline-create-edge", "Add edge");
  createEdgeButton.type = "button";
  const saveEdgeButton = createEl("button", "btn btn-primary outline-save-edge", "Save edge");
  saveEdgeButton.type = "button";
  const deleteEdgeButton = createEl("button", "btn btn-danger outline-delete-edge", "Delete edge");
  deleteEdgeButton.type = "button";
  const reverseEdgeButton = createEl("button", "btn outline-reverse-edge", "Reverse direction");
  reverseEdgeButton.type = "button";
  const undoEdgeButton = createEl("button", "btn outline-undo-edge", "Undo edge change");
  undoEdgeButton.type = "button";
  undoEdgeButton.addEventListener("click", () => handlers?.onUndoEdge?.());
  const redoEdgeButton = createEl("button", "btn outline-redo-edge", "Redo edge change");
  redoEdgeButton.type = "button";
  redoEdgeButton.addEventListener("click", () => handlers?.onRedoEdge?.());

  const edgeActions = createEl("div", "edge-inspector-actions");
  edgeActions.append(
    createEdgeButton,
    saveEdgeButton,
    deleteEdgeButton,
    reverseEdgeButton,
    undoEdgeButton,
    redoEdgeButton,
  );

  const edgePropertiesField = createEl("div", "node-field");
  edgePropertiesField.append(
    createEl("span", "node-field-label", "Properties"),
    edgePropertiesRows,
    addEdgePropertyButton,
  );

  // Custom Edge type create form.
  const newEdgeTypeNameInput = createEl("input");
  newEdgeTypeNameInput.type = "text";
  newEdgeTypeNameInput.placeholder = "Custom type name";
  const newEdgeTypeDirectedInput = createEl("input");
  newEdgeTypeDirectedInput.type = "checkbox";
  const createEdgeTypeButton = createEl("button", "btn outline-create-edge-type", "Add edge type");
  createEdgeTypeButton.type = "button";
  createEdgeTypeButton.addEventListener("click", () => {
    void (async () => {
      const result = await handlers?.onCreateEdgeType?.({
        name: newEdgeTypeNameInput.value,
        directedByDefault: newEdgeTypeDirectedInput.checked,
      });
      if (result) {
        newEdgeTypeNameInput.value = "";
        newEdgeTypeDirectedInput.checked = false;
      }
    })();
  });

  // Custom Edge type edit/delete controls (custom types only; builtins are
  // immutable and never offered here).
  const editEdgeTypeSelect = createEl("select");
  const editEdgeTypeNameInput = createEl("input");
  editEdgeTypeNameInput.type = "text";
  const editEdgeTypeDirectedInput = createEl("input");
  editEdgeTypeDirectedInput.type = "checkbox";
  editEdgeTypeSelect.addEventListener("change", () => {
    loadedEditTypeId = editEdgeTypeSelect.value || null;
    loadCustomTypeIntoEditFields();
  });
  const saveEdgeTypeButton = createEl("button", "btn outline-save-edge-type", "Save edge type");
  saveEdgeTypeButton.type = "button";
  saveEdgeTypeButton.addEventListener("click", () => {
    const typeId = editEdgeTypeSelect.value;
    if (!typeId) return;
    void handlers?.onSaveEdgeType?.(typeId, {
      name: editEdgeTypeNameInput.value,
      directedByDefault: editEdgeTypeDirectedInput.checked,
    });
  });
  const deleteEdgeTypeButton = createEl("button", "btn btn-danger outline-delete-edge-type", "Delete edge type");
  deleteEdgeTypeButton.type = "button";
  deleteEdgeTypeButton.addEventListener("click", () => {
    const typeId = editEdgeTypeSelect.value;
    if (!typeId) return;
    void handlers?.onDeleteEdgeType?.(typeId);
  });

  const edgeTypeActions = createEl("div", "edge-inspector-actions");
  edgeTypeActions.append(saveEdgeTypeButton, deleteEdgeTypeButton);

  edgeInspector.append(
    createEl("h3", "node-inspector-heading edge-inspector-heading", "Edge inspector"),
    field("Source Node", "edge-source", edgeSourceSelect),
    field("Target Node", "edge-target", edgeTargetSelect),
    field("Edge type", "edge-type", edgeTypeSelect),
    checkboxField("Directed", "edge-directed", edgeDirectedInput),
    edgePropertiesField,
    edgeActions,
    createEl("h4", "edge-types-heading", "Custom Edge types"),
    field("New type name", "edge-type-name", newEdgeTypeNameInput),
    checkboxField("New type directed by default", "edge-type-directed-default", newEdgeTypeDirectedInput),
    createEdgeTypeButton,
    field("Custom type to edit", "edge-type-edit-select", editEdgeTypeSelect),
    field("Custom type name", "edge-type-edit-name", editEdgeTypeNameInput),
    checkboxField("Directed by default", "edge-type-edit-directed", editEdgeTypeDirectedInput),
    edgeTypeActions,
  );

  edgeInspector.addEventListener("input", () => {
    markEdgeDirty();
  });
  edgeInspector.addEventListener("change", () => {
    markEdgeDirty();
  });

  function refreshSelectOptions(
    select: HTMLSelectElement,
    options: Array<{ value: string; label: string }>,
  ): void {
    const current = select.value;
    select.replaceChildren();
    for (const option of options) {
      const el = createEl("option", undefined, option.label);
      el.value = option.value;
      select.append(el);
    }
    if (options.some((option) => option.value === current)) {
      select.value = current;
    } else {
      select.value = options[0]?.value ?? "";
    }
  }

  function refreshEdgeSelects(): void {
    const nodeOptions = currentEdgeNodes.map((node) => ({ value: node.id, label: node.title }));
    refreshSelectOptions(edgeSourceSelect, nodeOptions);
    refreshSelectOptions(edgeTargetSelect, nodeOptions);
    refreshSelectOptions(
      edgeTypeSelect,
      currentEdgeTypes.map((type) => ({ value: type.id, label: type.name })),
    );
    const customTypes = currentEdgeTypes.filter((type) => !type.builtin);
    refreshSelectOptions(
      editEdgeTypeSelect,
      customTypes.map((type) => ({ value: type.id, label: type.name })),
    );
    if (loadedEditTypeId !== editEdgeTypeSelect.value) {
      loadedEditTypeId = editEdgeTypeSelect.value || null;
      loadCustomTypeIntoEditFields();
    }
    const hasCustom = customTypes.length > 0;
    editEdgeTypeSelect.disabled = !hasCustom;
    editEdgeTypeNameInput.disabled = !hasCustom;
    editEdgeTypeDirectedInput.disabled = !hasCustom;
    saveEdgeTypeButton.disabled = !hasCustom;
    deleteEdgeTypeButton.disabled = !hasCustom;
  }

  function loadCustomTypeIntoEditFields(): void {
    const type = currentEdgeTypes.find((candidate) => candidate.id === editEdgeTypeSelect.value);
    editEdgeTypeNameInput.value = type?.name ?? "";
    editEdgeTypeDirectedInput.checked = type?.directedByDefault ?? false;
  }

  function loadEdgeFields(edge: GraphEdge | null, sourceNode: GraphNode | null): void {
    edgePropertiesRows.replaceChildren();
    if (edge) {
      edgeSourceSelect.value = edge.sourceId;
      edgeTargetSelect.value = edge.targetId;
      edgeTypeSelect.value = edge.typeId;
      edgeDirectedInput.checked = edge.directed;
      reverseEdgeButton.disabled = !edge.directed || edge.sourceId === edge.targetId;
      for (const [key, value] of Object.entries(edge.properties)) {
        appendEdgePropertyRow(key, formatPropertyValue(value));
      }
      return;
    }
    const sourceId = sourceNode?.id ?? currentEdgeNodes[0]?.id ?? "";
    const other = currentEdgeNodes.find((node) => node.id !== sourceId);
    edgeSourceSelect.value = sourceId;
    edgeTargetSelect.value = other?.id ?? sourceId;
    const firstType = currentEdgeTypes[0];
    edgeTypeSelect.value = firstType?.id ?? "";
    edgeDirectedInput.checked = firstType?.directedByDefault ?? false;
  }

  function collectEdgeFields(): EdgeEditFields {
    const properties: EdgeEditFields["properties"] = {};
    for (const propertyRow of edgePropertiesRows.querySelectorAll<HTMLElement>(".property-row")) {
      const key = propertyRow.querySelector<HTMLInputElement>(".property-key")?.value.trim() ?? "";
      if (key.length === 0) continue;
      const rawValue = propertyRow.querySelector<HTMLInputElement>(".property-value")?.value ?? "";
      properties[key] = parsePropertyValue(rawValue);
    }
    return {
      sourceId: edgeSourceSelect.value,
      targetId: edgeTargetSelect.value,
      typeId: edgeTypeSelect.value,
      directed: edgeDirectedInput.checked,
      properties,
    };
  }

  createEdgeButton.addEventListener("click", () => {
    const fields = collectEdgeFields();
    const editSeqAtSave = edgeEditSeq;
    void (async () => {
      const result = await handlers?.onCreateEdge?.(fields);
      if (typeof result === "string" && result.length > 0) {
        edgeDirty = edgeEditSeq !== editSeqAtSave;
        onSelect?.({ kind: "edge", id: result });
      } else {
        edgeDirty = result === null ? true : edgeEditSeq !== editSeqAtSave;
      }
    })();
  });

  saveEdgeButton.addEventListener("click", () => {
    if (edgeInspectorEdgeId === null) return;
    const edgeId = edgeInspectorEdgeId;
    const fields = collectEdgeFields();
    const editSeqAtSave = edgeEditSeq;
    void (async () => {
      const result = await handlers?.onSaveEdge?.(edgeId, fields);
      edgeDirty = result === false || edgeEditSeq !== editSeqAtSave;
    })();
  });

  deleteEdgeButton.addEventListener("click", () => {
    if (edgeInspectorEdgeId === null) return;
    void handlers?.onDeleteEdge?.(edgeInspectorEdgeId);
  });

  reverseEdgeButton.addEventListener("click", () => {
    if (edgeInspectorEdgeId === null) return;
    void handlers?.onReverseEdge?.(edgeInspectorEdgeId);
  });

  function syncEdgeInspector(graph: ProjectGraph | null, selection: OutlineSelection | null): void {
    currentEdgeNodes = graph?.nodes ?? [];
    currentEdgeTypes = graph?.edgeTypes ?? [];
    const edge =
      selection?.kind === "edge"
        ? (graph?.edges.find((candidate) => candidate.id === selection.id) ?? null)
        : null;
    const node =
      selection?.kind === "node"
        ? (graph?.nodes.find((candidate) => candidate.id === selection.id) ?? null)
        : null;
    if (!graph || (!edge && !node)) {
      edgeInspector.hidden = true;
      edgeInspectorKey = null;
      edgeInspectorEdgeId = null;
      edgeDirty = false;
      return;
    }
    edgeInspector.hidden = false;
    refreshEdgeSelects();
    const key = edge ? `edge:${edge.id}` : `create:${node!.id}`;
    if (edgeInspectorKey !== key || !edgeDirty) {
      loadEdgeFields(edge, node);
      edgeDirty = false;
    }
    edgeInspectorKey = key;
    edgeInspectorEdgeId = edge?.id ?? null;
    createEdgeButton.hidden = edge !== null;
    saveEdgeButton.hidden = edge === null;
    deleteEdgeButton.hidden = edge === null;
    reverseEdgeButton.hidden = edge === null;
    undoEdgeButton.disabled = !edgeCanUndo || !handlers?.onUndoEdge;
    redoEdgeButton.disabled = !edgeCanRedo || !handlers?.onRedoEdge;
  }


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

      edgeCanUndo = options?.canUndoEdges ?? false;
      edgeCanRedo = options?.canRedoEdges ?? false;
      if (!hasExternalNodeInspector) {
        nodeInspector.sync(graph, selection?.kind === "node" ? selection.id : null);
      }
      syncEdgeInspector(graph, selection);
      element.replaceChildren(
        toolbar,
        nodesSection,
        edgesSection,
        ...(hasExternalNodeInspector ? [] : [nodeInspector.element]),
        edgeInspector,
      );
    },
  };
}
