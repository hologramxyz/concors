import { useContext, useEffect, useMemo } from "react";
import { SUPERVISOR_STATUS_CAPABILITY } from "@concors/protocol";
import { useAgents } from "@/agents/context";
import { TerminalConnectionContext } from "@/terminal/connection-context";

/** How long things stay still before a change while it is open makes one answer of it. */
export const STATUS_SETTLE_MS = 1500;

/**
 * Tells the daemon the person opened the Supervisor (the popup over Overview, or the phone's
 * sheet): it answers with what changed when something is new since they last looked, and nothing
 * otherwise. While it stays open, a change (a chat asking, failing, pausing or finishing) asks
 * again once things have been still for a moment, so a batch of changes makes one answer. Nothing
 * here runs on a timer: only opening and a change ask.
 */
export function useStatusOnOpen(open: boolean) {
  const connection = useContext(TerminalConnectionContext);
  const agents = useAgents();
  const supported =
    connection?.state.status === "ready" &&
    !!connection.state.daemon.capabilities?.includes(SUPERVISOR_STATUS_CAPABILITY);
  // What an answer is about, as one string: what waits on the person and what finished unseen.
  const news = useMemo(
    () =>
      agents
        .filter((agent) => !agent.supervisor)
        .flatMap((agent) => [
          ...agent.pending.map((p) => `${agent.id}:${p.id}`),
          ...(agent.status === "failed" ? [`${agent.id}:failed:${agent.turnId}`] : []),
          ...(agent.queuePaused && agent.queue?.length ? [`${agent.id}:paused`] : []),
          ...(agent.attention?.kind === "done" && !agent.attention.seen
            ? [`${agent.id}:done:${agent.turnId}`]
            : []),
        ])
        .sort()
        .join(" "),
    [agents],
  );
  useEffect(() => {
    if (!open || !connection || !supported) return;
    void connection
      .requestSupervisor({ kind: "opened" }, crypto.randomUUID())
      .catch(() => undefined);
  }, [open, connection, supported]);
  // While open: once a batch of changes settles, one more look. The daemon posts only when it
  // holds something new.
  const first = useMemo(() => ({ news }), [open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open || !connection || !supported || news === first.news) return;
    const timer = setTimeout(() => {
      void connection
        .requestSupervisor({ kind: "opened" }, crypto.randomUUID())
        .catch(() => undefined);
    }, STATUS_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [open, connection, supported, news, first]);
}
