import type { JsonValue } from "./contracts";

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
