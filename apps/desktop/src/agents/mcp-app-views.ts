// Which MCP tools have a card, asked of the machine once per server and tool and kept for the
// connection's life. The timeline needs the answer synchronously to decide whether a call folds
// into its turn's activity row or stands as a card, so lookups resolve into a shared store that
// re-renders the chat when an answer arrives.
import { useSyncExternalStore } from "react";
import type { DaemonConnection } from "@concors/daemon-client";
import { MCP_APPS_CAPABILITY, type AgentItem, type McpAppView } from "@concors/protocol";
import { canFrameMcpApps } from "@/tauri";
import { mcpTool, mcpToolKey } from "./mcp-apps";

type Views = Map<string, McpAppView | null | "pending">;
const stores = new WeakMap<DaemonConnection, Views>();
const listeners = new Set<() => void>();
let version = 0;

function viewsOf(connection: DaemonConnection): Views {
  let views = stores.get(connection);
  if (!views) stores.set(connection, (views = new Map()));
  return views;
}

function changed() {
  version++;
  for (const listener of listeners) listener();
}

export function supportsMcpApps(
  connection: DaemonConnection | null,
): connection is DaemonConnection {
  return (
    !!connection &&
    canFrameMcpApps() &&
    connection.state.status === "ready" &&
    !!connection.state.daemon.capabilities?.includes(MCP_APPS_CAPABILITY)
  );
}

/** The card an item's tool has, once known; null when it has none or is still being asked. */
export function cardFor(connection: DaemonConnection | null, item: AgentItem): McpAppView | null {
  const called = connection && mcpTool(item);
  if (!called) return null;
  const view = viewsOf(connection).get(mcpToolKey(called.server, called.tool));
  return view && view !== "pending" ? view : null;
}

/** Asks the machine about each MCP tool these items called that it has not been asked about. */
export function lookUpCards(
  connection: DaemonConnection | null,
  sessionId: string,
  items: readonly AgentItem[],
) {
  if (!supportsMcpApps(connection)) return;
  const views = viewsOf(connection);
  for (const item of items) {
    const called = mcpTool(item);
    if (!called) continue;
    const key = mcpToolKey(called.server, called.tool);
    if (views.has(key)) continue;
    views.set(key, "pending");
    void connection
      .requestAgent({ kind: "mcp-app-view", sessionId, ...called }, crypto.randomUUID())
      .then((result) => {
        views.set(key, result.outcome.status === "ok" ? (result.outcome.mcpApp ?? null) : null);
        changed();
      })
      // A server that could not be reached shows its calls as text; the next session asks again.
      .catch(() => views.delete(key));
  }
}

/** Re-renders when a lookup answers; its value only changes so memoized rows recompute. */
export function useCardLookups(): number {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => version,
  );
}
