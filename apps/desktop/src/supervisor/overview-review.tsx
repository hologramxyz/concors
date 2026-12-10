import { useContext, useLayoutEffect, useRef, useState } from "react";
import { ChevronDown, ChevronUp, Ellipsis, X } from "lucide-react";
import type { AgentPending } from "@concors/protocol";
import { cn } from "cn";
import { approvalDetails } from "@/agents/approval-details";
import { approvalParts, approvalSummary } from "@/agents/approval-summary";
import { ApprovalDetailsView, ApprovalReview, PendingInput } from "@/agents/pending-input";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { supervisorExplainKey } from "@concors/protocol";
import { pickOf, plainParagraphs, useExplanation, withoutFiller } from "./explanation";
import { trimClampEnd } from "./finished-notice";
import type { OverviewRow } from "./overview-model";
import { QuickApproval } from "./quick-approval";
import { quickChoices } from "./quick-choices";
import { TryAgain } from "./try-again";
import { supervisorAgentName } from "./reference-context";

/**
 * What a Needs you item waits on, and its answers. In the Needs you dialog: a header that steps
 * through the items, its title, its chat with how long it has waited, then what it is and its
 * answers. `inline`, under a Supervisor update that already says what it needs: only the written
 * explanation (nothing while there is none), then the request: a command or a change behind "Show
 * command" or "Show changes", closed at first as in the dialog, anything else shown at once; or a
 * question's choices with their answer.
 */
