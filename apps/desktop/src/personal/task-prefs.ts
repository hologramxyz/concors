import { useState } from "react";

const fallback = new Map<string, string>();

export function readPref(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return fallback.get(key) ?? null;
  }
}

export function writePref(key: string, value: string) {
  fallback.set(key, value);
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* Kept in memory instead. */
  }
}

/** A stored choice among `options`, `initial` until one is made. */
export function usePref<T extends string>(key: string, options: readonly T[], initial: T) {
  // What was stored, checked against the options each time, which can change (a workspace added).
  const [stored, setValue] = useState<string | null>(() => readPref(key));
  const value = options.includes(stored as T) ? (stored as T) : initial;
  const set = (next: T) => {
    writePref(key, next);
    setValue(next);
  };
  return [value, set] as const;
}
