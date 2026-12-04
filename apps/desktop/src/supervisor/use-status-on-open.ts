import { useContext, useEffect } from "react";
import { SUPERVISOR_STATUS_CAPABILITY } from "@concors/protocol";
import { TerminalConnectionContext } from "@/terminal/connection-context";

/**
 * Tells the daemon the person opened the Supervisor (the popup over Overview, or the phone's
 * sheet): it posts a status message when something is new since they last looked, and nothing
 * otherwise. Only opening asks; nothing here runs on a timer.
 */
export function useStatusOnOpen(open: boolean) {
  const connection = useContext(TerminalConnectionContext);
  const supported =
    connection?.state.status === "ready" &&
    !!connection.state.daemon.capabilities?.includes(SUPERVISOR_STATUS_CAPABILITY);
  useEffect(() => {
    if (!open || !connection || !supported) return;
    void connection
      .requestSupervisor({ kind: "opened" }, crypto.randomUUID())
      .catch(() => undefined);
  }, [open, connection, supported]);
}
