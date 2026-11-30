import { useContext, useLayoutEffect, useRef, useState } from "react";
import { ChevronDown, ChevronRight, ChevronUp, MessageCircle, X } from "lucide-react";
import type { AgentPending } from "@concors/protocol";
import { approvalDetails } from "@/agents/approval-details";
import { approvalParts, approvalSummary } from "@/agents/approval-summary";
import { AgentMarkdown } from "@/agents/markdown";
import { ApprovalDetailsView, PendingInput } from "@/agents/pending-input";
import { Button } from "@/components/ui/button";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import type { OverviewRow } from "./overview-model";
import { QuickApproval } from "./quick-approval";
import { supervisorAgentName } from "./reference-context";

export function OverviewReview({
  row,
  workspace,
  sentence,
  index,
  count,
  onMove,
  onClose,
  onOpen,
  onAsk,
  canAsk,
}: {
  row: OverviewRow;
  workspace: string;
  sentence: React.ReactNode;
  index: number;
  count: number;
  onMove: (direction: number) => void;
  onClose: () => void;
  onOpen: () => void;
  /** Mentions the item's chat in the Supervisor's message, with what was selected in the card. */
  onAsk: (quote?: string) => void;
  canAsk: boolean;
}) {
  const { agent } = row;
  const pending = agent.pending[0];
  const approval = pending?.kind === "approval" ? pending : undefined;
  const details = approval ? approvalDetails(approval)?.view : null;
  const review =
    details?.kind === "command"
      ? { ...details, folder: details.folder ?? agent.directory }
      : details;
  const grants = approval && review ? approvalParts(approval).grants : [];
  const fallback = approval && !review ? approvalSummary(approval) : "";
  // A paused queue's instructions in full, as they were queued; one sent with only files is named
  // by them.
  const paused = row.needs?.action === "Queue paused";
  // A command with no words of its own is said once, in its box with where it runs: the title
  // only says what is asked.
  const commandOnce =
    !!approval &&
    !row.needs?.description &&
    !!row.needs?.code &&
    (review?.kind === "command" || !!fallback);
  const failed = row.needs?.action === "Failed";
  // Instructions still queued, in full as they were queued; one sent with only files is named by
  // them. A paused queue is about them, and a failed turn leaves them waiting behind it.
  const waiting =
    paused || failed
      ? (agent.queue ?? [])
          .map((item) => item.text.trim() || item.attachments.map((file) => file.name).join(", "))
          .filter(Boolean)
          .join("\n\n")
      : "";
  // What the agent last said before it asked or failed, as it wrote it; nothing when it said
  // nothing, or only what the title already says.
  const said = row.reply.trim();
  const plain = (text: string) => text.replace(/\s+/g, " ").trim();
  const repeats = [row.needs?.description, row.needs?.text, failed ? agent.error : undefined]
    .filter((text): text is string => !!text)
    .some((text) => plain(text) === plain(said));
  // The brief carries a reply's start; a longer one shows where it was cut.
  const message = said && !repeats ? (said.length >= REPLY_LIMIT ? `${said}…` : said) : "";
  const root = useRef<HTMLDivElement>(null);
  // The words selected in the card when "Ask Supervisor" is pressed, taken as it is pressed, before
  // anything can clear the selection.
  const quote = useRef<string | undefined>(undefined);
  const takeQuote = () => {
    const selection = window.getSelection();
    const inside = (node: Node | null) => !!node && !!root.current?.contains(node);
    quote.current =
      selection &&
      !selection.isCollapsed &&
      inside(selection.anchorNode) &&
      inside(selection.focusNode)
        ? selection.toString().trim() || undefined
        : undefined;
  };
  // Set apart from the answers as on the row; on a card with none, beside "Open chat".
  const ask = (
    <Button
      variant="ghost"
      size="xs"
      className={approval ? undefined : "ml-auto"}
      disabled={!canAsk}
      onPointerDown={takeQuote}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") takeQuote();
      }}
      onClick={() => {
        if (quote.current === undefined) takeQuote();
        onAsk(quote.current);
        quote.current = undefined;
      }}
    >
      <MessageCircle />
      Ask Supervisor
    </Button>
  );
  return (
    <div ref={root} className="flex min-h-0 min-w-0 flex-col gap-3">
      <div className="flex shrink-0 items-center gap-1">
        <span role="status" className="mr-auto text-sm">
          Needs you{" "}
          <span className="text-muted-foreground">
            {index + 1} of {count}
          </span>
        </span>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Previous item"
          disabled={index === 0}
          onClick={() => onMove(-1)}
        >
          <ChevronUp />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Next item"
          disabled={index === count - 1}
          onClick={() => onMove(1)}
        >
          <ChevronDown />
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label="Close review" onClick={onClose}>
          <X />
        </Button>
      </div>
      <div className="shrink-0 space-y-1">
        {sentence && (
          <h3
            className={
              review?.kind === "command" && !row.needs?.description
                ? "truncate text-sm font-medium"
                : "text-sm font-medium break-words"
            }
          >
            {commandOnce ? "Approve" : sentence}
          </h3>
        )}
        <p className="text-xs break-words text-muted-foreground">
          {workspace && `${workspace} / `}
          <span className="font-medium">{supervisorAgentName(agent)}</span>
        </p>
      </div>
      {message && <AgentMessage key={agent.id} text={message} />}
      {(review || fallback || waiting) && (
        <div className="flex min-h-0 flex-col" data-overview-review-details="">
          <ApprovalDetailsView
            view={review ?? { kind: "input", text: fallback || waiting }}
            prose={!!waiting}
          />
        </div>
      )}
      {grants.map((grant) => (
        <p key={grant} className="text-xs break-words text-muted-foreground">
          {grant}
        </p>
      ))}
      {approval?.plan && <p className="text-sm break-words whitespace-pre-wrap">{approval.plan}</p>}
      {pending?.kind === "questions" && (
        <QuestionAnswer
          key={pending.id}
          sessionId={agent.id}
          pending={pending}
          title={row.needs?.text}
        />
      )}
      <div className="flex shrink-0 flex-wrap items-center gap-x-5 gap-y-2">
        {approval && <QuickApproval key={approval.id} agent={agent} pending={approval} />}
        {ask}
        <Button
          variant="outline"
          size="xs"
          className={approval ? "ml-auto" : undefined}
          onClick={onOpen}
        >
          Open chat
        </Button>
      </div>
    </div>
  );
}

