import { useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronDown, ChevronUp, FileDiff, MessageCircle, X } from "lucide-react";
import { changedFilesLabel, hasChosenChatName, type AgentPending } from "@concors/protocol";
import { cn } from "cn";
import { approvalDetails } from "@/agents/approval-details";
import { approvalParts, approvalSummary } from "@/agents/approval-summary";
import { ApprovalDetailsView, PendingInput } from "@/agents/pending-input";
import { Button } from "@/components/ui/button";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { plainParagraphs, useExplanation } from "./explanation";
import { trimClampEnd } from "./finished-notice";
import { stepKeysBusy } from "./step-keys";
import { changedFiles, type OverviewRow } from "./overview-model";
import { shortAge } from "@/lib/format-date";
import { QuickApproval } from "./quick-approval";
import { supervisorAgentName } from "./reference-context";

export function OverviewReview({
  row,
  workspace,
  sentence,
  short,
  index,
  count,
  onMove,
  onClose,
  onOpen,
  onAsk,
  canAsk,
  showAsk = true,
  canAnswer = true,
  now,
  onReviewChanges,
}: {
  row: OverviewRow;
  workspace: string;
  sentence: React.ReactNode;
  /** A path in the request box as shown (see `cardPath`); the full one is its tooltip. */
  short: (path: string) => string;
  index: number;
  count: number;
  onMove: (direction: number) => void;
  onClose: () => void;
  /** Opens the item's chat, from its name. */
  onOpen: () => void;
  /** Mentions the item's chat in the Supervisor's message, with what was selected in the card. */
  onAsk: (quote?: string) => void;
  canAsk: boolean;
  /** Whether Ask Supervisor is offered at all: a teammate has no Supervisor. */
  showAsk?: boolean;
  /** Whether this person may answer the request (Steer on the chat, or the owner). */
  canAnswer?: boolean;
  /**
   * Overview's page: the chat line then says how many files it changed, which opens Review
   * changes, and how long ago it last changed, as the item's card does.
   */
  now?: number;
  onReviewChanges?: () => void;
}) {
  const { agent } = row;
  const named = hasChosenChatName(agent);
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
  const failed = row.needs?.action === "Failed";
  // In the agent's message's place: a small model's plain words on what this item is, with a
  // loading line while they are written (see "explain").
  const explanation = useExplanation(agent, failed ? "failed" : paused ? "paused" : "request");
  const item = `${agent.id}:${pending?.id ?? ""}:${row.needs?.action ?? ""}:${agent.turnId ?? ""}`;
  // What replaces the loading line fades in; what was there from the start simply shows.
  const [waited, setWaited] = useState<string | null>(null);
  if (explanation.status === "pending" && waited !== item) setWaited(item);
  const fade = waited === item;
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
  // The keyboard's up and down arrows step through the items as the buttons do, unless someone is
  // typing (an answer, a note) or a menu has the arrows.
  const move = useRef({ index, count, onMove });
  useLayoutEffect(() => {
    move.current = { index, count, onMove };
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
      if (
        event.defaultPrevented ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey
      )
        return;
      if (stepKeysBusy(event.target)) return;
      // Another dialog open over Overview, such as Share, keeps its own keys.
      const target = event.target as Partial<Pick<Element, "closest">> | null;
      const dialog = target?.closest?.("[role='dialog']");
      if (dialog && dialog !== root.current?.closest("[role='dialog']")) return;
      const { index, count, onMove } = move.current;
      const direction = event.key === "ArrowUp" ? -1 : 1;
      if (index + direction < 0 || index + direction > count - 1) return;
      event.preventDefault();
      onMove(direction);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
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
  // Where a question's own answer goes, at the start of the card's one row of actions.
  const [answers, setAnswers] = useState<HTMLDivElement | null>(null);
  // Quiet, with its icon, at the right edge, as on the row.
  const ask = (
    <button
      type="button"
      disabled={!canAsk}
      className="mobile-hit-area ml-auto flex items-center gap-1 rounded text-xs text-muted-foreground outline-none hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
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
      <MessageCircle className="size-3.5" />
      <span className="[text-box:trim-both_cap_alphabetic]">Ask Supervisor</span>
    </button>
  );
  return (
    <div ref={root} className="flex min-h-0 min-w-0 flex-col gap-4">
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
        {sentence && <h3 className="text-base font-medium break-words">{sentence}</h3>}
        {/* The chat's name is the way to it, linked as a Supervisor chat notice row links it. One
            that only has its automatic name, its first message, keeps to one line cut with an
            ellipsis, as the sidebar shows it. */}
        <p
          data-overview-review-chat=""
          className={cn(
            "text-xs text-muted-foreground",
            named ? "break-words" : "flex min-w-0 whitespace-pre",
          )}
        >
          {workspace && `${workspace} / `}
          <button
            type="button"
            role="link"
            onClick={onOpen}
            className={cn(
              "text-link rounded-sm text-left underline underline-offset-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
              named ? "break-words" : "min-w-0 truncate",
            )}
          >
            {supervisorAgentName(agent)}
          </button>
          {now !== undefined && (
            <span className="ml-4 inline-flex flex-wrap items-center gap-x-4 whitespace-nowrap">
              {onReviewChanges && changedFiles(agent) > 0 && (
                <button
                  type="button"
                  onClick={onReviewChanges}
                  className="inline-flex items-center gap-1 rounded underline-offset-2 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <FileDiff className="size-3.5" aria-hidden="true" />
                  {changedFilesLabel(changedFiles(agent))}
                </button>
              )}
              <span className="tabular-nums">{shortAge(agent.updatedAt, now)}</span>
            </span>
          )}
        </p>
      </div>
      {explanation.status === "pending" ? (
        <span
          data-overview-review-explanation-loading=""
          aria-hidden="true"
          className="block h-5 shrink-0 rounded bg-muted/60 motion-safe:animate-pulse"
        />
      ) : explanation.status === "ready" ? (
        <PlainMessage key={`${agent.id}:explanation`} text={explanation.text} explanation fade />
      ) : (
        message && <PlainMessage key={agent.id} text={message} fade={fade} />
      )}
      {(review || fallback || waiting) && (
        <div className="flex min-h-0 flex-col" data-overview-review-details="">
          <ApprovalDetailsView
            view={review ?? { kind: "input", text: fallback || waiting }}
            prose={!!waiting}
            short={short}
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
          actions={answers}
          disabled={!canAnswer}
        />
      )}
      {/* The card's one row of actions, laid out as its row's: the answers from the left, and
          asking the Supervisor at the right edge. */}
      <div
        data-overview-review-actions=""
        className="-mx-5 flex shrink-0 flex-wrap items-center gap-x-5 gap-y-2 border-t px-5 pt-4"
      >
        {/* A paused queue is resumed in its chat, which this opens, as its row's button does. */}
        {paused && (
          <Button size="xs" variant="outline" onClick={onOpen}>
            Review queue
          </Button>
        )}
        {approval && (
          <QuickApproval key={approval.id} agent={agent} pending={approval} disabled={!canAnswer} />
        )}
        {pending?.kind === "questions" && (
          <div ref={setAnswers} className="flex flex-wrap items-center gap-1.5" />
        )}
        {showAsk && ask}
      </div>
    </div>
  );
}

/** The protocol's cap on a brief's reply. */
const REPLY_LIMIT = 1200;

/**
 * The item's explanation, or the agent's own words in its place, as plain text: its paragraphs
 * without headings, lists, emphasis or links. At most four lines of it as rendered, cut after a
 * word; the rest is in the chat, which its name opens. Selectable, to quote from.
 */
function PlainMessage({
  text,
  explanation = false,
  fade = false,
}: {
  text: string;
  /** The written explanation, rather than the agent's message. */
  explanation?: boolean;
  /** It took the loading line's place, so it fades in. */
  fade?: boolean;
}) {
  const body = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = body.current;
    if (!element) return;
    let restore: (() => void) | null = null;
    const check = () => {
      restore?.();
      restore = element.scrollHeight > element.clientHeight + 1 ? trimClampEnd(element, 4) : null;
    };
    check();
    const observer = new ResizeObserver(check);
    observer.observe(element);
    return () => {
      observer.disconnect();
      restore?.();
    };
  }, [text]);
  return (
    <div
      ref={body}
      {...(explanation
        ? { "data-overview-review-explanation": "" }
        : { "data-overview-review-message": "" })}
      className={`selectable line-clamp-4 min-w-0 shrink-0 text-sm break-words text-foreground${fade ? "duration-200 motion-safe:animate-in motion-safe:fade-in-0" : ""}`}
    >
      <div className="chat-markdown min-w-0 break-words">
        {plainParagraphs(text).map((paragraph, index) => (
          <p key={index}>{paragraph}</p>
        ))}
      </div>
    </div>
  );
}

function QuestionAnswer({
  sessionId,
  pending,
  title,
  actions,
  disabled = false,
}: {
  sessionId: string;
  pending: AgentPending;
  /** The card's title, which a single question is. */
  title: string | undefined;
  /** Where its answers go, in the card's row of actions. */
  actions: HTMLElement | null;
  disabled?: boolean;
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
        embeddedActions={actions}
        disabled={disabled || busy || connection?.state.status !== "ready"}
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
