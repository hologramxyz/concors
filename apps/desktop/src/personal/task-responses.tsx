import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { LoaderCircle } from "lucide-react";
import type { AgentItem, AgentPending, AgentInfo, quickChoices } from "@concors/protocol";
import { PendingInput } from "@/agents/pending-input";
import { Button } from "@/components/ui/button";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { useBusyLook } from "@/workspace/steady-save";
import type { QuickResponse, ResponseValue } from "./quick-responses";
import { useTurnPrompt } from "./turn-prompt";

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
    choices: ReturnType<typeof quickChoices>;
    /** The suggested answer to an approval, marked on its button. */
    pick: string | undefined;
    /** A quiet action that is not an answer, before the answers. */
    aside?: ReactNode;
  },
) {
  const { pending, recommended, suggested, choices, pick } = props;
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
        {props.aside}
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

/** A delivery or attachment needs the original context, so it is retried from its conversation. */
const canResend = (item: AgentItem | undefined): item is AgentItem =>
  !!item?.text.trim() && !item.origin && !item.attachments?.length;

/** Retry the actual text of a failed personal turn. When the machine could not be asked for that
 * text, the button stays and pressing it asks again first. While a slow machine is being asked, it
 * waits beside a line saying so. */
export function TryAgain({
  agent,
  canEdit,
  expectedPrompt,
}: {
  agent: AgentInfo;
  canEdit: boolean;
  expectedPrompt?: string;
}) {
  const connection = useContext(TerminalConnectionContext);
  const { prompt, looking, failed, find } = useTurnPrompt(agent);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Asking can take a while. Send nothing if the review closed or another turn began meanwhile.
  const turn = useRef<string | null>(null);
  useEffect(() => {
    turn.current = agent.turnId;
    return () => {
      turn.current = null;
    };
  }, [agent.turnId]);
  const slow = useBusyLook(looking || busy);
  // The session may have been used again since this receipt. Only retry its own prompt,
  // and never send a private machine error back through the shared conversation.
  const matches = (item: AgentItem | undefined) =>
    canResend(item) && (expectedPrompt === undefined || item.text.trim() === expectedPrompt.trim());
  const offered =
    expectedPrompt === undefined
      ? failed || canResend(prompt) || (looking && slow)
      : matches(prompt);
  if (agent.queue?.length || (!offered && !error)) return null;
  const retry = async () => {
    if (!connection || !canEdit || busy) return;
    setBusy(true);
    setError("");
    try {
      const first = await find();
      if (turn.current !== agent.turnId) {
        setBusy(false);
        return;
      }
      if (!canResend(first) || !matches(first))
        throw new Error("Open the chat to send this again.");
      const result = await connection.requestAgent(
        { kind: "send", sessionId: agent.id, text: first.text },
        crypto.randomUUID(),
      );
      if (result.outcome.status === "error") throw new Error(result.outcome.message);
    } catch (cause) {
      setBusy(false);
      setError(
        expectedPrompt !== undefined
          ? "Open the session to check the error."
          : cause instanceof Error
            ? cause.message
            : "Could not try again",
      );
    }
  };
  return (
    <>
      {error && (
        <span role="alert" className="text-xs text-status-danger">
          {error}
        </span>
      )}
      {slow && !prompt && (
        <span role="status" className="text-xs text-fg-secondary">
          Finding message…
        </span>
      )}
      {offered && (
        <Button
          disabled={!canEdit || busy || looking || connection?.state.status !== "ready"}
          aria-busy={slow || undefined}
          onClick={() => void retry()}
        >
          {slow && (
            <LoaderCircle
              className="size-ds-icon-sm animate-spin motion-reduce:animate-none"
              aria-hidden="true"
            />
          )}
          Try again
        </Button>
      )}
    </>
  );
}