/** The protocol's cap on a brief's reply. */
const REPLY_LIMIT = 1200;

/**
 * The agent's own words, as its chat renders them, folded to six lines with a chevron that opens
 * them in place, as a Supervisor chat row folds a reply. Selectable, to quote from. It gives way
 * first when the card runs out of room, so the answers below it stay in reach.
 */
function AgentMessage({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const [clamped, setClamped] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = body.current;
    if (!element || open) return;
    const check = () => setClamped(element.scrollHeight > element.clientHeight + 1);
    check();
    const observer = new ResizeObserver(check);
    observer.observe(element);
    return () => observer.disconnect();
  }, [open, text]);
  return (
    <div className="chat-scroll selectable flex min-h-0 shrink overflow-y-auto">
      <div className="flex min-w-0 flex-1 items-start gap-1">
        <div
          ref={body}
          data-overview-review-message=""
          className={`min-w-0 flex-1 text-sm break-words text-foreground ${open ? "" : "line-clamp-6"}`}
        >
          <AgentMarkdown>{text}</AgentMarkdown>
        </div>
        {(clamped || open) && (
          <button
            type="button"
            aria-expanded={open}
            aria-label={open ? "Fold message" : "Show whole message"}
            onClick={() => setOpen((value) => !value)}
            className="mobile-hit-area mt-1 flex shrink-0 items-center rounded-sm text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <ChevronRight
              className={`size-3 transition-transform motion-reduce:transition-none ${open ? "rotate-90" : ""}`}
            />
          </button>
        )}
      </div>
    </div>
  );
}

function QuestionAnswer({
  sessionId,
  pending,
  title,
}: {
  sessionId: string;
  pending: AgentPending;
  /** The card's title, which a single question is. */
  title: string | undefined;
}) {
  const connection = useContext(TerminalConnectionContext);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <PendingInput
        pending={pending}
        embeddedQuestion
        embeddedTitle={title}
        disabled={busy || connection?.state.status !== "ready"}
        onRespond={async (value) => {
          if (!connection || busy) return;
          setBusy(true);
          setError(null);
          try {
            const result = await connection.requestAgent(
              { kind: "respond", sessionId, pendingId: pending.id, ...value },
              crypto.randomUUID(),
            );
            if (result.outcome.status === "error") throw new Error(result.outcome.message);
          } catch (cause) {
            setError(cause instanceof Error ? cause.message : "Could not answer");
            setBusy(false);
          }
        }}
      />
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </>
  );
}
