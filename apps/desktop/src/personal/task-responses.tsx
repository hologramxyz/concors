import { useContext, useRef, useState } from "react";
import type { AgentPending } from "@concors/protocol";
import { approvalItemId } from "@/agents/approval-details";
import { useConversation } from "@/agents/conversation";
import { PendingInput } from "@/agents/pending-input";
import { Button } from "@/components/ui/button";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { ReviewQuestion } from "./review-question";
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

export function ReviewRequest(props: RequestProps & { heading: string; expanded: boolean }) {
  const { pending, sessionId, heading, expanded } = props;
  const { disabled, respond, error } = useResponse(props);
  const question = pending.questions[0];
  const choices = pending.kind === "approval" && !expanded ? quickResponses(pending) : [];
  return (
    <>
      {pending.kind === "questions" &&
      pending.questions.length === 1 &&
      question &&
      !question.isSecret &&
      !question.multiSelect &&
      !question.multiline &&
      question.required !== false &&
      !question.defaultValue &&
      !pending.elicitation &&
      !!question.options?.length &&
      question.options.length < 26 ? (
        <ReviewQuestion
          question={question}
          disabled={disabled}
          submit={(label) => void respond({ answers: { [question.id]: [label] } })}
        />
      ) : choices.length ? (
        <>
          <code className="selectable rounded-lg bg-muted p-2 text-xs wrap-anywhere whitespace-pre-wrap">
            {quickCommand(pending)}
          </code>
          <div className="flex flex-wrap justify-end gap-2">
            {choices.reverse().map(({ label, value }) => (
              <Button
                key={label}
                variant={value.decision === "accept" ? "default" : "outline"}
                disabled={disabled}
                onClick={() => void respond(value)}
              >
                {label}
              </Button>
            ))}
          </div>
        </>
      ) : (
        <FullRequest
          sessionId={sessionId}
          pending={pending}
          disabled={disabled}
          onRespond={respond}
          heading={heading}
        />
      )}
      {error}
    </>
  );
}

/** Only load the conversation for full requests, so file approvals include their diff. */
function FullRequest({
  sessionId,
  pending,
  disabled,
  onRespond,
  heading,
}: {
  sessionId: string;
  pending: AgentPending;
  disabled: boolean;
  onRespond: (value: ResponseValue) => Promise<void>;
  heading: string;
}) {
  const { items } = useConversation(sessionId);
  const itemId = approvalItemId(pending);
  return (
    <PendingInput
      pending={pending}
      item={items.find((item) => item.id === itemId)}
      embeddedQuestion={pending.kind === "questions"}
      embeddedTitle={heading}
      disabled={disabled}
      onRespond={onRespond}
    />
  );
}
