import type { GraphNode, NodeStatus } from "./contracts";

export const STATUS_LABELS: Record<GraphNode["status"], string> = {
  canon: "Canon",
  draft: "Draft",
  conflict: "Conflict",
};

export const STATUS_VALUES: NodeStatus[] = ["canon", "draft", "conflict"];

export const PRESET_CLASSES: Record<string, string> = {
  character: "badge-preset-character",
  scene: "badge-preset-scene",
  location: "badge-preset-location",
  event: "badge-preset-event",
  lore: "badge-preset-lore",
  note: "badge-preset-note",
};

export function presetBadgeClass(presetType: string): string {
  return Object.hasOwn(PRESET_CLASSES, presetType)
    ? PRESET_CLASSES[presetType]
    : "badge-preset-custom";
}
