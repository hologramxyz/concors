import { useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useSupervisorName } from "./supervisor-identity";
import { Check, XCircle } from "lucide-react";
import { cn } from "cn";
import { AgentLoadingIcon } from "@/agents/activity";
import { Button } from "@/components/ui/button";
import { CompactLayoutContext } from "@/components/compact-layout";
import { shortAge } from "@/lib/format-date";
import { SidebarDot } from "@/workspace/sidebar-tabs";
import { AskButton } from "./ask-button";
import { useExplanation } from "./explanation";
import { reviewKey, type OverviewGroup, type OverviewRow } from "./overview-model";
import { finishedDay } from "./finished-day";
import { useLiveWords } from "./live-words";
import { plainStatus, withPurpose } from "./plain-status";
import { QuickAnswer } from "./quick-answer";
import { quickAnswers } from "./quick-answers";
import { QuickApproval } from "./quick-approval";
import { quickChoices } from "./quick-choices";
import { supervisorAgentName } from "./reference-context";
import { TryAgain } from "./try-again";

/**
 * A group's mark, the app's own for each state: the yellow dot for Needs you (red for a failure),
 * the working spinner, the review dot for Ready for review, and the step check for Done (a failed
 * turn's cross there; nothing for one stopped before it finished, its slot kept, so only what
 * finished reads as finished). On each group's header and on each of its rows. An empty group's header
 * says so: Needs you's dot muted, and no spinner for Working, its slot kept so the name holds still.
 */
export function GroupIcon({
  group,
  failed = false,
  stopped = false,
  empty = false,
}: {
  group: OverviewGroup;
  failed?: boolean;
  /** A chat stopped before it finished: under Done, without the check. */
  stopped?: boolean;
  /** A header whose group has no chats. */
  empty?: boolean;
}) {
  return (
    <span aria-hidden="true" className="flex size-[20px] shrink-0 items-center justify-center">
      {group === "Needs you" ? (
        <SidebarDot dot="attention" failed={failed} muted={empty} />
      ) : group === "Working" ? (
        !empty && <AgentLoadingIcon className="size-3.5" />
      ) : group === "Ready for review" ? (
        <SidebarDot dot="done" />
      ) : failed ? (
        <XCircle className="size-3.5 text-destructive" />
      ) : stopped ? null : (
        <Check className="size-3.5 text-muted-foreground" />
      )}
    </span>
  );
}

/**
 * One chat on Overview, always in this order: its title, one plain sentence on where it stands
 * (what it needs, what it is doing now in its live line's words, or what it finished), how many
 * files it changed whenever it changed any, and the answers a Needs you item takes. On a desktop's
 * List, one row, the title and sentence each wrapping to a second line before anything is cut, and
 * its age in a slot of its own so ages line up. On the Board, a card: the workspace small and muted
 * with the mark at the top right, the chat's name, the sentence (whole from 1280 wide up), then the
 * files, its age and its answers. On a phone, two lines (mark, name and age; where it stands), with
 * a Needs you item's answers and "Ask Supervisor" on a third, every line starting where the name
 * does. The workspace shows only when several are on screen. No model, no command, no path.
 * The whole item is one target, its chat's name included: a Needs you item opens the Needs you
 * dialog (on a phone, the chat), any other its chat; its own controls sit above it. A Needs you item's answers sit on it:
 * Allow once and Decline, a question's few short choices, Try again; any other question's
 * "Answer" opens the dialog.
 *
 * Two sizes only: the body size for names and where a List row stands, the small size for the rest.
 * Chat names in medium and the foreground colour; workspaces, ages, counts and where an item stands
 * muted, except a Needs you item's, which is the to-do itself.
 */
