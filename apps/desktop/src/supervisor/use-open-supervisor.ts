import { useContext, useEffect, useState } from "react";
import { SUPERVISOR_CAPABILITY } from "@concors/protocol";
import { TerminalConnectionContext } from "@/terminal/connection-context";

/**
 * Asks this machine to open its Supervisor chat. Its page does, and so does Overview for the
 * owner: a phone shows the Supervisor on a page of its own, and asking about a card from Overview
 * needs the chat open before anyone visits that page. Opening an open Supervisor changes nothing.
 */
export function useOpenSupervisor(connected: boolean, enabled = true) {
  const connection = useContext(TerminalConnectionContext);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const supported =
    connection?.state.status === "ready" &&
    !!connection.state.daemon.capabilities?.includes(SUPERVISOR_CAPABILITY);
  useEffect(() => {
    if (!enabled || !connection || !connected || !supported) return;
    let current = true;
    void connection
      .requestSupervisor({ kind: "open" }, crypto.randomUUID())
      .then((result) => {
        if (!current) return;
        if (result.outcome.status === "error") throw new Error(result.outcome.message);
        setError(null);
      })
      .catch((cause: unknown) => {
        if (current) setError(cause instanceof Error ? cause.message : "Could not open Supervisor");
      });
    return () => {
      current = false;
    };
  }, [connection, connected, supported, enabled, attempt]);
  return { error, supported, retry: () => setAttempt((n) => n + 1) };
}
