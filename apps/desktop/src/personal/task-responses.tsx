import { useContext, useRef, useState } from "react";
import type { AgentPending } from "@concors/protocol";
import { approvalItemId } from "@/agents/approval-details";
import { useConversation } from "@/agents/conversation";
import { PendingInput } from "@/agents/pending-input";
import { Button } from "@/components/ui/button";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import type { QuickResponse, ResponseValue } from "./quick-responses";

interface RequestProps {
  sessionId: string;
  pending: AgentPending;
  canEdit: boolean;
}

/** Key both surfaces by request ID. Never apply a late response to the next question. */
function useResponse({ sessionId, pending, canEdit }: RequestProps) {
  const connection = useContext(TerminalConnectionContext);
  const sending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const disabled = !canEdit || busy || connection?.state.status !== "ready";
  const respond = async (value: ResponseValue) => {
    if (disabled || sending.current || !connection) return;
    sending.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await connection.requestAgent(
        { kind: "respond", sessionId, pendingId: pending.id, ...value },
        crypto.randomUUID(),
      );
      if (result.outcome.status === "error") throw new Error(result.outcome.message);
      // The session update removes the request, even if it arrives after the receipt.
    } catch (cause) {
      sending.current = false;
      setBusy(false);
      setError(cause instanceof Error ? cause.message : "Could not send your answer.");
    }
  };
  return {
    disabled,
    respond,
    error: error && (
      <p role="alert" className="text-xs wrap-anywhere text-status-danger">
        {error}
      </p>
    ),
  };
}

export function QuickResponses({ choices, ...props }: RequestProps & { choices: QuickResponse[] }) {
  const { disabled, respond, error } = useResponse(props);
  return (
    <div className="relative flex min-w-0 flex-wrap items-center gap-ds-1 @3xl:max-w-[30cqw]">
      {choices.map(({ label, description, value }) => (
        <Button
          key={label}
          variant="outline"
          size="sm"
          className="h-auto min-h-(--ds-size-control-sm) max-w-full wrap-anywhere whitespace-normal"
          title={description}
          disabled={disabled}
          onClick={() => void respond(value)}
        >
          {label}
        </Button>
      ))}
      {error}
    </div>
  );
}

/** Load the conversation only for the open request, so a proposed file edit shows its diff. */
export function ReviewRequest(props: RequestProps) {
  const { pending, sessionId } = props;
  const { disabled, respond, error } = useResponse(props);
  const { items } = useConversation(sessionId);
  const itemId = approvalItemId(pending);
  return (
    <>
      <PendingInput
        pending={pending}
        item={items.find((item) => item.id === itemId)}
        disabled={disabled}
        onRespond={respond}
      />
      {error}
    </>
  );
}
