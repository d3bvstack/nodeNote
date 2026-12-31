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
import { formatPropertyValue, parsePropertyValue } from "./properties";
import { createEl } from "./dom";

export interface EdgeInspectorSelection {
  kind: "node" | "edge";
  id: string;
}

export interface EdgeInspectorOptions {
  canUndoEdges?: boolean;
  canRedoEdges?: boolean;
}

export interface EdgeInspectorHandlers {
  onSelect?: (selection: EdgeInspectorSelection) => void;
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

export interface EdgeInspector {
  element: HTMLElement;
  sync(
    graph: ProjectGraph | null,
    selection: EdgeInspectorSelection | null,
    options?: EdgeInspectorOptions,
  ): void;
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

export function createEdgeInspector(handlers?: EdgeInspectorHandlers): EdgeInspector {
  let edgeInspectorKey: string | null = null;
  let edgeInspectorEdgeId: string | null = null;
  let edgeDirty = false;
  let edgeEditSeq = 0;
  let edgeCanUndo = false;
  let edgeCanRedo = false;
  let loadedEditTypeId: string | null = null;
  let currentEdgeNodes: GraphNode[] = [];
  let currentEdgeTypes: EdgeTypeDef[] = [];
  let loadedSourceAnchor: EdgeEditFields["sourceAnchor"] = undefined;
  let loadedTargetAnchor: EdgeEditFields["targetAnchor"] = undefined;
  let loadedBend: EdgeEditFields["bend"] = undefined;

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

  function setEdgeFieldValues(
    sourceId: string,
    targetId: string,
    typeId: string,
    directed: boolean,
  ): void {
    edgeSourceSelect.value = sourceId;
    edgeTargetSelect.value = targetId;
    edgeTypeSelect.value = typeId;
    edgeDirectedInput.checked = directed;
  }

  function rememberLoadedGeometry(edge: GraphEdge | null): void {
    loadedSourceAnchor = edge?.sourceAnchor ? { ...edge.sourceAnchor } : undefined;
    loadedTargetAnchor = edge?.targetAnchor ? { ...edge.targetAnchor } : undefined;
    loadedBend = edge?.bend;
  }

  function loadExistingEdgeFields(edge: GraphEdge): void {
    setEdgeFieldValues(edge.sourceId, edge.targetId, edge.typeId, edge.directed);
    reverseEdgeButton.disabled = !edge.directed || edge.sourceId === edge.targetId;
    for (const [key, value] of Object.entries(edge.properties)) {
      appendEdgePropertyRow(key, formatPropertyValue(value));
    }
  }

  function loadEdgeFields(edge: GraphEdge | null, sourceNode: GraphNode | null): void {
    edgePropertiesRows.replaceChildren();
    rememberLoadedGeometry(edge);
    if (edge) {
      loadExistingEdgeFields(edge);
      return;
    }
    const sourceId = sourceNode?.id ?? currentEdgeNodes[0]?.id ?? "";
    const other = currentEdgeNodes.find((node) => node.id !== sourceId);
    const firstType = currentEdgeTypes[0];
    setEdgeFieldValues(
      sourceId,
      other?.id ?? sourceId,
      firstType?.id ?? "",
      firstType?.directedByDefault ?? false,
    );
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
      ...(loadedSourceAnchor ? { sourceAnchor: loadedSourceAnchor } : {}),
      ...(loadedTargetAnchor ? { targetAnchor: loadedTargetAnchor } : {}),
      ...(loadedBend !== undefined ? { bend: loadedBend } : {}),
    };
  }

  createEdgeButton.addEventListener("click", () => {
    const fields = collectEdgeFields();
    const editSeqAtSave = edgeEditSeq;
    void (async () => {
      const result = await handlers?.onCreateEdge?.(fields);
      if (typeof result === "string" && result.length > 0) {
        edgeDirty = edgeEditSeq !== editSeqAtSave;
        handlers?.onSelect?.({ kind: "edge", id: result });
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

  function findSelectedEdgeAndNode(
    graph: ProjectGraph | null,
    selection: EdgeInspectorSelection | null,
  ): { edge: GraphEdge | null; node: GraphNode | null } {
    return {
      edge:
        selection?.kind === "edge"
          ? (graph?.edges.find((candidate) => candidate.id === selection.id) ?? null)
          : null,
      node:
        selection?.kind === "node"
          ? (graph?.nodes.find((candidate) => candidate.id === selection.id) ?? null)
          : null,
    };
  }

  function hideEdgeInspector(): void {
    edgeInspector.hidden = true;
    edgeInspectorKey = null;
    edgeInspectorEdgeId = null;
    edgeDirty = false;
  }

  function syncEdgeActionButtons(edge: GraphEdge | null): void {
    createEdgeButton.hidden = edge !== null;
    saveEdgeButton.hidden = edge === null;
    deleteEdgeButton.hidden = edge === null;
    reverseEdgeButton.hidden = edge === null;
    undoEdgeButton.disabled = !edgeCanUndo || !handlers?.onUndoEdge;
    redoEdgeButton.disabled = !edgeCanRedo || !handlers?.onRedoEdge;
  }

  function sync(
    graph: ProjectGraph | null,
    selection: EdgeInspectorSelection | null,
    options?: EdgeInspectorOptions,
  ): void {
    edgeCanUndo = options?.canUndoEdges ?? false;
    edgeCanRedo = options?.canRedoEdges ?? false;
    currentEdgeNodes = graph?.nodes ?? [];
    currentEdgeTypes = graph?.edgeTypes ?? [];
    const { edge, node } = findSelectedEdgeAndNode(graph, selection);
    if (!graph || (!edge && !node)) {
      hideEdgeInspector();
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
    syncEdgeActionButtons(edge);
  }

  return { element: edgeInspector, sync };
}
