import { useContext, useEffect, useMemo, useState } from "react";
import {
  SUPERVISOR_QUICK_CAPABILITY,
  SUPERVISOR_STATUS_CAPABILITY,
  type AgentItem,
} from "@concors/protocol";
import { useAgents } from "@/agents/context";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { latestStatus, quickActions, quickPills, suggestKey } from "./quick-pills";

/** How long the conversation stays still before suggestions are asked for again. */
const SETTLE_MS = 400;

/**
 * The Supervisor's quick action pills and its likely next message, from its conversation's loaded
 * items: action pills worked out here, message pills and the next message from the daemon's small
 * model ("suggest"), asked for again whenever the status, a waiting item or the conversation
 * changes. Without the model's answer, only the action pills and the box's own prompt.
 */
export function useQuickPills(items: readonly AgentItem[]) {
  const connection = useContext(TerminalConnectionContext);
  const agents = useAgents();
  const capabilities =
    connection?.state.status === "ready" ? (connection.state.daemon.capabilities ?? []) : [];
  const statusReady = capabilities.includes(SUPERVISOR_STATUS_CAPABILITY);
  const quickReady = capabilities.includes(SUPERVISOR_QUICK_CAPABILITY);
  const actions = useMemo(
    () =>
      statusReady
        ? quickActions(latestStatus(items), agents).filter(
            (action) => action.kind === "allow" || quickReady,
          )
        : [],
    [items, agents, statusReady, quickReady],
  );
  const key = useMemo(() => suggestKey(items, agents), [items, agents]);
  const [suggested, setSuggested] = useState<{
    key: string;
    messages: readonly string[];
    next?: string;
  } | null>(null);
  // The next message the person dismissed with Escape, until what it is about changes.
  const [dismissed, setDismissed] = useState<string | null>(null);
  useEffect(() => {
    if (!connection || !quickReady) return;
    let live = true;
    const timer = setTimeout(() => {
      void connection
        .requestSupervisor({ kind: "suggest" }, crypto.randomUUID())
        .then((result) => {
          const read = result.outcome.status === "ok" ? result.outcome.suggestions : undefined;
          if (live)
            setSuggested(
              read?.status === "ready"
                ? { key, messages: read.messages, ...(read.next ? { next: read.next } : {}) }
                : { key, messages: [] },
            );
        })
        .catch(() => {
          if (live) setSuggested({ key, messages: [] });
        });
    }, SETTLE_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [connection, quickReady, key]);
  // Only what was written for this state: an older answer may be about what was answered since.
  const current = suggested?.key === key ? suggested : null;
  const pills = quickPills(actions, current?.messages ?? []);
  const suggestion =
    current?.next && dismissed !== key
      ? { text: current.next, dismiss: () => setDismissed(key) }
      : null;
  return { pills, suggestion };
}
