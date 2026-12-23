/**
 * The browser's localStorage, for what a reader chose or did: theme, tabs, progress.
 *
 * Touching it throws when the browser blocks site data (the `localStorage` getter itself does),
 * in some private modes, and when the quota is full. Nothing here throws. A value that could not
 * be stored is kept in memory instead, so it holds until the page is loaded anew: this module
 * runs once, and client-side navigation keeps it.
 *
 * What is stored may be anything: an older version of the site, an extension or the reader may
 * have written it. So JSON is only handed out through a function that checks its shape.
 */

/** Values whose last write failed. They win over what the storage still holds. */
const unsaved = new Map<string, string>();

export function readItem(key: string): string | null {
  const kept = unsaved.get(key);
  if (kept !== undefined) return kept;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeItem(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
    unsaved.delete(key);
  } catch {
    unsaved.set(key, value);
  }
}

export function removeItem(key: string): void {
  unsaved.delete(key);
  try {
    localStorage.removeItem(key);
  } catch {
    // Blocked storage holds nothing to remove.
  }
}

/** The stored JSON as `shape` makes sense of it. `shape` gets null when nothing is stored or it is not JSON. */
export function readJson<T>(key: string, shape: (value: unknown) => T): T {
  let value: unknown = null;
  try {
    value = JSON.parse(readItem(key) ?? 'null');
  } catch {
    // Not JSON: the same as nothing stored.
  }
  return shape(value);
}

export function writeJson(key: string, value: unknown): void {
  writeItem(key, JSON.stringify(value));
}

/** A stored object's fields; empty for null, a list or anything else that has none. */
export function fields(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/** The strings of a stored list; whatever else it holds is dropped, and what is no list is empty. */
export function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}
