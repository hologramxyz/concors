import { useSyncExternalStore } from "react";
import { readPref, writePref } from "./overview-prefs";

/**
 * The Supervisor's name and character, as the person set them in its customize dialog: kept on
 * this device with the app's other preferences, and shown wherever the Supervisor appears. Look
 * only: nothing here changes what it is told or allowed to do. With nothing saved, its name is
 * "Supervisor" and it has its own avatar.
 */
export interface SupervisorIdentity {
  name: string;
  /** The character's look, as the character package keeps it; checked by that package on use. */
  look: Record<string, unknown> | null;
}

export const SUPERVISOR_IDENTITY_KEY = "concors.supervisor-identity";
export const SUPERVISOR_NAME = "Supervisor";
export const SUPERVISOR_NAME_LIMIT = 40;

const DEFAULT: SupervisorIdentity = { name: SUPERVISOR_NAME, look: null };
const listeners = new Set<() => void>();
let cached: { raw: string | null; value: SupervisorIdentity } | null = null;

/** What was saved, read leniently: a name kept to its limit, a look only when it is an object. */
export function parseIdentity(raw: string | null): SupervisorIdentity {
  if (!raw) return DEFAULT;
  try {
    const value = JSON.parse(raw) as { name?: unknown; look?: unknown };
    const name =
      typeof value.name === "string" && value.name.trim()
        ? value.name.trim().slice(0, SUPERVISOR_NAME_LIMIT)
        : SUPERVISOR_NAME;
    const look =
      value.look && typeof value.look === "object" && !Array.isArray(value.look)
        ? (value.look as Record<string, unknown>)
        : null;
    return { name, look };
  } catch {
    return DEFAULT;
  }
}

function snapshot(): SupervisorIdentity {
  const raw = readPref(SUPERVISOR_IDENTITY_KEY);
  if (cached?.raw !== raw) cached = { raw, value: parseIdentity(raw) };
  return cached.value;
}

/** The Supervisor's name and look, following saves from anywhere in the app. */
export function useSupervisorIdentity(): SupervisorIdentity {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    snapshot,
    () => DEFAULT,
  );
}

/** Saves the Supervisor's name and look on this device. */
export function saveSupervisorIdentity(next: SupervisorIdentity) {
  const name = next.name.trim().slice(0, SUPERVISOR_NAME_LIMIT) || SUPERVISOR_NAME;
  writePref(SUPERVISOR_IDENTITY_KEY, JSON.stringify({ name, look: next.look }));
  for (const listener of listeners) listener();
}
