import { useEffect, useSyncExternalStore } from "react";

import { APP_VERSION } from "@/version";
import bundledHighlights from "./highlights.json";
import {
  acknowledgeUpdate,
  announcementMode,
  hasUnreadHighlights,
  highlightsSchema,
  recordLaunch,
  releaseStateSchema,
  selectHighlights,
  type ReleaseState,
} from "./model";

export const WHATS_NEW_KEY = "concors.whats-new.v1";
const highlights = highlightsSchema.safeParse(bundledHighlights).data ?? {};
const listeners = new Set<() => void>();
let snapshot: ReleaseState | null = null;
let snapshotRaw: string | null = null;
let fallback: string | null = null;
let storageFailed = false;

function read(): ReleaseState | null {
  let raw: string | null;
  try {
    raw = storageFailed ? fallback : window.localStorage.getItem(WHATS_NEW_KEY);
  } catch {
    raw = fallback;
  }
  if (raw !== snapshotRaw) {
    snapshotRaw = raw;
    try {
      snapshot = raw ? (releaseStateSchema.safeParse(JSON.parse(raw)).data ?? null) : null;
    } catch {
      snapshot = null;
    }
  }
  return snapshot;
}

function write(next: ReleaseState) {
  const raw = JSON.stringify(next);
  fallback = raw;
  try {
    window.localStorage.setItem(WHATS_NEW_KEY, raw);
  } catch {
    // An unavailable webview store can remember the decision only for this launch.
    storageFailed = true;
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === WHATS_NEW_KEY || event.key === null) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function useWhatsNew(ready: boolean, establishedDevice: boolean) {
  const state = useSyncExternalStore(subscribe, read, () => null);
  useEffect(() => {
    if (!ready) return;
    const current = read();
    const next = recordLaunch(current, APP_VERSION, establishedDevice);
    if (next !== current) write(next);
  }, [ready, establishedDevice]);
  const announcement =
    state?.announcement?.version === APP_VERSION ? state.announcement : undefined;
  const cards = selectHighlights(
    highlights,
    APP_VERSION,
    announcement?.from,
    announcement?.includeFrom,
  );
  return {
    cards,
    mode: ready ? announcementMode(announcement, cards) : null,
    unread: hasUnreadHighlights(announcement, cards),
  };
}

export function dismissWhatsNew(viewed: boolean) {
  const current = read();
  if (!current || current.announcement?.version !== APP_VERSION) return;
  const next = acknowledgeUpdate(current, viewed);
  if (next !== current) write(next);
}
