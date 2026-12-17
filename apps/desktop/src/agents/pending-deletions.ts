import { useSyncExternalStore } from "react";

/** A sidebar delete is reversible for ten seconds. The board follows that same
 * decision immediately, including Undo and a refusal from the machine. */
let hidden: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
export function usePendingDeletions() {
  return useSyncExternalStore(subscribe, () => hidden);
}

export function deletionKey(machine: string, session: string) {
  return JSON.stringify([machine, session]);
}

export function hideUntilSettled(machine: string | undefined, session: string) {
  if (!machine) return () => undefined;
  const key = deletionKey(machine, session);
  hidden = new Set(hidden).add(key);
  for (const notify of listeners) notify();
  return () => {
    const next = new Set(hidden);
    next.delete(key);
    hidden = next;
    for (const notify of listeners) notify();
  };
}
