import { useSyncExternalStore } from "react";

/**
 * Whether the first-run chat prompt has been shown on this device, kept like keyboard shortcuts:
 * per device, never reported. It is remembered while it is open because signing in replaces the
 * whole app with the sign-in screen. Coming back, the prompt opens again.
 */
export const SETUP_KEY = "concors.setup.v1";

/** Where the Explore Concors card is remembered; see `explorePinned`. */
export const EXPLORE_KEY = "concors.explore.v1";

export type SetupRecord =
  | { readonly status: "done"; readonly outcome: "finished" | "skipped" }
  | { readonly status: "open"; readonly replay?: true }
  | { readonly status: "none" };

const NONE: SetupRecord = { status: "none" };

/**
 * Older builds also kept a five-step guided setup under this key: the step it stood on, the machine
 * chosen, and a skipped step to resume. Those steps are gone, so a device left part-way through
 * them reads as skipped rather than opening a window that no longer exists.
 */
export function parseSetupRecord(raw: string | null): SetupRecord {
  if (!raw) return NONE;
  try {
    const value = JSON.parse(raw) as Record<string, unknown>;
    if (value["status"] === "done")
      return { status: "done", outcome: value["outcome"] === "finished" ? "finished" : "skipped" };
    if (value["status"] !== "open") return NONE;
    const guided =
      value["flow"] === "guided" ||
      (typeof value["step"] === "number" && value["step"] >= 1) ||
      "where" in value ||
      "machineId" in value ||
      "size" in value;
    if (guided) return { status: "done", outcome: "skipped" };
    return value["replay"] === true || value["flow"] === "replay"
      ? { status: "open", replay: true }
      : { status: "open" };
  } catch {
    return NONE;
  }
}

/**
 * Whether the prompt opens when the app is ready. It is decided once per launch from what was
 * saved and whether the machine already has workspaces: someone who already works in Concors is
 * never stopped by it, and a prompt left open, by signing in or by quitting, comes back.
 */
export function opensSetup(record: SetupRecord, hasWorkspace: boolean): boolean {
  if (record.status === "open") return true;
  return record.status === "none" && !hasWorkspace;
}

export function hasFinishedOrBypassedSetup(record: SetupRecord, hasWorkspace: boolean): boolean {
  return !opensSetup(record, hasWorkspace);
}

const listeners = new Set<() => void>();
// Without storage, setup is remembered until the app reloads.
let fallback: string | null = null;
let snapshot: SetupRecord = NONE;
let snapshotRaw: string | null = null;

function read(): SetupRecord {
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(SETUP_KEY);
  } catch {
    raw = fallback;
  }
  // useSyncExternalStore compares snapshots by identity.
  if (raw !== snapshotRaw) {
    snapshotRaw = raw;
    snapshot = parseSetupRecord(raw);
  }
  return snapshot;
}

function write(record: SetupRecord) {
  const raw = JSON.stringify(record);
  fallback = raw;
  try {
    window.localStorage.setItem(SETUP_KEY, raw);
  } catch {
    /* Kept in memory instead; see `fallback`. */
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === SETUP_KEY || event.key === EXPLORE_KEY || event.key === null) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function useSetupRecord(): SetupRecord {
  return useSyncExternalStore(subscribe, read, () => snapshot);
}

/** An explicit replay can open even if there are projects already. */
export function startSetup() {
  write({ status: "open", replay: true });
}

export function startFirstRun() {
  write({ status: "open" });
  pinExplore();
}

/** Project requests can finish after the prompt was skipped. */
export function finishProjectWelcome() {
  if (read().status === "open") finishSetup("finished");
}

export function finishSetup(outcome: "finished" | "skipped") {
  write({ status: "done", outcome });
}

/**
 * Whether Explore Concors is a card held open at the foot of the sidebar, rather than a row that
 * opens a menu. It is pinned once, when first run starts, and stays until the person closes it:
 * a device that never saw first run has nothing saved and keeps the row.
 */
export function explorePinned(raw: string | null): boolean {
  return raw === "pinned";
}

// Without storage, it is remembered until the app reloads.
let exploreFallback: string | null = null;

function readExplore(): string | null {
  try {
    return window.localStorage.getItem(EXPLORE_KEY);
  } catch {
    return exploreFallback;
  }
}

function writeExplore(value: "pinned" | "closed") {
  exploreFallback = value;
  try {
    window.localStorage.setItem(EXPLORE_KEY, value);
  } catch {
    /* Kept in memory instead; see `exploreFallback`. */
  }
  for (const listener of listeners) listener();
}

/** A card the person closed stays closed, also when setup is replayed. */
function pinExplore() {
  if (readExplore() === null) writeExplore("pinned");
}

export function closeExplore() {
  writeExplore("closed");
}

export function useExplorePinned(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => explorePinned(readExplore()),
    () => false,
  );
}
