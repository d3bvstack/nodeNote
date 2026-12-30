import type { GraphNode, NodeStatus, ProjectGraph } from "./contracts";
import {
  formatPropertyValue,
  NODE_PRESET_TYPES,
  PRESET_SEED_PROPERTIES,
  parsePropertyValue,
  parseTagsInput,
  type NodeEditFields,
} from "./nodes";
import { extractWikiLinkTitles } from "./wiki-links";

export interface NodeInspectorHandlers {
  onSaveNode?: (
    nodeId: string,
    fields: NodeEditFields,
    confirmedTitles?: readonly string[],
  ) => Promise<boolean> | boolean | void;
}

export interface NodeInspector {
  element: HTMLElement;
  sync(graph: ProjectGraph | null, nodeId: string | null): void;
}

const STATUS_LABELS: Record<GraphNode["status"], string> = {
  canon: "Canon",
  draft: "Draft",
  conflict: "Conflict",
};

const STATUS_VALUES: NodeStatus[] = ["canon", "draft", "conflict"];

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

export function createNodeInspector(handlers?: NodeInspectorHandlers): NodeInspector {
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

  function sync(graph: ProjectGraph | null, nodeId: string | null): void {
    currentGraph = graph;
    const node = nodeId
      ? (graph?.nodes.find((candidate) => candidate.id === nodeId) ?? null)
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

  return { element: inspector, sync };
}
