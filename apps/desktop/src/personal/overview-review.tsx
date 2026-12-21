import { useRef, useState, type ReactNode, type RefObject } from "react";
import { ChevronDown, ChevronUp, Ellipsis, X } from "lucide-react";
import { agentProviderName, quickChoices, type SupervisorBrief } from "@concors/protocol";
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
import { TaskMarkdown } from "./task-markdown";
import { pickOf, useExplanation, withoutFiller, pickLine } from "./explanation";
import { useStepMotion, type LastStep } from "./use-step-motion";
import { NeedsYouPill } from "./needs-you-pill";
import { quickCommand } from "./quick-responses";
import { taskAction } from "./task-action";
import { reviewTitle } from "./review-title";
import { taskRecovery, type PersonalTask } from "./work";
import type { ReviewState } from "./task-review";
import { ReviewActions, ReviewRequest, TryAgain } from "./task-responses";
import { TaskMedia } from "./task-media";

/** The body of Dekid's Needs you popup. Keep the request details separate
 * from the explanation, with the decision always at the foot of the review. */
export function OverviewReview({
  row,
  workspace,
  machine,
  brief,
  index,
  count,
  onMove,
  onClose,
  onOpen,
  draftActions,
  waited,
  step,
  canEdit,
}: {
  row: PersonalTask;
  workspace: string;
  machine: string | undefined;
  brief: SupervisorBrief | undefined;
  index: number;
  count: number;
  onMove: (direction: number) => void;
  onClose: () => void;
  onOpen: () => void;
  draftActions: ReactNode;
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
  const stopped = recovery && !failed;
  const headline = paused || stopped ? taskAction(agent, canEdit) : title;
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
  const last = useRef<LastStep | null>(null);
  // An approval's suggested answer is marked on its button, as a question's is on its choice.
  const decided = !!choices && !!pick && /^(allow|decline)$/i.test(pick);
  const provider =
    agent.personalBot?.name ?? agent.providerLabel ?? agentProviderName(agent.provider);
  return (
    <div className="flex min-h-0 min-w-0 flex-col gap-ds-4">
      <div className="flex shrink-0 items-center gap-ds-1">
        <span role="status" className="mr-auto flex items-center gap-ds-2 text-ui">
          <NeedsYouPill />{" "}
          <span className="text-fg-secondary tabular-nums">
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
        {/* Only the raw request: the project above the title already opens the chat. */}
        {hasDetails && !alwaysShow && !paused && (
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
      <Step key={step.key} direction={step.direction} last={last}>
        <div className="flex shrink-0 flex-col gap-ds-2">
          <p className="flex min-w-0 flex-wrap items-baseline gap-x-ds-3 text-xs text-fg-secondary">
            {/* The project opens the chat, which its tooltip names. */}
            <button
              type="button"
              role="link"
              title={row.title}
              data-overview-review-workspace=""
              onClick={onOpen}
              className="min-w-0 rounded-ds-sm text-left wrap-anywhere underline-offset-2 outline-none hover:text-fg-primary hover:underline focus-visible:ring-1 focus-visible:ring-focus"
            >
              {workspace || provider}
            </button>
            {workspace && <span className="min-w-0 wrap-anywhere">{provider}</span>}
            {machine && <span className="min-w-0 wrap-anywhere">{machine}</span>}
            {waited && (
              <span data-overview-review-waited="" className="shrink-0">
                {waited}
              </span>
            )}
          </p>
          {/* The most prominent words in the popup. */}
          {headline && (
            <h3 className="text-[length:var(--ds-font-size-20)] leading-(--ds-font-leading-20) font-medium break-words text-fg-primary">
              {headline}
            </h3>
          )}
        </div>{" "}
        <div data-overview-review-body="" className="flex shrink-0 flex-col gap-ds-2 empty:hidden">
          {(paused || stopped) && (
            <div className="selectable grid gap-ds-1 rounded-ds-md border border-border-default bg-fill-control p-ds-3 text-ui wrap-anywhere">
              <span className="text-fg-secondary">{row.title}</span>
              <p>{title}</p>
            </div>
          )}
          {lead && <p className="selectable text-ui break-words text-fg-primary">{lead}</p>}
          {recovery ? (
            <>
              {recovery.summary && (!stopped || recovery.summary !== row.title) && (
                <div className="selectable grid gap-ds-1 text-ui wrap-anywhere">
                  <span className="text-xs font-medium text-fg-secondary">{recovery.label}</span>
                  <p>{recovery.summary}</p>
                </div>
              )}
              {recovery.reason && (
                <p className="selectable text-ui wrap-anywhere text-status-danger">
                  {recovery.reason}
                </p>
              )}
              {specific && specific !== recovery.reason && specific !== recovery.summary && (
                <p className="selectable text-ui wrap-anywhere">{specific}</p>
              )}
              {(!stopped || !!agent.queue?.length) && (
                <p className="text-ui text-fg-secondary">{recovery.next}</p>
              )}
            </>
          ) : explanation.status === "pending" ? (
            // Two quiet lines where the explanation will be, as tall as one of two lines, so
            // nothing under it moves when it arrives.
            <span
              data-overview-review-explanation-loading=""
              aria-hidden="true"
              className="flex h-10 shrink-0 flex-col justify-center gap-ds-1"
            >
              <span className="block h-3.5 w-full rounded-ds-sm bg-fill-control motion-safe:animate-pulse" />
              <span className="block h-3.5 w-2/3 rounded-ds-sm bg-fill-control motion-safe:animate-pulse" />
            </span>
          ) : explained ? (
            <p
              key={agent.id}
              data-overview-review-explanation=""
              className="selectable shrink-0 text-ui break-words text-fg-primary duration-(--ds-motion-duration-base) ease-ds-out motion-safe:animate-in motion-safe:fade-in-0"
            >
              {explained}
            </p>
          ) : null}
          {!recovery && message && explanation.status !== "pending" && (
            <TaskMarkdown>{message}</TaskMarkdown>
          )}
        </div>
        {inline && !shown && (
          <code className="selectable rounded-ds-sm bg-fill-control p-ds-2 text-xs wrap-anywhere whitespace-pre-wrap">
            {inline}
          </code>
        )}
        {(shown || alwaysShow) && hasDetails && (
          <div className="flex min-h-0 flex-col gap-ds-2" data-overview-review-details="">
            {error && <ApprovalDetailsView view={{ kind: "input", text: error }} />}
            {(review || fallback || waiting) && (
              <ApprovalDetailsView
                view={review ?? { kind: "input", text: fallback || waiting }}
                prose={!!waiting}
                short={short}
              />
            )}
            {grants.map((grant) => (
              <p key={grant} className="text-xs break-words text-fg-secondary">
                {grant}
              </p>
            ))}
          </div>
        )}
        {approval?.plan && <TaskMarkdown>{approval.plan}</TaskMarkdown>}
        <TaskMedia key={agent.id} agent={agent} />
        {pick && !marked && !decided && (
          <p data-supervisor-pick="" className="selectable text-ui wrap-anywhere text-fg-primary">
            <span className="text-fg-secondary">My pick:</span>{" "}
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
            pick={decided ? pick : undefined}
          />
        ) : (
          <ReviewActions alignStart={paused || !!stopped}>
            {failed && canEdit ? (
              <TryAgain agent={agent} canEdit={canEdit} onOpen={onOpen} />
            ) : (
              <>
                {paused && (
                  <Button aria-expanded={shown} onClick={() => setShownFor(shown ? null : itemKey)}>
                    {shown ? "Hide queue" : "Review queue"}
                  </Button>
                )}
                {draftActions}
                <Button variant="outline" onClick={onOpen}>
                  Open chat
                </Button>
              </>
            )}
          </ReviewActions>
        )}
      </Step>
    </div>
  );
}

/** One item: it fades in from the way it came, as the popup takes its height (useStepMotion). */
function Step({
  direction,
  last,
  children,
}: {
  direction: ReviewState["direction"];
  last: RefObject<LastStep | null>;
  children: ReactNode;
}) {
  const step = useRef<HTMLDivElement>(null);
  useStepMotion(step, last);
  return (
    <div
      ref={step}
      data-overview-review-step={direction ?? "none"}
      className={cn(
        "flex min-h-0 min-w-0 flex-col gap-ds-4 ease-ds-move",
        direction &&
          "duration-(--ds-motion-duration-base) motion-safe:animate-in motion-safe:fade-in-0",
        direction === "next" && "motion-safe:slide-in-from-bottom-2",
        direction === "previous" && "motion-safe:slide-in-from-top-2",
      )}
    >
      {children}
    </div>
  );
}

const REPLY_LIMIT = 1200;
