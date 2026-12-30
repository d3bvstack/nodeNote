import type { GraphNode, JsonValue, NodeStatus } from "./contracts";

export const NODE_PRESET_TYPES = [
  "character",
  "scene",
  "location",
  "event",
  "lore",
  "note",
] as const;

export type NodePresetType = (typeof NODE_PRESET_TYPES)[number];

export const PRESET_SEED_PROPERTIES: Record<string, readonly string[]> = {
  character: ["role", "traits"],
  scene: ["setting", "mood"],
  location: ["region", "features"],
  event: ["when", "outcome"],
  lore: ["definition", "origin"],
  note: ["summary", "references"],
};

export function seedPresetProperties(
  presetType: string | null,
  properties: Record<string, JsonValue>,
): Record<string, JsonValue> {
  const result = cloneJson(properties);
  const seeds = presetType ? PRESET_SEED_PROPERTIES[presetType] : undefined;
  if (!seeds) return result;
  for (const key of seeds) {
    if (!Object.hasOwn(result, key)) {
      result[key] = "";
    }
  }
  return result;
}

export const DEFAULT_NODE_TITLE = "Untitled Node";

export const MAX_NODE_HISTORY_ENTRIES = 100;

export interface NodeEditFields {
  title: string;
  presetType: string | null;
  properties: Record<string, JsonValue>;
  tags: string[];
  status: NodeStatus;
  bodyMarkdown: string;
}

export interface NodeCreateFields {
  title?: string;
  presetType?: string | null;
  properties?: Record<string, JsonValue>;
  tags?: string[];
  bodyMarkdown?: string;
}

export interface NodeHistoryEntry {
  label: string;
  before: GraphNode[];
  after: GraphNode[];
}

export interface NodeHistory {
  past: NodeHistoryEntry[];
  future: NodeHistoryEntry[];
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function cloneNodes(nodes: readonly GraphNode[]): GraphNode[] {
  return cloneJson([...nodes]);
}

export function normalizePresetType(presetType: string | null): string | null {
  if (presetType === null) return null;
  const trimmed = presetType.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function normalizeTags(tags: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const tag of tags) {
    const trimmed = tag.trim();
    if (trimmed.length === 0 || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

function normalizeTitle(title: string): string {
  const trimmed = title.trim();
  return trimmed.length > 0 ? trimmed : DEFAULT_NODE_TITLE;
}

function normalizeFields(fields: NodeEditFields): NodeEditFields {
  return {
    title: normalizeTitle(fields.title),
    presetType: normalizePresetType(fields.presetType),
    properties: cloneJson(fields.properties),
    tags: normalizeTags(fields.tags),
    status: fields.status,
    bodyMarkdown: fields.bodyMarkdown,
  };
}

export function createGraphNode(
  projectId: string,
  fields: NodeCreateFields = {},
  options: { id?: string; x?: number; y?: number } = {},
): GraphNode {
  const normalized = normalizeFields({
    title: fields.title ?? "",
    presetType: fields.presetType ?? null,
    properties: fields.properties ?? {},
    tags: fields.tags ?? [],
    status: "draft",
    bodyMarkdown: fields.bodyMarkdown ?? "",
  });
  return {
    id: options.id ?? crypto.randomUUID(),
    projectId,
    title: normalized.title,
    presetType: normalized.presetType,
    properties: seedPresetProperties(normalized.presetType, normalized.properties),
    tags: normalized.tags,
    status: "draft",
    bodyMarkdown: normalized.bodyMarkdown,
    x: options.x ?? 0,
    y: options.y ?? 0,
  };
}

export function editableFieldsOf(node: GraphNode): NodeEditFields {
  return {
    title: node.title,
    presetType: node.presetType,
    properties: cloneJson(node.properties),
    tags: [...node.tags],
    status: node.status,
    bodyMarkdown: node.bodyMarkdown,
  };
}

export function nodeFieldsEqual(a: NodeEditFields, b: NodeEditFields): boolean {
  return JSON.stringify(normalizeFields(a)) === JSON.stringify(normalizeFields(b));
}

export function applyNodeEdit(node: GraphNode, fields: NodeEditFields): GraphNode {
  const normalized = normalizeFields(fields);
  return {
    ...node,
    title: normalized.title,
    presetType: normalized.presetType,
    properties: normalized.properties,
    tags: normalized.tags,
    status: normalized.status,
    bodyMarkdown: normalized.bodyMarkdown,
  };
}

export function retypeNode(node: GraphNode, presetType: string | null): GraphNode {
  const normalizedPreset = normalizePresetType(presetType);
  const fields = editableFieldsOf(node);
  return applyNodeEdit(node, {
    ...fields,
    presetType: normalizedPreset,
    properties: seedPresetProperties(normalizedPreset, fields.properties),
  });
}

export function setNodeStatus(node: GraphNode, status: NodeStatus): GraphNode {
  return applyNodeEdit(node, { ...editableFieldsOf(node), status });
}

export function applyNodeMove(node: GraphNode, x: number, y: number): GraphNode {
  return { ...node, properties: cloneJson(node.properties), tags: [...node.tags], x, y };
}

export function formatPropertyValue(value: JsonValue): string {
  if (typeof value !== "string") return JSON.stringify(value);
  try {
    if (JSON.parse(value) !== value) return JSON.stringify(value);
  } catch {
    return value;
  }
  return value;
}

export function parsePropertyValue(text: string): JsonValue {
  try {
    return JSON.parse(text) as JsonValue;
  } catch {
    return text;
  }
}

export function parseTagsInput(text: string): string[] {
  return normalizeTags(text.split(","));
}

export function createNodeHistory(): NodeHistory {
  return { past: [], future: [] };
}

export function canUndoNodeHistory(history: NodeHistory): boolean {
  return history.past.length > 0;
}

export function canRedoNodeHistory(history: NodeHistory): boolean {
  return history.future.length > 0;
}

export function pushNodeHistory(
  history: NodeHistory,
  label: string,
  before: readonly GraphNode[],
  after: readonly GraphNode[],
): NodeHistory {
  const past = [
    ...history.past,
    { label, before: cloneNodes(before), after: cloneNodes(after) },
  ];
  if (past.length > MAX_NODE_HISTORY_ENTRIES) {
    past.splice(0, past.length - MAX_NODE_HISTORY_ENTRIES);
  }
  return { past, future: [] };
}

export function undoNodeHistory(
  history: NodeHistory,
): { history: NodeHistory; nodes: GraphNode[]; label: string } | null {
  const entry = history.past[history.past.length - 1];
  if (!entry) return null;
  return {
    history: {
      past: history.past.slice(0, -1),
      future: [...history.future, entry],
    },
    nodes: cloneNodes(entry.before),
    label: entry.label,
  };
}

export function redoNodeHistory(
  history: NodeHistory,
): { history: NodeHistory; nodes: GraphNode[]; label: string } | null {
  const entry = history.future[history.future.length - 1];
  if (!entry) return null;
  return {
    history: {
      past: [...history.past, entry],
      future: history.future.slice(0, -1),
    },
    nodes: cloneNodes(entry.after),
    label: entry.label,
  };
}
