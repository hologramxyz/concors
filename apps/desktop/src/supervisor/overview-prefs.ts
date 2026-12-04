import { useState } from "react";

/**
 * Overview's own settings, kept on this device: whether the Supervisor's quick chat is open, and
 * which view and workspace it shows. The phone's web view has no
 * localStorage, so there they last until the app reloads.
 */
export const SUPERVISOR_OPEN_KEY = "concors.supervisor-open";
/** List or Board. */
export const OVERVIEW_VIEW_KEY = "concors.overview-view";
/** The workspace Overview shows, or every one. */
export const OVERVIEW_WORKSPACE_KEY = "concors.overview-workspace";

export type OverviewView = "list" | "board";
export const OVERVIEW_VIEWS: readonly OverviewView[] = ["list", "board"];
/** The workspace filter's value when it shows every workspace. */
export const ALL_WORKSPACES = "all";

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
