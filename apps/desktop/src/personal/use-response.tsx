import { useContext, useRef, useState } from "react";
import type { AgentPending, AnswerSurface } from "@concors/protocol";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import type { ResponseValue } from "./quick-responses";

export interface RequestProps {
  sessionId: string;
  pending: AgentPending;
  canEdit: boolean;
}

/**
 * Key every surface by request ID. Never apply a late response to the next question. `surface` is
 * where the person answers, which the other places showing the request then say.
 */
export function useResponse({
  sessionId,
  pending,
  canEdit,
  surface = "tasks",
}: RequestProps & { surface?: AnswerSurface }) {
  const connection = useContext(TerminalConnectionContext);
  const sending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const offline = connection?.state.status !== "ready";
  const disabled = !canEdit || busy || offline;
  const respond = async (value: ResponseValue) => {
    if (disabled || sending.current || !connection) return false;
    sending.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await connection.requestAgent(
        { kind: "respond", sessionId, pendingId: pending.id, ...value, surface },
        crypto.randomUUID(),
      );
      if (result.outcome.status === "error") throw new Error(result.outcome.message);
      // The session update removes the request, even if it arrives after the receipt.
      return true;
    } catch (cause) {
      sending.current = false;
      setBusy(false);
      setError(cause instanceof Error ? cause.message : "Could not send your answer.");
      return false;
    }
  };
  return {
    disabled,
    busy,
    offline,
    failure: error,
    respond,
    error: error && (
      <p role="alert" className="text-xs wrap-anywhere text-status-danger">
        {error}
      </p>
    ),
  };
}
