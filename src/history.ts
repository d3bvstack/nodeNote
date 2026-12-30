export interface HistoryEntry<T> {
  label: string;
  before: T;
  after: T;
}

export interface History<T> {
  past: HistoryEntry<T>[];
  future: HistoryEntry<T>[];
}

export function createHistory<T>(): History<T> {
  return { past: [], future: [] };
}

export function canUndoHistory<T>(history: History<T>): boolean {
  return history.past.length > 0;
}

export function canRedoHistory<T>(history: History<T>): boolean {
  return history.future.length > 0;
}

export function pushHistory<T>(
  history: History<T>,
  label: string,
  before: T,
  after: T,
  clone: (value: T) => T,
  maxEntries: number,
): History<T> {
  const past = [...history.past, { label, before: clone(before), after: clone(after) }];
  if (past.length > maxEntries) {
    past.splice(0, past.length - maxEntries);
  }
  return { past, future: [] };
}

export function undoHistory<T>(
  history: History<T>,
  clone: (value: T) => T,
): { history: History<T>; value: T; label: string } | null {
  const entry = history.past[history.past.length - 1];
  if (!entry) return null;
  return {
    history: {
      past: history.past.slice(0, -1),
      future: [...history.future, entry],
    },
    value: clone(entry.before),
    label: entry.label,
  };
}

export function redoHistory<T>(
  history: History<T>,
  clone: (value: T) => T,
): { history: History<T>; value: T; label: string } | null {
  const entry = history.future[history.future.length - 1];
  if (!entry) return null;
  return {
    history: {
      past: [...history.past, entry],
      future: history.future.slice(0, -1),
    },
    value: clone(entry.after),
    label: entry.label,
  };
}
