import type { DaemonConnection } from "@concors/daemon-client";
import type { Source } from "@/machines/fleet-context";
import { useContext, useEffect, useMemo, useSyncExternalStore } from "react";
import type { PullRequestState as Filter, WorkspaceSnapshot } from "@concors/protocol";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { resourceKey, useFleet } from "@/machines/fleet-context";
import {
  pullRequestKey,
  pullRequestStore,
  unavailablePullRequests,
  type PullRequestState,
} from "./store";

// Every repository keeps its own daemon (and GitHub identity) throughout list,
// pagination and review. Only the displayed rows and counts are combined.
export function useInventory(workspace: WorkspaceSnapshot | null, filter: Filter = "open") {
  const fleet = useFleet();
  const local = useContext(TerminalConnectionContext);
  const sources = fleet?.sources;
  const store = useMemo(
    () => inventory(sources, local, workspace, filter),
    [sources, local, workspace, filter],
  );
  const states = useSyncExternalStore(store.subscribe, store.read);
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") store.refresh();
    };
    refresh();
    window.addEventListener("focus", refresh);
    const timer = setInterval(refresh, 60000);
    return () => {
      window.removeEventListener("focus", refresh);
      clearInterval(timer);
    };
  }, [store]);
  const projects = store.hosts.flatMap(({ snapshot, source, requests, transport }, i) => {
    const state = states[i] ?? unavailablePullRequests;
    if (!snapshot) return [];
    return snapshot.projects.map((project) => ({
      project,
      source,
      snapshot,
      requests,
      transport,
      state,
      key: source ? resourceKey(source.host.machineId, project.id) : project.id,
      /** The machine it is on, when there is more than one. */
      machine: source && store.hosts.length > 1 ? source.host.label : undefined,
      listing: state.workspaces.get(pullRequestKey(snapshot.epoch, project)),
    }));
  });
  const listed = states.some((s) => s.status === "listed");
  const active =
    states[store.hosts.findIndex((h) => h.source?.host.machineId === fleet?.focused)] ??
    unavailablePullRequests;
  return {
    ...active,
    status: listed ? "listed" : active.status,
    viewer: states.find((s) => s.viewer)?.viewer,
    refreshing: states.some((s) => s.refreshing),
    pagination: states.find((s) => s.pagination)?.pagination ?? null,
    message: states
      .map(
        (s, i) =>
          s.message &&
          (states.length > 1 ? store.hosts[i]?.source?.host.label + ": " + s.message : s.message),
      )
      .filter(Boolean)
      .join(" "),
    refresh: () => store.refresh(true),
    projects,
    workspaces: states.flatMap((s) => [...s.workspaces.values()]),
  };
}

function inventory(
  sources: Source[] | undefined,
  local: DaemonConnection | null,
  workspace: WorkspaceSnapshot | null,
  filter: Filter,
) {
  const hosts = (sources ?? [undefined]).map((source) => {
    const transport = source ? source.connection.transport : local;
    const snapshot = source ? source.connection.workspace : workspace;
    const pulls = filter === "open" ? source?.index?.pulls : undefined;
    const indexed: PullRequestState =
      snapshot && pulls
        ? {
            ...unavailablePullRequests,
            status: "listed",
            viewer: pulls.viewer,
            fetchedAt: pulls.fetchedAt,
            workspaces: new Map(
              pulls.workspaces.map((row) => [
                pullRequestKey(snapshot.epoch, { id: row.projectId, directory: row.directory }),
                row,
              ]),
            ),
          }
        : unavailablePullRequests;
    return {
      source,
      transport,
      snapshot,
      indexed,
      requests: transport ? pullRequestStore(transport, filter) : null,
    };
  });
  let cached: PullRequestState[] = [];
  function read() {
    const next = hosts.map((h) => h.requests?.getSnapshot() ?? h.indexed);
    if (cached.length !== next.length || next.some((s, i) => cached[i] !== s)) cached = next;
    return cached;
  }
  function subscribe(notify: () => void) {
    const off = hosts.map((h) => h.requests?.subscribe(notify));
    return () => off.forEach((f) => f?.());
  }
  function refresh(force = false) {
    for (const h of hosts) if (h.snapshot) h.requests?.refresh(h.snapshot, force);
  }
  return { hosts, read, subscribe, refresh };
}
