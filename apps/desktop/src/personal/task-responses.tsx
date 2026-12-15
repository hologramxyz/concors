import { useContext, useRef, useState } from "react";
import type { AgentPending, AgentInfo } from "@concors/protocol";
import { useConversation } from "@/agents/conversation";
import { PendingInput } from "@/agents/pending-input";
import { Button } from "@/components/ui/button";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import {
  quickCommand,
  quickResponses,
  type QuickResponse,
  type ResponseValue,
} from "./quick-responses";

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
      <p role="alert" className="text-xs wrap-anywhere text-destructive">
        {error}
      </p>
    ),
  };
}

export function QuickResponses({ choices, ...props }: RequestProps & { choices: QuickResponse[] }) {
  const { disabled, respond, error } = useResponse(props);
  return (
    <div className="relative flex min-w-0 flex-wrap items-center gap-1.5 @3xl:max-w-[30cqw]">
      {choices.map(({ label, description, value }) => (
        <Button
          key={label}
          variant="outline"
          size="xs"
          className="h-auto min-h-6 max-w-full wrap-anywhere whitespace-normal"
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

/** DK's answer controls use the same receipt and read-only checks as the card.
 * Complex approvals stay in the original chat with their full scope and diffs. */
export function ReviewRequest(
  props: RequestProps & {
    recommended: string | undefined;
    suggested: string | undefined;
    onOpen: () => void;
    showCommand: boolean;
    expanded: boolean;
  },
) {
  const { pending, recommended, suggested, onOpen, showCommand, expanded } = props;
  const { disabled, respond, error } = useResponse(props);
  const [actions, setActions] = useState<HTMLDivElement | null>(null);
  const choices = pending.kind === "approval" ? quickResponses(pending) : [];
  const question =
    pending.kind === "questions" &&
    !pending.elicitation &&
    !pending.questions.some((q) => q.isSecret);
  const command = choices.length && showCommand && !expanded ? quickCommand(pending) : null;
  return (
    <>
      {question && (
        <PendingInput
          pending={pending}
          embeddedQuestion
          plain
          embeddedActions={actions}
          recommended={recommended}
          suggested={suggested}
          disabled={disabled}
          onRespond={respond}
        />
      )}
      {command && (
        <code className="selectable rounded-lg bg-muted p-2 text-xs wrap-anywhere whitespace-pre-wrap">
          {command}
        </code>
      )}
      {error}
      <div
        data-overview-review-actions=""
        className="sticky bottom-0 -mx-5 -mt-2 flex shrink-0 flex-wrap items-center justify-end gap-2 bg-popover px-5 pt-2 pb-5"
      >
        {question ? (
          <div ref={setActions} className="flex flex-wrap items-center gap-1.5" />
        ) : choices.length ? (
          choices.reverse().map(({ label, value }) => (
            <Button
              key={label}
              size="xs"
              variant={value.decision === "accept" ? "default" : "outline"}
              disabled={disabled}
              onClick={() => void respond(value)}
            >
              {label}
            </Button>
          ))
        ) : (
          <Button variant="outline" onClick={onOpen}>
            Open chat
          </Button>
        )}
      </div>
    </>
  );
}

/** Retry the actual text of a failed personal turn. A delivery or attachment
 * needs the original context, so take the person back to that conversation. */
export function TryAgain({
  agent,
  canEdit,
  onOpen,
}: {
  agent: AgentInfo;
  canEdit: boolean;
  onOpen: () => void;
}) {
  const connection = useContext(TerminalConnectionContext);
  const { items } = useConversation(agent.id);
  const first = items.find((item) => item.turnId === agent.turnId && item.kind === "user");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!first?.text.trim() || first.origin || first.attachments?.length || agent.queue?.length)
    return (
      <Button variant="outline" onClick={onOpen}>
        Open chat
      </Button>
    );
  const retry = async () => {
    if (!connection || !canEdit || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await connection.requestAgent(
        { kind: "send", sessionId: agent.id, text: first.text },
        crypto.randomUUID(),
      );
      if (result.outcome.status === "error") throw new Error(result.outcome.message);
    } catch (cause) {
      setBusy(false);
      setError(cause instanceof Error ? cause.message : "Could not try again");
    }
  };
  return (
    <>
      {error && (
        <span role="alert" className="text-xs text-destructive">
          {error}
        </span>
      )}
      <Button
        size="xs"
        disabled={!canEdit || busy || connection?.state.status !== "ready"}
        onClick={() => void retry()}
      >
        Try again
      </Button>
    </>
  );
}
