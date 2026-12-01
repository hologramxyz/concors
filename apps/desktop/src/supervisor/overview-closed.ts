import { useSyncExternalStore } from "react";

/**
 * The bots whose Overview panel the person closed. A bot's page opens with its Overview showing;
 * one closed stays closed for that bot, on this device, until it is opened again. Only closed ones
 * are kept. The phone's web view has no localStorage, so there it lasts until the app reloads.
 */
export const CLOSED_OVERVIEWS_KEY = "concors.bots-closed-overview";
const LIMIT = 200;

const listeners = new Set<() => void>();
let fallback: string | null = null;
let raw: string | null | undefined;
let snapshot: ReadonlySet<string> = new Set();

function read(): ReadonlySet<string> {
  let next: string | null;
  try {
    next = window.localStorage.getItem(CLOSED_OVERVIEWS_KEY);
  } catch {
    next = fallback;
  }
  if (next === raw) return snapshot;
  raw = next;
  try {
    const ids: unknown = JSON.parse(next ?? "[]");
    snapshot = new Set(
      Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : [],
    );
  } catch {
    snapshot = new Set();
  }
  return snapshot;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === CLOSED_OVERVIEWS_KEY || event.key === null) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function useClosedOverviews(): ReadonlySet<string> {
  return useSyncExternalStore(subscribe, read, () => snapshot);
}

export function setOverviewClosed(botId: string, closed: boolean) {
  const current = read();
  if (current.has(botId) === closed) return;
  const next = [...current].filter((item) => item !== botId);
  if (closed) next.push(botId);
  const value = JSON.stringify(next.slice(-LIMIT));
  fallback = value;
  try {
    window.localStorage.setItem(CLOSED_OVERVIEWS_KEY, value);
  } catch {
    /* Kept in memory instead; see `fallback`. */
  }
  for (const listener of listeners) listener();
}
