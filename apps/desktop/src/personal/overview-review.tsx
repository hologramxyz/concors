import { useState } from "react";
import { ChevronDown, ChevronUp, Ellipsis, X } from "lucide-react";
import { quickChoices, type SupervisorBrief } from "@concors/protocol";
import { cn } from "cn";
import { approvalDetails } from "@/agents/approval-details";
import { approvalParts, approvalSummary } from "@/agents/approval-summary";
import { ApprovalDetailsView } from "@/agents/pending-input";
import { useShortPath } from "@/agents/short-path";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { pickOf, plainParagraphs, useExplanation, withoutFiller, pickLine } from "./explanation";
import { quickCommand } from "./quick-responses";
import { reviewTitle } from "./review-title";
import { taskRecovery, type PersonalTask } from "./work";
import type { ReviewState } from "./task-review";
import { ReviewRequest, TryAgain } from "./task-responses";

/** The body of Dekid's Needs you popup. Keep the request details separate
 * from the explanation, with the decision always at the foot of the review. */
export function OverviewReview({
  row,
  workspace,
  brief,
  index,
  count,
  onMove,
  onClose,
  onOpen,
  waited,
  step,
  canEdit,
}: {
  row: PersonalTask;
  workspace: string;
  brief: SupervisorBrief | undefined;
  index: number;
  count: number;
  onMove: (direction: number) => void;
  onClose: () => void;
  onOpen: () => void;
  waited: string;
  step: ReviewState;
  canEdit: boolean;
}) {
  const short = useShortPath();
  const { title, rest: lead } = reviewTitle(row);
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
  const failed = !pending && agent.status === "failed";
  const paused = !pending && !failed && !!agent.queuePaused && !!agent.queue?.length;
  const error = failed ? agent.error?.trim() : "";
  const recovery = taskRecovery(agent, brief, canEdit);
  const explanation = useExplanation(agent, failed ? "failed" : paused ? "paused" : "request");
  const pick = pickOf(explanation);
  const recommended =
    pending?.kind === "questions" && !pending.questions[0]?.isSecret ? pick : undefined;
  const marked =
    !!recommended && pending?.questions[0]?.options?.some((o) => o.label === recommended);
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
  const said = brief?.reply.trim() ?? "";
  const plain = (text: string) => text.replace(/\s+/g, " ").trim();
  const repeats = [title, pending?.questions[0]?.question, failed ? agent.error : undefined]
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
  const command = review?.kind === "command";
  const change = review?.kind === "write" || review?.kind === "edit";
  const detailsLabel = command ? "Show command" : change ? "Show changes" : "Show details";
  const hasDetails = !!(review || fallback || waiting || error);
  // The popup has room to review a longer request than a card. Without a safe explanation,
  // show the full request before offering its one-time choices.
  const choices = approval && hasDetails ? quickChoices(approval) : null;
  const needsDetails =
    choices &&
    (!explained ||
      explanation.status !== "ready" ||
      explanation.risk !== "safe" ||
      grants.length > 0);
  const inline = needsDetails && approval ? quickCommand(approval) : null;
  const alwaysShow = needsDetails && !inline;
  const itemKey = step.key;
  const [shownFor, setShownFor] = useState<string | null>(null);
  const shown = shownFor === itemKey;
  return (
    <div className="flex min-h-0 min-w-0 flex-col gap-4">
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
        {/* Only the raw request: the chat's name under the title already opens the chat. */}
        {hasDetails && !alwaysShow && (
          <DropdownMenu key={itemKey}>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label="More actions">
                <Ellipsis />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuItem onSelect={() => setShownFor(shown ? null : itemKey)}>
                {shown ? detailsLabel.replace(/^Show/, "Hide") : detailsLabel}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <Button variant="ghost" size="icon-sm" aria-label="Close review" onClick={onClose}>
          <X />
        </Button>
      </div>
      <div
        key={step.key}
        data-overview-review-step={step.direction ?? "none"}
        className={cn(
          "flex min-h-0 min-w-0 flex-col gap-4",
          step.direction && "duration-200 motion-safe:animate-in motion-safe:fade-in-0",
          step.direction === "next" && "motion-safe:slide-in-from-bottom-2",
          step.direction === "previous" && "motion-safe:slide-in-from-top-2",
        )}
      >
        <div className="flex shrink-0 flex-col gap-1">
          {/* The most prominent words in the popup: the dialog title's size, semibold. */}
          {title && (
            <h3 className="font-heading text-base leading-snug font-semibold break-words text-foreground">
              {title}
            </h3>
          )}
          <p className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-xs text-muted-foreground">
            {workspace && (
              <span data-overview-review-workspace="" className="-mr-1 min-w-0 wrap-anywhere">
                {workspace}
                <span aria-hidden="true" className="pl-1">
                  /
                </span>
              </span>
            )}
            <button
              type="button"
              role="link"
              onClick={onOpen}
              className="text-link min-w-0 rounded-sm text-left break-words underline underline-offset-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              {row.title}
            </button>
            {waited && (
              <span data-overview-review-waited="" className="shrink-0">
                {waited}
              </span>
            )}
          </p>
        </div>{" "}
        <div data-overview-review-body="" className="flex shrink-0 flex-col gap-2 empty:hidden">
          {lead && <p className="selectable text-ui break-words text-foreground">{lead}</p>}
          {recovery ? (
            <>
              {recovery.summary && (
                <div className="selectable grid gap-1 text-ui wrap-anywhere">
                  <span className="text-xs font-medium text-muted-foreground">
                    {recovery.label}
                  </span>
                  <p>{recovery.summary}</p>
                </div>
              )}
              {recovery.reason && (
                <p className="selectable text-ui wrap-anywhere text-destructive">
                  {recovery.reason}
                </p>
              )}
              {specific && specific !== recovery.reason && specific !== recovery.summary && (
                <p className="selectable text-ui wrap-anywhere">{specific}</p>
              )}
              <p className="text-ui text-muted-foreground">{recovery.next}</p>
            </>
          ) : explanation.status === "pending" ? (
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
            </p>
          ) : (
            <>
              {explanation.status !== "skipped" && message && (
                <div className="selectable min-w-0 space-y-2 text-ui wrap-anywhere">
                  {plainParagraphs(message).map((paragraph, i) => (
                    <p key={i}>{paragraph}</p>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
        {inline && !shown && (
          <code className="selectable rounded-lg bg-muted p-2 text-xs wrap-anywhere whitespace-pre-wrap">
            {inline}
          </code>
        )}
        {(shown || alwaysShow) && hasDetails && (
          <div className="flex min-h-0 flex-col gap-2" data-overview-review-details="">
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
          </div>
        )}
        {approval?.plan && (
          <p className="text-ui break-words whitespace-pre-wrap">{approval.plan}</p>
        )}
        {pick && !marked && (
          <p data-supervisor-pick="" className="selectable text-ui wrap-anywhere text-foreground">
            <span className="text-muted-foreground">My pick:</span>{" "}
            {pickLine(pick).replace(/^My pick: /, "")}
          </p>
        )}
        {pending ? (
          <ReviewRequest
            sessionId={agent.id}
            pending={pending}
            canEdit={canEdit}
            onOpen={onOpen}
            recommended={recommended}
            suggested={explanation.status === "pending" ? undefined : explanation.answer}
            choices={choices}
          />
        ) : (
          <div
            data-overview-review-actions=""
            className="sticky bottom-0 -mx-5 -mt-2 flex shrink-0 flex-wrap items-center justify-end gap-2 bg-popover px-5 pt-2 pb-5"
          >
            {failed && canEdit ? (
              <TryAgain agent={agent} canEdit={canEdit} onOpen={onOpen} />
            ) : (
              <Button variant="outline" onClick={onOpen}>
                {paused ? "Review queue" : "Open chat"}
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

const REPLY_LIMIT = 1200;
