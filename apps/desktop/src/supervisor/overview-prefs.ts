import { useState } from "react";

/**
 * Overview's own settings, kept on this device: whether the Supervisor's quick chat is open, and
 * (from "List and Board") which view and workspace it shows. The phone's web view has no
 * localStorage, so there they last until the app reloads.
 */
export const SUPERVISOR_OPEN_KEY = "concors.supervisor-open";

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
  const [value, setValue] = useState<T>(() => {
    const stored = readPref(key);
    return options.includes(stored as T) ? (stored as T) : initial;
  });
  const set = (next: T) => {
    writePref(key, next);
    setValue(next);
  };
  return [value, set] as const;
}
