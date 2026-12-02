import { useCallback, useSyncExternalStore } from "react";
import type { Share } from "@concors/api-client";
import { api } from "@/auth/api";

/*
 * The machine's shares, as the control plane lists them, kept once for every pane header that
 * shows who can see its chat (two chats side by side ask once, not twice). Read again when the
 * Share dialog changes one, and once a minute while anything shows them, as Shared with you does
 * for shares to you. Only someone who may share asks: the list is refused to everyone else, who
 * use what the machine reports instead (`chat-access.ts`).
 */

const REFRESH_MS = 60_000;

interface Entry {
  shares: Share[] | null;
  listeners: Set<() => void>;
  timer: ReturnType<typeof setInterval> | null;
  generation: number;
}

const entries = new Map<string, Entry>();

function entry(machineId: string): Entry {
  let found = entries.get(machineId);
  if (!found) {
    found = { shares: null, listeners: new Set(), timer: null, generation: 0 };
    entries.set(machineId, found);
  }
  return found;
}

/** Lists the machine's shares again and tells every header; a refusal leaves them unknown. */
export function refreshMachineShares(machineId: string): void {
  const current = entry(machineId);
  const generation = ++current.generation;
  void api
    .listShares(machineId)
    .then(
      (shares) => shares,
      () => null,
    )
    .then((shares) => {
      if (generation !== current.generation) return;
      current.shares = shares;
      for (const listener of current.listeners) listener();
    });
}

function subscribe(machineId: string, listener: () => void): () => void {
  const current = entry(machineId);
  current.listeners.add(listener);
  if (current.listeners.size === 1) {
    refreshMachineShares(machineId);
    current.timer = setInterval(() => refreshMachineShares(machineId), REFRESH_MS);
  }
  return () => {
    current.listeners.delete(listener);
    if (current.listeners.size || !current.timer) return;
    clearInterval(current.timer);
    current.timer = null;
  };
}

/** The shares on `machineId`, or null while unknown, refused, or when this person cannot share. */
export function useMachineShares(machineId: string | null | undefined, enabled: boolean) {
  const id = enabled ? machineId : null;
  const listen = useCallback(
    (listener: () => void) => (id ? subscribe(id, listener) : () => undefined),
    [id],
  );
  return useSyncExternalStore(listen, () => (id ? entry(id).shares : null));
}