export function OverviewReview({
  row,
  workspace = "",
  title = "",
  lead = "",
  short,
  index = 0,
  count = 1,
  onMove,
  onClose,
  onOpen,
  waited = "",
  step,
  inline = false,
  quiet = false,
  showPick = true,
}: {
  row: OverviewRow;
  workspace?: string;
  /** What it needs, in one short line (see `reviewTitle`). */
  title?: string;
  /** In the dialog, a question's words besides its question sentence, which lead its body. */
  lead?: string;
  /** A path in the request box as shown; the full one stays in its tooltip. */
  short: (path: string) => string;
  index?: number;
  count?: number;
  onMove?: (direction: number) => void;
  onClose?: () => void;
  /** Under a Supervisor update, rather than in the dialog. */
  inline?: boolean;
  /** Inline, the explanation muted: under a Supervisor update, whose to-do leads in full ink. */
  quiet?: boolean;
  /** The Supervisor's pick, one muted line; left out where the row above already says it. */
  showPick?: boolean;
  /** Opens the item's chat, from its name. */
  onOpen: () => void;
  /** In the dialog, how long it has waited, after the chat's name. */
  waited?: string;
  /** In the dialog, the item shown and the way the person stepped to it, if they did. */
  step?: { key: string; direction: "next" | "previous" | undefined } | undefined;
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
  const failed = row.needs?.action === "Failed";
  const error = failed ? (agent.error?.trim() ?? "") : "";
  // A small model's plain words on what this item is (see "explain").
  const explanation = useExplanation(agent, failed ? "failed" : paused ? "paused" : "request");
  const pick = showPick ? pickOf(explanation) : undefined;
  // The pick the question's choices mark "Recommended", when it is one of them; in the dialog, any
  // other pick is said as the body's last sentence.
  const recommended =
    pending?.kind === "questions" &&
    supervisorExplainKey(agent, "request") === `${agent.id}:${pending.id}`
      ? pickOf(explanation)
      : undefined;
  const marked =
    !!recommended &&
    !!pending?.questions[0]?.options?.some((option) => option.label === recommended);
  const pickLine = !inline && pick && !marked ? `My pick: ${pick}` : "";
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
  // In the dialog, the explanation without the generic sentences any item could have ("It has a
  // question for you."), when the item has words of its own: the rest of its question, the
  // explanation's other sentences, or the agent's message in their place. With nothing else to
  // say, the generic sentences stay.
  const written = explanation.status === "ready" ? explanation.text : "";
  const specific = withoutFiller(written);
  const explained = specific || (lead || message ? "" : written);
  // Where a question's own answer goes, at the start of the card's one row of actions.
  const [answers, setAnswers] = useState<HTMLDivElement | null>(null);
  // What the details control is called: what it shows, when it is a command or a change.
  const command = review?.kind === "command" || (!!approval && !review && !!row.needs?.code);
  const change = review?.kind === "write" || review?.kind === "edit";
  const detailsLabel = command ? "Show command" : change ? "Show changes" : "Show details";
  const hasDetails = !!(review || fallback || waiting || error);
  // In the dialog the raw request shows only when asked for from its menu, under the body, for the
  // item it was asked for: closed again for the next one, and the next time the dialog opens.
  const itemKey = `${agent.id}:${pending?.id ?? agent.turnId ?? ""}`;
  const [shownFor, setShownFor] = useState<string | null>(null);
  const shown = shownFor === itemKey;
  // What it holds: the request's own box, a failure's whole error, and what it may grant.
  const request = (
    <>
      {error && <ApprovalDetailsView view={{ kind: "input", text: error }} />}
      {(review || fallback || waiting) && (
        <ApprovalDetailsView
          view={review ?? { kind: "input", text: fallback || waiting }}
          prose={!!waiting}
          short={short}
        />
      )}
      {grants.map((grant) => (
        <p key={grant} className="text-xs break-words text-muted-foreground">
          {grant}
        </p>
      ))}
    </>
  );
  return (
    <div className={cn("flex min-h-0 min-w-0 flex-col", inline ? "gap-2.5" : "gap-4")}>
      {!inline && (
        <div className="flex shrink-0 items-center gap-1">
          {/* A label, at the body's size: the item's title under it leads. */}
          <span role="status" className="mr-auto text-ui font-medium text-foreground">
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
            onClick={() => onMove?.(-1)}
          >
            <ChevronUp />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Next item"
            disabled={index === count - 1}
            onClick={() => onMove?.(1)}
          >
            <ChevronDown />
          </Button>
          {(hasDetails || !agent.supervisor) && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" aria-label="More actions">
                  <Ellipsis />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                {hasDetails && (
                  <DropdownMenuItem onSelect={() => setShownFor(shown ? null : itemKey)}>
                    {shown ? detailsLabel.replace(/^Show/, "Hide") : detailsLabel}
                  </DropdownMenuItem>
                )}
                {!agent.supervisor && (
                  <DropdownMenuItem onSelect={onOpen}>Open chat</DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <Button variant="ghost" size="icon-sm" aria-label="Close review" onClick={onClose}>
            <X />
          </Button>
        </div>
      )}
      {/* What it is and its answers. Stepping to another item in the dialog slides them in from
          the side it came from, under the header, which holds still; not under Reduce Motion. */}
      <div
        key={step?.key}
        data-overview-review-step={inline ? undefined : (step?.direction ?? "none")}
        className={cn(
          inline ? "contents" : "flex min-h-0 min-w-0 flex-col gap-4",
          !inline && step?.direction && "duration-200 motion-safe:animate-in motion-safe:fade-in-0",
          !inline && step?.direction === "next" && "motion-safe:slide-in-from-bottom-2",
          !inline && step?.direction === "previous" && "motion-safe:slide-in-from-top-2",
        )}
      >
        {!inline && (
          // The title and its line underneath read as one block: the smallest step between them.
          <div className="flex shrink-0 flex-col gap-1">
            {/* The most prominent words in the popup: the dialog title's size, semibold. */}
            {title && (
              <h3 className="font-heading line-clamp-2 text-base leading-snug font-semibold break-words text-foreground">
                {title}
              </h3>
            )}
            {/* Its workspace, and the chat's name, the way to it, linked as a Supervisor chat notice
            row links it. The Supervisor's own item has neither. */}
            {!agent.supervisor && (
              <p className="flex min-w-0 items-baseline gap-x-2 text-xs whitespace-nowrap text-muted-foreground">
                {workspace && <span className="shrink-0">{workspace}</span>}
                <button
                  type="button"
                  role="link"
                  onClick={onOpen}
                  className="text-link min-w-0 truncate rounded-sm text-left underline underline-offset-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  {supervisorAgentName(agent)}
                </button>
                {waited && (
                  <span data-overview-review-waited="" className="shrink-0">
                    {waited}
                  </span>
                )}
              </p>
            )}
          </div>
        )}
        {/* What it is, why and what happens next, in a small model's plain words: in place of the
          agent's last message, with a loading line while it is written. Without one, as before; none
          at all for a question whose explanation would only restate it. */}
        {inline ? (
          // Under the row only what was written for it: no loading line, no fallback.
          explanation.status === "ready" && (
            <p
              data-overview-review-explanation=""
              // The List's body text, as the row above it.
              className={cn(
                "selectable shrink-0 text-ui break-words",
                quiet ? "text-muted-foreground" : "text-foreground",
              )}
            >
              {explanation.text}
            </p>
          )
        ) : (
          // The body: the rest of a question's words, then the written explanation (with a loading
          // line while it is written; without one, or with only generic sentences, the agent's own
          // words), and the Supervisor's pick as its last sentence, unless a choice is already
          // marked "Recommended".
          <div data-overview-review-body="" className="flex shrink-0 flex-col gap-2 empty:hidden">
            {lead && <p className="selectable text-ui break-words text-foreground">{lead}</p>}
            {explanation.status === "pending" ? (
              // Two quiet lines where the explanation will be, as tall as one of two lines, so
              // nothing under it moves when it arrives.
              <span
                data-overview-review-explanation-loading=""
                aria-hidden="true"
                className="flex h-10 shrink-0 flex-col justify-center gap-1.5"
              >
                <span className="block h-3.5 w-full rounded bg-muted/60 motion-safe:animate-pulse" />
                <span className="block h-3.5 w-2/3 rounded bg-muted/60 motion-safe:animate-pulse" />
              </span>
            ) : explained ? (
              <p
                key={agent.id}
                data-overview-review-explanation=""
                className="selectable shrink-0 text-ui break-words text-foreground duration-200 motion-safe:animate-in motion-safe:fade-in-0"
              >
                {explained}
                {pickLine && (
                  <>
                    {" "}
                    <span data-supervisor-pick="">{pickLine}</span>
                  </>
                )}
              </p>
            ) : (
              <>
                {explanation.status !== "skipped" && message && (
                  <PlainMessage key={agent.id} text={message} />
                )}
                {pickLine && (
                  <p className="selectable text-ui break-words text-foreground">
                    <span data-supervisor-pick="">{pickLine}</span>
                  </p>
                )}
              </>
            )}
          </div>
        )}
        {/* Under a Supervisor update, the pick is one muted line; nothing is answered for the
          person. */}
        {inline && pick && (
          <p data-supervisor-pick="" className="shrink-0 text-xs break-words text-muted-foreground">
            My pick: {pick}
          </p>
        )}
        {/* The request itself (a command, a change, a file, what waits in a paused queue) and a
          failure's whole error. Under a Supervisor update, behind "Show command", "Show changes"
          or "Show details", closed at first (what is no request's raw input shows at once); in the
          dialog, never in its main view: only once asked for from its menu, under the body. */}
        {hasDetails &&
          (inline ? (
            <div className="flex min-h-0 flex-col" data-overview-review-details="">
              {!approval ? (
                <div className="flex min-h-0 flex-col gap-2">{request}</div>
              ) : (
                <ApprovalReview label={detailsLabel}>
                  <div className="flex min-h-0 flex-col gap-2 pt-2">{request}</div>
                </ApprovalReview>
              )}
            </div>
          ) : (
            shown && (
              <div className="flex min-h-0 flex-col gap-2" data-overview-review-details="">
                {request}
              </div>
            )
          ))}
        {approval?.plan && (
          <p className="text-ui break-words whitespace-pre-wrap">{approval.plan}</p>
        )}
        {pending?.kind === "questions" && (
          <QuestionAnswer
            key={pending.id}
            sessionId={agent.id}
            pending={pending}
            title={row.needs?.text}
            actions={answers}
            frameless={inline}
            plain={!inline}
            recommended={recommended}
          />
        )}
        {/* Under a row, a question's answer right under its choices; asking is on the row's line. */}
        {inline && pending?.kind === "questions" && (
          <div ref={setAnswers} className="flex flex-wrap items-center gap-1.5" />
        )}
        {/* Its buttons at the bottom right, apart from what is above by spacing alone: a question's
          "Confirm", an approval's "Decline" then "Allow once", a failure's "Try again". */}
        {!inline && (
          <div
            data-overview-review-actions=""
            className="flex shrink-0 flex-wrap items-center justify-end gap-2"
          >
            {/* A paused queue is resumed in its chat, which this opens, as its row's button does. */}
            {paused && (
              <Button variant="outline" onClick={onOpen}>
                Review queue
              </Button>
            )}
            {approval && (
              <QuickApproval
                key={approval.id}
                agent={agent}
                pending={approval}
                emphasis={false}
                declineFirst
              />
            )}
            {/* A plan or a change of permissions is decided in its chat, as its card says. */}
            {approval && !quickChoices(approval) && (
              <Button variant="outline" onClick={onOpen}>
                Open chat
              </Button>
            )}
            {failed && <TryAgain key={agent.turnId ?? agent.id} agent={agent} />}
            {pending?.kind === "questions" && (
              <div ref={setAnswers} className="flex flex-wrap items-center gap-1.5" />
            )}
          </div>
        )}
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
      className={`selectable line-clamp-4 min-w-0 shrink-0 text-ui break-words text-foreground${fade ? "duration-200 motion-safe:animate-in motion-safe:fade-in-0" : ""}`}
    >
      {/* Its paragraphs a small step apart, as the body's are. */}
      <div className="min-w-0 space-y-2 break-words">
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
  frameless = false,
  plain = false,
  recommended,
}: {
  sessionId: string;
  pending: AgentPending;
  /** The card's title, which a single question is. */
  title: string | undefined;
  /** Where its answers go, in the card's row of actions. */
  actions: HTMLElement | null;
  /** Straight on an open row's card, without the frame the dialog gives it. */
  frameless?: boolean;
  /** In the Needs you dialog: plain rows with letter keys (see `PendingInput`). */
  plain?: boolean;
  /** The Supervisor's pick among its choices. */
  recommended?: string | undefined;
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
        frameless={frameless}
        plain={plain}
        recommended={recommended}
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
