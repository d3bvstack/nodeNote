import type {
  EdgeTypeDef,
  GraphEdge,
  GraphNode,
  NodeStatus,
  ProjectGraph,
} from "./contracts";
import type {
  EdgeCreateFields,
  EdgeEditFields,
  EdgeTypeCreateFields,
  EdgeTypeEditFields,
} from "./edges";
import {
  formatPropertyValue,
  NODE_PRESET_TYPES,
  PRESET_SEED_PROPERTIES,
  parsePropertyValue,
  parseTagsInput,
  type NodeEditFields,
} from "./nodes";
import { extractWikiLinkTitles } from "./wiki-links";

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

const STATUS_VALUES: NodeStatus[] = ["canon", "draft", "conflict"];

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

  let inspectorNodeId: string | null = null;
  let inspectorDirty = false;
  let inspectorEditSeq = 0;
  let activeSeedPreset: string | null = null;
  let currentGraph: ProjectGraph | null = null;

  function markInspectorDirty(): void {
    inspectorDirty = true;
    inspectorEditSeq += 1;
    dismissWikiConfirmation();
  }

  const inspector = createEl("section", "node-inspector");
  inspector.setAttribute("role", "complementary");
  inspector.setAttribute("aria-label", "Node inspector");
  inspector.hidden = true;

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

  const titleInput = createEl("input");
  titleInput.type = "text";

  const presetSelect = createEl("select");

  const customPresetInput = createEl("input");
  customPresetInput.type = "text";
  customPresetInput.placeholder = "Custom preset label";

  // Latest preset choice wins: changing one control clears the other so a
  // stale value in the untouched control cannot override the author's pick.
  presetSelect.addEventListener("change", () => {
    customPresetInput.value = "";
    seedRowsForPreset(presetSelect.value || null);
  });
  customPresetInput.addEventListener("input", () => {
    presetSelect.value = "";
    const typed = customPresetInput.value.trim() || null;
    // Only react live when the typed value is a known seeded preset or cleared;
    // arbitrary partial typing should not prune existing auto-seeded rows.
    if (typed === null || Object.hasOwn(PRESET_SEED_PROPERTIES, typed)) {
      seedRowsForPreset(typed);
    }
  });
  customPresetInput.addEventListener("change", () => {
    presetSelect.value = "";
    seedRowsForPreset(customPresetInput.value.trim() || null);
  });

  const statusSelect = createEl("select");
  for (const status of STATUS_VALUES) {
    const option = createEl("option", undefined, STATUS_LABELS[status]);
    option.value = status;
    statusSelect.append(option);
  }

  const tagsInput = createEl("input");
  tagsInput.type = "text";
  tagsInput.placeholder = "tag-one, tag-two";

  const propertiesRows = createEl("div", "node-properties-rows");

  const addPropertyButton = createEl("button", "btn outline-add-property", "Add property");
  addPropertyButton.type = "button";

  const bodyInput = createEl("textarea");
  bodyInput.rows = 6;

  const saveButton = createEl("button", "btn btn-primary outline-save-node", "Save node");
  saveButton.type = "button";

  const wikiConfirm = createEl("div", "confirm-bar node-wiki-confirm");
  wikiConfirm.hidden = true;
  const wikiConfirmText = createEl("span", "node-wiki-confirm-text");
  const wikiConfirmSave = createEl(
    "button",
    "btn btn-primary node-wiki-confirm-save",
    "Create Nodes and save",
  );
  wikiConfirmSave.type = "button";
  const wikiConfirmCancel = createEl("button", "btn node-wiki-confirm-cancel", "Cancel");
  wikiConfirmCancel.type = "button";
  wikiConfirm.append(wikiConfirmText, wikiConfirmSave, wikiConfirmCancel);

  interface WikiConfirmation {
    nodeId: string;
    editSeq: number;
    fields: NodeEditFields;
    titles: string[];
  }
  let wikiConfirmation: WikiConfirmation | null = null;

  function dismissWikiConfirmation(): void {
    wikiConfirmation = null;
    wikiConfirm.hidden = true;
    wikiConfirmText.textContent = "";
  }

  function unresolvedWikiLinkTitles(bodyMarkdown: string): string[] {
    const existing = new Set((currentGraph?.nodes ?? []).map((node) => node.title.trim()));
    return extractWikiLinkTitles(bodyMarkdown).filter((title) => !existing.has(title));
  }

  function saveNodeFields(
    nodeId: string,
    fields: NodeEditFields,
    confirmedTitles?: readonly string[],
  ): void {
    const editSeqAtSave = inspectorEditSeq;
    void (async () => {
      const result = confirmedTitles
        ? await handlers?.onSaveNode?.(nodeId, fields, confirmedTitles)
        : await handlers?.onSaveNode?.(nodeId, fields);
      if (result !== false && inspectorEditSeq === editSeqAtSave) {
        inspectorDirty = false;
      } else {
        inspectorDirty = true;
      }
    })();
  }

  function appendPropertyRow(key: string, value: string, seededBy: string | null = null): void {
    const keyInput = createEl("input", "node-input property-key");
    keyInput.type = "text";
    keyInput.value = key;
    keyInput.setAttribute("aria-label", "Property key");
    const valueInput = createEl("input", "node-input property-value");
    valueInput.type = "text";
    valueInput.value = value;
    valueInput.setAttribute("aria-label", "Property value");
    const removeButton = createEl("button", "btn btn-ghost property-remove", "Remove");
    removeButton.type = "button";
    removeButton.addEventListener("click", () => {
      propertyRowOf(removeButton)?.remove();
      markInspectorDirty();
    });
    const propertyRow = createEl("div", "property-row");
    if (seededBy) propertyRow.dataset.seededBy = seededBy;
    propertyRow.append(keyInput, valueInput, removeButton);
    propertiesRows.append(propertyRow);
  }

  function propertyRowOf(from: HTMLElement): HTMLElement | null {
    return from.closest<HTMLElement>(".property-row");
  }

  function currentSeedKeys(presetType: string | null): readonly string[] {
    if (!presetType) return [];
    return PRESET_SEED_PROPERTIES[presetType] ?? [];
  }

  function pruneAutoSeededRows(oldPreset: string | null, newPreset: string | null): void {
    const newSeeds = new Set(currentSeedKeys(newPreset));
    let removed = false;
    for (const row of Array.from(propertiesRows.querySelectorAll<HTMLElement>(".property-row"))) {
      const key = row.querySelector<HTMLInputElement>(".property-key")?.value.trim() ?? "";
      const value = row.querySelector<HTMLInputElement>(".property-value")?.value ?? "";
      const seededBy = row.dataset.seededBy;
      const isManual = seededBy === "manual";
      const oldSeeds = new Set(currentSeedKeys(oldPreset));
      const wasAutoForOld = isManual
        ? false
        : seededBy
          ? seededBy === oldPreset
          : (oldPreset !== null && value === "" && oldSeeds.has(key));
      if (wasAutoForOld && value === "" && !newSeeds.has(key) && (seededBy === oldPreset || oldSeeds.has(key))) {
        row.remove();
        removed = true;
      } else if (!isManual && seededBy && seededBy === oldPreset && newSeeds.has(key)) {
        row.dataset.seededBy = newPreset ?? "";
        if (!newPreset) delete row.dataset.seededBy;
      }
    }
    if (removed) markInspectorDirty();
  }

  function seedRowsForPreset(presetType: string | null, oldPreset: string | null = activeSeedPreset): void {
    pruneAutoSeededRows(oldPreset, presetType);
    activeSeedPreset = presetType;
    if (!presetType) return;
    const seeds = PRESET_SEED_PROPERTIES[presetType];
    if (!seeds) return;
    const existingKeys = new Set(
      Array.from(
        propertiesRows.querySelectorAll<HTMLInputElement>(".property-key"),
      ).map((input) => input.value.trim()),
    );
    let added = false;
    for (const key of seeds) {
      if (!existingKeys.has(key)) {
        appendPropertyRow(key, "", presetType);
        added = true;
      }
    }
    if (added) markInspectorDirty();
  }

  addPropertyButton.addEventListener("click", () => {
    appendPropertyRow("", "", "manual");
    markInspectorDirty();
  });

  const propertiesField = createEl("div", "node-field");
  propertiesField.append(
    createEl("span", "node-field-label", "Properties"),
    propertiesRows,
    addPropertyButton,
    createEl(
      "p",
      "node-properties-hint",
      "Values save as JSON when they parse as JSON (numbers, true, \"quoted\", arrays, objects); other text stays a plain string.",
    ),
  );

  inspector.append(
    createEl("h3", "node-inspector-heading", "Node inspector"),
    field("Title", "node-title", titleInput),
    field("Preset", "node-preset", presetSelect),
    field("Custom preset", "node-custom-preset", customPresetInput),
    field("Status", "node-status", statusSelect),
    field("Tags (comma-separated)", "node-tags", tagsInput),
    propertiesField,
    field("Markdown body", "node-body", bodyInput),
    saveButton,
    wikiConfirm,
  );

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

  inspector.addEventListener("input", () => {
    markInspectorDirty();
  });
  inspector.addEventListener("change", () => {
    markInspectorDirty();
  });

  function rebuildPresetOptions(presetType: string | null): void {
    const none = createEl("option", undefined, "No preset");
    none.value = "";
    presetSelect.replaceChildren(none);
    for (const preset of NODE_PRESET_TYPES) {
      const option = createEl("option", undefined, preset);
      option.value = preset;
      presetSelect.append(option);
    }
    if (
      presetType !== null &&
      !(NODE_PRESET_TYPES as readonly string[]).includes(presetType)
    ) {
      const custom = createEl("option", undefined, presetType);
      custom.value = presetType;
      presetSelect.append(custom);
    }
  }

  function loadNodeIntoFields(node: GraphNode): void {
    titleInput.value = node.title;
    rebuildPresetOptions(node.presetType);
    const isSeededPreset =
      node.presetType !== null &&
      (NODE_PRESET_TYPES as readonly string[]).includes(node.presetType);
    presetSelect.value = isSeededPreset ? (node.presetType as string) : "";
    customPresetInput.value =
      node.presetType !== null && !isSeededPreset ? node.presetType : "";
    activeSeedPreset = node.presetType;
    statusSelect.value = node.status;
    tagsInput.value = node.tags.join(", ");
    propertiesRows.replaceChildren();
    const seeds = new Set(currentSeedKeys(node.presetType));
    for (const [key, value] of Object.entries(node.properties)) {
      const formatted = formatPropertyValue(value);
      const seededBy = seeds.has(key) && formatted === "" ? node.presetType : null;
      appendPropertyRow(key, formatted, seededBy);
    }
    bodyInput.value = node.bodyMarkdown;
  }

  function collectFields(): NodeEditFields {
    const properties: NodeEditFields["properties"] = {};
    for (const propertyRow of propertiesRows.querySelectorAll<HTMLElement>(".property-row")) {
      const key = propertyRow.querySelector<HTMLInputElement>(".property-key")?.value.trim() ?? "";
      if (key.length === 0) continue;
      const rawValue = propertyRow.querySelector<HTMLInputElement>(".property-value")?.value ?? "";
      properties[key] = parsePropertyValue(rawValue);
    }
    const customPreset = customPresetInput.value.trim();
    const presetType = customPreset.length > 0 ? customPreset : presetSelect.value || null;
    const status = (STATUS_VALUES as string[]).includes(statusSelect.value)
      ? (statusSelect.value as NodeStatus)
      : "draft";
    return {
      title: titleInput.value,
      presetType,
      properties,
      tags: parseTagsInput(tagsInput.value),
      status,
      bodyMarkdown: bodyInput.value,
    };
  }

  wikiConfirmCancel.addEventListener("click", () => {
    dismissWikiConfirmation();
  });

  wikiConfirmSave.addEventListener("click", () => {
    const pending = wikiConfirmation;
    if (!pending) return;
    if (pending.editSeq !== inspectorEditSeq) {
      dismissWikiConfirmation();
      return;
    }
    dismissWikiConfirmation();
    saveNodeFields(pending.nodeId, pending.fields, pending.titles);
  });

  saveButton.addEventListener("click", () => {
    if (inspectorNodeId === null) return;
    const fields = collectFields();
    const nodeId = inspectorNodeId;
    if (
      wikiConfirmation !== null &&
      wikiConfirmation.nodeId === nodeId &&
      wikiConfirmation.editSeq === inspectorEditSeq
    ) {
      // Confirmation is already pending for these exact fields; only the
      // explicit confirm button may call onSaveNode.
      return;
    }
    const unresolved = unresolvedWikiLinkTitles(fields.bodyMarkdown);
    if (unresolved.length > 0) {
      wikiConfirmation = {
        nodeId,
        editSeq: inspectorEditSeq,
        fields,
        titles: unresolved,
      };
      wikiConfirmText.textContent = `Create new Nodes for ${unresolved
        .map((title) => `[[${title}]]`)
        .join(", ")}?`;
      wikiConfirm.hidden = false;
      return;
    }
    dismissWikiConfirmation();
    saveNodeFields(nodeId, fields);
  });

  function syncInspector(graph: ProjectGraph | null, selection: OutlineSelection | null): void {
    const node =
      selection?.kind === "node"
        ? (graph?.nodes.find((candidate) => candidate.id === selection.id) ?? null)
        : null;
    if (!node) {
      inspector.hidden = true;
      inspectorNodeId = null;
      inspectorDirty = false;
      activeSeedPreset = null;
      dismissWikiConfirmation();
      return;
    }
    inspector.hidden = false;
    if (inspectorNodeId !== node.id || !inspectorDirty) {
      loadNodeIntoFields(node);
      inspectorDirty = false;
      dismissWikiConfirmation();
    }
    inspectorNodeId = node.id;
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
      currentGraph = graph;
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
      syncInspector(graph, selection);
      syncEdgeInspector(graph, selection);
      element.replaceChildren(toolbar, nodesSection, edgesSection, inspector, edgeInspector);
    },
  };
}