export function OverviewCard({
  row,
  workspace,
  now,
  layout,
  selected = false,
  onOpen,
  onReview,
  onAsk,
  canAsk,
}: {
  row: OverviewRow;
  /** The chat's workspace, when items from several workspaces are on screen. */
  workspace: string;
  now: number;
  /** A List row runs the page's width; a Board card sits in a column. */
  layout: "row" | "card";
  /** Its review is the one open. */
  selected?: boolean;
  onOpen: () => void;
  /** Opens the review on it; absent on a phone and for rows that need nothing. */
  onReview?: (() => void) | undefined;
  onAsk: () => void;
  canAsk: boolean;
}) {
  const compact = useContext(CompactLayoutContext);
  const { agent, needs } = row;
  const waiting = row.group === "Needs you";
  // The written explanation is the Needs you dialog's alone; asked for here still, as before, so the
  // dialog has it at once. Rows and cards say what each needs in the same short words everywhere.
  const failed = needs?.action === "Failed" || (row.group === "Done" && agent.status === "failed");
  // Stopped before it finished: under Done, muted, with no check.
  const stopped = row.group === "Done" && agent.status === "interrupted";
  const explanation = useExplanation(
    agent,
    needs?.action === "Failed" ? "failed" : needs?.action === "Queue paused" ? "paused" : "request",
  );
  const sentence = withPurpose(
    plainStatus(row, useLiveWords(agent.id)),
    explanation.status === "ready" ? explanation.text : undefined,
  );
  const approval = agent.pending[0]?.kind === "approval" ? agent.pending[0] : undefined;
  const question = agent.pending[0]?.kind === "questions";
  // One question with a few choices is answered right here, a press per choice.
  const quick = question && agent.pending[0] ? quickAnswers(agent.pending[0]) : null;
  // On a desktop's List row and Board card, the choices show only when every one fits on one line
  // where the answers go; otherwise "Answer" opens the review. They are never cut, and never widen
  // the row or the card.
  const item = useRef<HTMLLIElement>(null);
  const [fits, setFits] = useState(true);
  const fitting = waiting && !!quick && !compact && !!onReview;
  useLayoutEffect(() => {
    const element = item.current;
    if (!fitting || !element) return;
    const check = () => {
      const probe = element.querySelector<HTMLElement>("[data-overview-choices-probe]");
      const slot = element.querySelector<HTMLElement>("[data-overview-answers]");
      if (!probe || !slot) return;
      const need = probe.getBoundingClientRect().width;
      let room: number;
      if (layout === "card") {
        // The card's footer, less its age and the gap before it.
        const line = slot.parentElement;
        const age = line?.lastElementChild;
        if (!line || !age) return;
        room =
          line.clientWidth -
          age.getBoundingClientRect().width -
          (parseFloat(getComputedStyle(line).columnGap) || 0);
      } else {
        // The answers' own width and what the sentence can give up above its least width, less
        // whatever already runs past the row's end.
        const sentence = element.querySelector<HTMLElement>(
          "[data-overview-sentence]",
        )?.parentElement;
        const line = sentence?.parentElement;
        const spare = sentence
          ? sentence.getBoundingClientRect().width -
            (parseFloat(getComputedStyle(sentence).minWidth) || 0)
          : 0;
        const over = line ? Math.max(0, line.scrollWidth - line.clientWidth) : 0;
        room = slot.getBoundingClientRect().width + Math.max(0, spare) - over;
      }
      setFits(need <= room + 0.5);
    };
    check();
    const observer = new ResizeObserver(check);
    observer.observe(element);
    return () => observer.disconnect();
  }, [fitting, layout]);
  const paused = needs?.action === "Queue paused";
  const supervisorName = useSupervisorName();
  const askLabel = `Ask ${supervisorName}`;
  const name = agent.supervisor ? supervisorName : supervisorAgentName(agent);
  const title = name;
  const age = shortAge(row.updatedAt, now);
  // Whenever it has changed files, how many, quietly, just before its age.
  const files = row.files ? `${row.files} ${row.files === 1 ? "file" : "files"} changed` : "";
  // The item's own controls take clicks above the button that spans it.
  const control = "pointer-events-auto";
  // A desktop's List row shows asking always, a quiet ghost button set apart from the answers so
  // it never reads as one more; a phone, on what waits for the person.
  const ask = () =>
    compact ? (
      waiting && <AskButton label={askLabel} disabled={!canAsk} onClick={() => onAsk()} />
    ) : (
      <AskButton
        label={askLabel}
        disabled={!canAsk}
        onClick={() => onAsk()}
        ghost="row"
        words
        // Set apart from the answers; on a narrow List, where it is the avatar alone, by less.
        className="ml-1 @[768px]/list:ml-3"
      />
    );
  // A List row's answers are always on its line, right after its sentence, and stay put as it opens
  // and shuts. A question with a few short choices offers them; any other question's is "Answer",
  // which opens its review (never its chat); open, its choices are its answers. A request nothing
  // here can answer (a plan, a change of permissions, a tool's form) opens its chat.
  const answers = waiting && (
    <span
      data-overview-answers=""
      className="flex max-w-full shrink-0 flex-wrap items-center gap-2"
    >
      {quick && agent.pending[0] && (!fitting || fits) ? (
        <QuickAnswer
          key={agent.pending[0].id}
          agent={agent}
          pending={agent.pending[0]}
          className={cn(control, fitting && "flex-nowrap")}
          emphasis={compact}
          nowrap={fitting}
        />
      ) : approval && quickChoices(approval) ? (
        // Shut rows and Board cards show every answer alike; the pick is emphasised only where
        // "My pick" says it: an open row, the Needs you dialog, and a phone as before.
        <QuickApproval
          agent={agent}
          key={approval.id}
          pending={approval}
          className={control}
          outline
          emphasis={compact}
        />
      ) : failed ? (
        <TryAgain key={agent.turnId ?? agent.id} agent={agent} className={control} outline />
      ) : paused ? (
        <Button size="xs" variant="outline" className={control} onClick={onOpen}>
          Review queue
        </Button>
      ) : question && onReview ? (
        // A question whose choices do not fit is answered in the review, which has room for them.
        <Button size="xs" variant="outline" className={control} onClick={onReview}>
          Answer
        </Button>
      ) : (
        <Button size="xs" variant="outline" className={control} onClick={onOpen}>
          Open chat
        </Button>
      )}
    </span>
  );
  // A finished chat not yet looked at opens its chat, on a Board card and a List row alike.
  const openChat = row.group === "Ready for review" && (
    <Button size="xs" variant="outline" className={control} onClick={onOpen}>
      Open chat
    </Button>
  );
  // The chat's name, as text: a click on it is a click on the item, which on a Needs you item
  // opens the Needs you popup (whose link goes to the chat) and on any other opens the chat.
  const chatName = (className: string) => <span className={className}>{name}</span>;
  // A Board card's chat name, in the body size.
  const cardName = (className?: string) => (
    <h3
      className={cn(
        "line-clamp-2 min-w-0 text-ui font-medium break-words text-foreground",
        className,
      )}
      title={title}
    >
      {chatName("inline")}
    </h3>
  );
  // "Workspace / Chat" on one line: the workspace and the slash muted, only when several are on
  // screen. Short of room the workspace gives way first, cut at its end; the chat's name is never
  // cut, wrapping to a second line rather than that. From 1280 wide up neither is cut: a name too
  // long for the column wraps as one sentence would.
  const nameParts = (
    <>
      {workspace && (
        <>
          <span
            data-overview-name-workspace=""
            className="min-w-[2ch] shrink-[1000] truncate font-normal text-muted-foreground xl:[display:inline] xl:overflow-visible xl:whitespace-normal"
          >
            {workspace}
          </span>
          <span aria-hidden="true" className="shrink-0 px-1 font-normal text-muted-foreground">
            /
          </span>
        </>
      )}
      {chatName(
        "line-clamp-2 min-w-0 font-medium break-words text-foreground xl:[display:inline-block] xl:max-w-full xl:overflow-visible xl:[-webkit-line-clamp:unset]",
      )}
    </>
  );
  const nameTitle = workspace ? `${workspace} / ${name}` : name;
  const nameLine = (className: string) => (
    <h3
      data-overview-name=""
      className={cn("flex min-w-0 items-baseline xl:block", className)}
      title={nameTitle}
    >
      {nameParts}
    </h3>
  );
  const quiet = "text-xs text-muted-foreground tabular-nums";
  // Where it stands: on a Needs you item, the to-do itself, in the foreground colour.
  const stands = waiting ? "text-foreground" : "text-muted-foreground";
  const changed = (className?: string) =>
    files && (
      <span data-overview-files="" className={cn("shrink-0", quiet, className)}>
        {files}
      </span>
    );

  let body: ReactNode;
  if (layout === "card")
    body =
      row.group === "Done" ? (
        // A finished chat is history: one quiet block, its name, its workspace and the day.
        <div className="pointer-events-none relative flex min-w-0 flex-col gap-1 p-3.5">
          <h3
            className="line-clamp-2 min-w-0 text-ui break-words text-muted-foreground"
            title={title}
          >
            {chatName("inline")}
          </h3>
          <div className={cn("flex min-w-0 items-center gap-2", quiet)}>
            {workspace && <span className="min-w-0 truncate">{workspace}</span>}
            <span data-overview-day="" className="ml-auto shrink-0">
              {finishedDay(row.updatedAt, now)}
            </span>
          </div>
        </div>
      ) : (
        <div className="pointer-events-none relative flex min-w-0 flex-col gap-2 p-3.5">
          {/* The workspace, quiet, with asking at the top right; with no workspace to name, the
              chat's name takes its place beside asking. */}
          <div className="flex min-w-0 items-start gap-2">
            {workspace ? (
              <span className={cn("min-w-0 flex-1 truncate leading-5", quiet)}>{workspace}</span>
            ) : (
              cardName("flex-1")
            )}
            <AskButton label={askLabel} disabled={!canAsk} onClick={() => onAsk()} ghost="card" />
          </div>
          {workspace && cardName()}
          {/* Where it stands in a quiet inset strip, the spinner at its right while it works.
              Whole from 1280 wide up; narrower, two lines at most. */}
          <div
            data-overview-sentence-strip=""
            className="flex min-w-0 items-start gap-2 rounded-md bg-muted/60 px-2.5 py-1.5"
          >
            <p
              data-overview-sentence=""
              className={cn(
                "line-clamp-2 min-w-0 flex-1 text-xs break-words xl:line-clamp-none",
                stands,
              )}
            >
              {sentence}
            </p>
            {row.group === "Working" && <AgentLoadingIcon className="mt-0.5 size-3.5 shrink-0" />}
          </div>
          {changed("self-start")}
          {/* The answers at the left, its age at the right; short of room, the age goes under
              them rather than past the card's edge. */}
          <div className="flex min-h-6 min-w-0 flex-wrap items-center gap-2">
            {answers}
            {openChat}
            <span className={cn("ml-auto shrink-0", quiet)}>{age}</span>
          </div>
        </div>
      );
  else if (compact)
    body = (
      // The mark in a column of its own, so every line starts where "Workspace / Chat" does; set in
      // by the header's chevron and its gap, so the mark sits under the header's mark and the
      // words start under its label.
      <div className="pointer-events-none relative flex min-w-0 items-start gap-2 py-2 pr-2 pl-8">
        <GroupIcon group={row.group} failed={failed} stopped={stopped} />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="flex min-h-[20px] min-w-0 items-center gap-2">
            {nameLine("flex-1 text-ui")}
            <span className={cn("shrink-0", quiet)}>{age}</span>
          </div>
          {/* Where it stands, then how many files it changed: the order every row and card keeps. */}
          <div className="flex min-w-0 items-baseline gap-2">
            <p
              data-overview-sentence=""
              className={cn("line-clamp-2 min-w-0 flex-1 text-ui break-words", stands)}
            >
              {sentence}
            </p>
            {changed()}
          </div>
          {waiting && (
            <div className="mt-1 flex min-w-0 items-center gap-2">
              {answers}
              {ask()}
            </div>
          )}
        </div>
      </div>
    );
  else
    body = (
      // One line in fixed columns, the same on every row so they line up down the List: the mark,
      // "Workspace / Chat", the sentence (the spare width, then how many files it changed), the
      // answers, asking, and the age. At least 44px
      // tall; a long name or sentence wraps rather than being cut (from 1280 wide up, never cut).
      <div className="pointer-events-none relative flex min-h-[44px] min-w-0 items-center gap-[12px] px-3.5 py-1 text-ui">
        <span className="-mr-[calc(12px-var(--spacing)*2)] flex shrink-0">
          <GroupIcon group={row.group} failed={failed} stopped={stopped} />
        </span>
        {/* As wide as the widest "Workspace / Chat" on the List needs, from the width it always
            had up to about a third of the List; short of room, back down to the width it had. */}
        {nameLine(
          "w-[clamp(6rem,max(min(20cqw,13rem),var(--overview-name,0px)),36cqw)] min-w-[clamp(6rem,20cqw,13rem)]",
        )}
        <div className="flex min-w-[12ch] flex-1 items-baseline gap-2">
          <p
            data-overview-sentence=""
            className={cn("line-clamp-2 min-w-0 flex-1 break-words xl:line-clamp-none", stands)}
          >
            {sentence}
          </p>
          {changed()}
        </div>
        {/* The answers, then asking, always there on every row, ending where the age starts on
            every row. */}
        <span data-overview-actions="" className="flex shrink-0 items-center gap-1.5">
          {answers}
          {openChat}
          {ask()}
        </span>
        {/* Ages line up in a slot of their own: "now", "5m", "12h", "3d". */}
        <span data-overview-age="" className={cn("w-8 shrink-0 text-right", quiet)}>
          {age}
        </span>
      </div>
    );

  return (
    <li
      ref={item}
      data-overview-card={layout}
      data-overview-needs-row={waiting ? "" : undefined}
      data-board-card={layout === "card" ? "chat" : undefined}
      data-motion-id={agent.id}
      data-motion-group={row.group}
      data-board-done={layout === "card" && row.group === "Done" ? "" : undefined}
      data-selected={selected || undefined}
      className={cn(
        "group/item relative min-w-0",
        layout === "card"
          ? // A quiet edge rather than a shadow, as a board's cards have.
            "rounded-lg bg-card ring-1 ring-border hover:bg-sidebar-accent/70 has-[:focus-visible]:bg-sidebar-accent/70"
          : compact
            ? "rounded-md hover:bg-sidebar-accent/70 has-[:focus-visible]:bg-sidebar-accent/70"
            : "rounded-md hover:bg-sidebar-accent has-[:focus-visible]:bg-sidebar-accent",
        selected && "bg-sidebar-accent hover:bg-sidebar-accent",
      )}
    >
      <button
        type="button"
        onClick={onReview ?? onOpen}
        aria-label={`${onReview ? "Review" : "Open"} ${name}`}
        aria-haspopup={onReview ? "dialog" : undefined}
        aria-expanded={onReview ? selected : undefined}
        data-overview-row={row.group}
        data-overview-review={onReview ? reviewKey(row) : undefined}
        className={cn(
          "absolute inset-0 outline-none",
          // On a desktop's List and the Board, keyboard focus is the hover tint with the focus ring.
          !compact && "focus-visible:ring-2 focus-visible:ring-ring",
          layout === "card" ? "rounded-lg" : "rounded-md",
        )}
      />
      {body}
      {/* "Workspace / Chat" on one line, unseen, for the List to size its name column. */}
      {layout === "row" && !compact && (
        <span
          aria-hidden="true"
          className="pointer-events-none invisible absolute inset-0 overflow-hidden"
        >
          <span
            data-overview-name-probe=""
            className="absolute top-0 left-0 flex w-max items-baseline text-ui"
          >
            {nameParts}
          </span>
        </span>
      )}
      {/* The choices as they would show on one line, unseen, to measure whether they fit; clipped
          to the item, so they never add to what scrolls. */}
      {fitting && quick && (
        <span
          aria-hidden="true"
          className="pointer-events-none invisible absolute inset-0 overflow-hidden"
        >
          <span data-overview-choices-probe="" className="absolute top-0 left-0 flex w-max gap-1.5">
            {quick.options.map((option) => (
              <Button
                key={option.label}
                size="xs"
                variant="outline"
                tabIndex={-1}
                className="whitespace-nowrap"
              >
                {option.label}
              </Button>
            ))}
          </span>
        </span>
      )}
    </li>
  );
}
