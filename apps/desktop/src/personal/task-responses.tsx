import { useContext, useRef, useState, type ReactNode } from "react";
import type { AgentPending, AgentInfo, quickChoices } from "@concors/protocol";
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
    <div className="relative flex min-w-0 flex-wrap items-center gap-ds-2 @3xl:max-w-[30cqw]">
      {choices.map(({ label, description, value }) => (
        <Button
          key={label}
          variant="outline"
          size="sm"
          className="h-auto min-h-(--ds-size-control-sm) max-w-full rounded-ds-sm wrap-anywhere whitespace-normal"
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

/** The foot of the popup, 24 under the options: the primary answer last, at the right, with any other
 * beside it. It stays in view while a long request scrolls. */
export function ReviewActions({
  children,
  alignStart = false,
  sticky = true,
}: {
  children: ReactNode;
  alignStart?: boolean;
  sticky?: boolean;
}) {
  return (
    <div
      data-overview-review-actions=""
      className={`${sticky ? "sticky bottom-0" : ""} -mx-ds-6 flex shrink-0 flex-wrap items-center gap-ds-2 bg-(--ds-glass-solid) px-ds-6 pt-ds-2 pb-ds-6 pointer-coarse:[&_button]:min-h-(--ds-size-touch) ${alignStart ? "justify-start" : "justify-end"}`}
    >
      {children}
    </div>
  );
}

/** DK's answer controls use the same receipt and read-only checks as the card.
 * Plans and changes of permissions stay in the original chat. */
export function ReviewRequest(
  props: RequestProps & {
    recommended: string | undefined;
    suggested: string | undefined;
    onOpen: () => void;
    choices: ReturnType<typeof quickChoices>;
    /** The suggested answer to an approval, marked on its button. */
    pick: string | undefined;
  },
) {
  const { pending, recommended, suggested, onOpen, choices, pick } = props;
  const picked = pick && (/^allow$/i.test(pick) ? "accept" : "decline");
  const { disabled, respond, error } = useResponse(props);
  const [actions, setActions] = useState<HTMLDivElement | null>(null);
  const question =
    pending.kind === "questions" &&
    !pending.elicitation &&
    !pending.questions.some((q) => q.isSecret);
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
      {error}
      <ReviewActions>
        <Button variant="outline" onClick={onOpen}>
          Open chat
        </Button>
        {question ? (
          <div ref={setActions} className="flex flex-wrap items-center gap-ds-2" />
        ) : choices ? (
          [choices.decline, choices.allow].map(({ label, decision, actionId }) => (
            <Button
              key={decision}
              variant={decision === "accept" ? "default" : "ghost"}
              disabled={disabled}
              onClick={() => void respond({ decision, ...(actionId ? { actionId } : {}) })}
            >
              {label}
              {decision === picked && (
                <span data-recommended="" className="text-xs font-normal">
                  Recommended
                </span>
              )}
            </Button>
          ))
        ) : null}
      </ReviewActions>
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
        <span role="alert" className="text-xs text-status-danger">
          {error}
        </span>
      )}
      <Button variant="outline" onClick={onOpen}>
        Open chat
      </Button>
      <Button
        disabled={!canEdit || busy || connection?.state.status !== "ready"}
        onClick={() => void retry()}
      >
        Try again
      </Button>
    </>
  );
}
