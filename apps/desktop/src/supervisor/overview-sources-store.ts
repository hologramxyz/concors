import { useMemo, useSyncExternalStore } from "react";
import type { Machine, SharedMachine } from "@concors/api-client";
import type { DaemonConnection } from "@concors/daemon-client";
import type { AccessStateMessage, AgentInfo, WorkspaceSnapshot } from "@concors/protocol";

/** What the other machines Overview lists say (see `OverviewFeeds`), kept for the window. */
export interface OverviewSource {
  machineId: string;
  /** "Dashk's machine", or the name of one of yours. */
  label: string;
  mine: boolean;
  offline: boolean;
  connection: DaemonConnection | null;
  workspace: WorkspaceSnapshot;
  agents: readonly AgentInfo[];
  access: AccessStateMessage | null;
  /** How a chat there opens on this desk. */
  open: { kind: "shared"; entry: SharedMachine } | { kind: "own"; machine: Machine };
  /** The session grants this person holds there: a chat shared on its own lists like an open one. */
  sessionIds: ReadonlySet<string>;
}

let sources: ReadonlyMap<string, OverviewSource> = new Map();
/** Each machine's last word while it answered, for when it stops. Kept for the session. */
const lastSeen = new Map<string, OverviewSource>();
const listeners = new Set<() => void>();
const emit = () => {
  for (const listener of listeners) listener();
};
export function publish(machineId: string, source: OverviewSource | null) {
  const next = new Map(sources);
  if (source) next.set(machineId, source);
  else next.delete(machineId);
  sources = next;
  emit();
}
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
/** The other machines' sources, in a stable order: yours first, then teammates', by name. */
export function useOverviewSources(): readonly OverviewSource[] {
  const map = useSyncExternalStore(subscribe, () => sources);
  return useMemo(
    () =>
      [...map.values()].sort(
        (a, b) => Number(b.mine) - Number(a.mine) || a.label.localeCompare(b.label),
      ),
    [map],
  );
}

/** For tests: forget every machine. */
export function resetOverviewSources() {
  sources = new Map();
  lastSeen.clear();
  emit();
}

/**
 * What a machine says now: its live word while it answers, which is kept as its last, else that
 * last word marked offline, else nothing (never seen this session).
 */
export function feedWord(
  machineId: string,
  live: Omit<OverviewSource, "offline" | "workspace"> & { workspace: WorkspaceSnapshot | null },
  answering: boolean,
): OverviewSource | null {
  if (answering && live.workspace) {
    const source = { ...live, workspace: live.workspace, offline: false };
    lastSeen.set(machineId, source);
    return source;
  }
  const last = lastSeen.get(machineId);
  return last ? { ...last, offline: true, connection: null } : null;
}
