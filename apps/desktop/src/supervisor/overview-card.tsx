import { useContext, useId, useRef, type ReactNode } from "react";
import { Check, XCircle } from "lucide-react";
import { cn } from "cn";
import { AgentLoadingIcon } from "@/agents/activity";
import { Collapse } from "@/agents/collapse";
import { Button } from "@/components/ui/button";
import { CompactLayoutContext } from "@/components/compact-layout";
import { shortAge } from "@/lib/format-date";
import { SidebarDot } from "@/workspace/sidebar-tabs";
import { AskButton } from "./ask-button";
import { useExplanation } from "./explanation";
import { reviewKey, type OverviewGroup, type OverviewRow } from "./overview-model";
import { OverviewReview } from "./overview-review";
import { useLiveWords } from "./live-words";
import { plainStatus } from "./plain-status";
import { QuickAnswer } from "./quick-answer";
import { quickAnswers } from "./quick-answers";
import { QuickApproval } from "./quick-approval";
import { quickChoices } from "./quick-choices";
import { supervisorAgentName } from "./reference-context";
import { TryAgain } from "./try-again";

/**
 * A group's mark, the app's own for each state: the yellow dot for Needs you (red for a failure),
 * the working spinner, the review dot for Ready for review, and the step check for Done (a failed
 * turn's cross there). On each group's header and on each of its rows. An empty group's header
 * says so: Needs you's dot muted, and no spinner for Working, its slot kept so the name holds still.
 */
export function GroupIcon({
  group,
  failed = false,
  empty = false,
}: {
  group: OverviewGroup;
  failed?: boolean;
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
      ) : (
        <Check className="size-3.5 text-muted-foreground" />
      )}
    </span>
  );
}

/** About how many characters of a List row's sentence stay, however narrow the window. */
const SENTENCE_KEPT = 12;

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
 * The whole item is one target: a Needs you item opens the review (on a phone, the chat), any
 * other its chat; its own controls sit above it. A desktop List's Needs you row instead expands in
 * place, like a to-do, into a card: under its line, why it waits and what it asks, shown at once.
 * Its answers sit on its line 12px after its sentence, always shown and in the same place open or
 * shut, the sentence giving way so they fit; a question offers its few short choices, or "Answer",
 * which opens it to its choices under the line. Asking sits at the right, shown while the row is
 * hovered, focused or open. Escape inside it folds it again.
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
  expand,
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
  /** With what was selected in an expanded row's review, to quote. */
  onAsk: (quote?: string) => void;
  canAsk: boolean;
  /** A desktop List's Needs you row: it expands in place rather than opening the review dialog. */
  expand?:
    | {
        open: boolean;
        onToggle: () => void;
        /** A path in its details as shown, as the dialog shows it. */
        short: (path: string) => string;
      }
    | undefined;
}) {
  const compact = useContext(CompactLayoutContext);
  const panel = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  const item = useRef<HTMLLIElement>(null);
  const open = !!expand?.open;
  // Open, the words selected in it when "Ask Supervisor" is pressed, taken as it is pressed, before
  // anything can clear them: quoted in the message, as from the dialog.
  const quote = useRef<string | undefined>(undefined);
  const takeQuote = () => {
    const selection = window.getSelection();
    const inside = (node: Node | null) => !!node && !!item.current?.contains(node);
    quote.current =
      open &&
      selection &&
      !selection.isCollapsed &&
      inside(selection.anchorNode) &&
      inside(selection.focusNode)
        ? selection.toString().trim() || undefined
        : undefined;
  };
  const { agent, needs } = row;
  const waiting = row.group === "Needs you";
  // The written explanation is the Needs you dialog's alone; asked for here still, as before, so the
  // dialog has it at once. Rows and cards say what each needs in the same short words everywhere.
  const failed = needs?.action === "Failed" || (row.group === "Done" && agent.status === "failed");
  useExplanation(
    agent,
    needs?.action === "Failed" ? "failed" : needs?.action === "Queue paused" ? "paused" : "request",
  );
  const sentence = plainStatus(row, useLiveWords(agent.id));
  const approval = agent.pending[0]?.kind === "approval" ? agent.pending[0] : undefined;
  const question = agent.pending[0]?.kind === "questions";
  // One question with a few choices is answered right here, a press per choice.
  const quick = question && agent.pending[0] ? quickAnswers(agent.pending[0]) : null;
  const paused = needs?.action === "Queue paused";
  const name = agent.supervisor ? "Supervisor" : supervisorAgentName(agent);
  const title = workspace ? `${workspace} / ${name}` : name;
  const age = shortAge(row.updatedAt, now);
  // Whenever it has changed files, how many, quietly, just before its age.
  const files = row.files ? `${row.files} ${row.files === 1 ? "file" : "files"} changed` : "";
  // The item's own controls take clicks above the button that spans it.
  const control = "pointer-events-auto";
  // A desktop's List row and Board card show asking always, an outline icon button beside the
  // answers; a phone, on what waits for the person.
  const ask = () =>
    compact ? (
      waiting && <AskButton label="Ask Supervisor" disabled={!canAsk} onClick={() => onAsk()} />
    ) : (
      <AskButton
        label="Ask Supervisor"
        disabled={!canAsk}
        onPointerDown={takeQuote}
        onClick={() => {
          if (quote.current === undefined) takeQuote();
          onAsk(quote.current);
          quote.current = undefined;
        }}
        outline
        // A List row has room for its words; a Board card keeps the icon.
        words={layout === "row"}
      />
    );
  // A List row's answers are always on its line, right after its sentence, and stay put as it opens
  // and shuts. A question with a few short choices offers them; any other question's is "Answer",
  // which opens its review (never its chat); open, its choices are its answers. A request nothing
  // here can answer (a plan, a change of permissions, a tool's form) opens its chat.
  const answers = waiting && !(question && expand && open) && (
    <span data-overview-answers="" className="flex shrink-0 items-center gap-2">
      {quick && agent.pending[0] ? (
        <QuickAnswer
          key={agent.pending[0].id}
          agent={agent}
          pending={agent.pending[0]}
          className={control}
          emphasis={expand ? open : compact}
        />
      ) : question && expand ? (
        <Button size="xs" variant="outline" className={control} onClick={expand.onToggle}>
          Answer
        </Button>
      ) : approval && quickChoices(approval) ? (
        // Shut rows and Board cards show every answer alike; the pick is emphasised only where
        // "My pick" says it: an open row, the Needs you dialog, and a phone as before.
        <QuickApproval
          agent={agent}
          key={approval.id}
          pending={approval}
          className={control}
          outline
          emphasis={expand ? open : compact}
        />
      ) : failed ? (
        <TryAgain key={agent.turnId ?? agent.id} agent={agent} className={control} outline />
      ) : paused ? (
        <Button size="xs" variant="outline" className={control} onClick={onOpen}>
          Review queue
        </Button>
      ) : question && onReview ? (
        // A Board card's question is answered in the review, which has room for its choices.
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
  // The chat's name: on a Needs you item with a review, its own way to the chat.
  const chatName = (className: string) =>
    onReview || expand ? (
      <button
        type="button"
        role="link"
        onClick={onOpen}
        className={cn(
          control,
          "rounded-sm text-left outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring",
          className,
        )}
      >
        {name}
      </button>
    ) : (
      <span className={className}>{name}</span>
    );
  // "Workspace / Chat", wrapping to a second line before anything is cut; past two lines, cut at
  // the end of the second.
  const nameLine = (className: string) => (
    <h3 className={cn("line-clamp-2 min-w-0 break-words", className)} title={title}>
      {workspace && <span className="font-normal text-muted-foreground">{workspace} / </span>}
      {chatName("inline font-medium break-words text-foreground")}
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
    body = (
      <div className="pointer-events-none relative flex min-w-0 flex-col gap-2 p-3.5">
        {/* The workspace small and muted, the mark at its right; with no workspace to name, the
            mark sits beside the chat's name instead of on a line of its own. */}
        {workspace && (
          <div className="flex min-w-0 items-center gap-2">
            <span className={cn("min-w-0 flex-1 truncate", quiet)}>{workspace}</span>
            <GroupIcon group={row.group} failed={failed} />
          </div>
        )}
        <div className="flex min-w-0 items-start gap-2">
          <h3
            className="line-clamp-2 min-w-0 flex-1 text-ui font-medium break-words text-foreground"
            title={title}
          >
            {chatName("inline")}
          </h3>
          {!workspace && <GroupIcon group={row.group} failed={failed} />}
        </div>
        {/* Whole from 1280 wide up; narrower, two lines at most. */}
        <p
          data-overview-sentence=""
          className={cn("line-clamp-2 text-xs break-words xl:line-clamp-none", stands)}
        >
          {sentence}
        </p>
        {/* The files it changed, then its age, as the List's rows have them; at the right end the
            answers a Needs you card holds, then asking, always there: the List's outline icon
            button, named by its tooltip, with the gap the answers keep between each other. */}
        <div className="flex min-h-6 min-w-0 items-center gap-2">
          {changed()}
          <span className={quiet}>{age}</span>
          <span className="ml-auto flex shrink-0 items-center gap-1.5">
            {answers}
            {ask()}
          </span>
        </div>
      </div>
    );
  else if (compact)
    body = (
      // The mark in a column of its own, so every line starts where "Workspace / Chat" does; set in
      // by the header's chevron and its gap, so the mark sits under the header's mark and the
      // words start under its label.
      <div className="pointer-events-none relative flex min-w-0 items-start gap-2 py-2 pr-2 pl-8">
        <GroupIcon group={row.group} failed={failed} />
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
      // At the List's edges, as its group's header: the mark under the header's, the name under
      // its label, the age as far from the right edge. At least 44px tall, so one row's answers
      // stand clear of the next's; taller when its title or sentence wraps.
      <div className="pointer-events-none relative flex min-h-[44px] min-w-0 items-center gap-2 px-3.5">
        <GroupIcon group={row.group} failed={failed} />
        {/* Mark, "Workspace / Chat", then the sentence, in the room the right-hand column leaves.
            Short of room, each wraps to a second line before it is cut; the sentence gives way
            first, down to about twelve characters wide (it shrinks far faster than the name), so
            it never goes while its answers show. */}
        <div className="@container/line flex min-w-[calc(12ch+var(--spacing)*2)] flex-1 items-center gap-2 text-ui">
          {/* Its own width, up to about 40% of the room between the mark and the right-hand group
              (never less than about twelve characters). From 1280 wide up it never shrinks below
              that, so the sentence after it wraps first; narrower, both wrap as they must. */}
          {nameLine("max-w-[max(12ch,40cqw)] min-w-0 text-ui xl:shrink-0")}
          <p
            data-overview-sentence=""
            className={cn(
              "line-clamp-2 text-ui break-words",
              sentence.length > SENTENCE_KEPT ? "min-w-[12ch] shrink-[1000]" : "min-w-fit",
              stands,
            )}
          >
            {sentence}
          </p>
        </div>
        {changed()}
        {/* The answers and asking in a column of their own at the right, ending 12px before the
            age, at rest, hovered, open or shut. Ages line up in a slot of their own: "now", "5m",
            "12h", "3d". */}
        <span className="flex shrink-0 items-center gap-[12px]">
          {/* The answers, then asking, always there on every row: an outline icon button as tall
              as the answers, with the gap they keep between each other, so they read as one
              group. Its right edge is one column down the List, 12px before the age; the answers
              end just left of it, and when an open question's "Answer" goes, it stays put. */}
          <span className="flex shrink-0 items-center gap-1.5">
            {answers}
            {ask()}
          </span>
          <span data-overview-age="" className={cn("w-8 shrink-0 text-right", quiet)}>
            {age}
          </span>
        </span>
      </div>
    );

  if (expand)
    return (
      <li
        ref={item}
        data-overview-card={layout}
        data-overview-needs-row=""
        data-overview-expanded={open || undefined}
        data-selected={selected || open || undefined}
        className={cn(
          // Hovered or focused, the List's row band: the sidebar's row tint at full strength, so it
          // stands clear of the page and of the group's header band in light and dark.
          "group/item min-w-0 rounded-md hover:bg-sidebar-accent has-[:focus-visible]:bg-sidebar-accent",
          // Open, a card on the page, as the Board's. In dark, the raised surface dialogs sit on with
          // the header band's own tint laid over it, so it reads lighter than the bands and a hovered
          // row around it.
          open &&
            "rounded-lg bg-card ring-1 ring-border hover:bg-card has-[:focus-visible]:bg-card dark:bg-popover dark:[background-image:linear-gradient(var(--lift),var(--lift))] dark:[--lift:color-mix(in_oklab,var(--raised-fill)_50%,transparent)] dark:hover:bg-popover dark:has-[:focus-visible]:bg-popover",
          selected && "bg-sidebar-accent hover:bg-sidebar-accent",
        )}
        onKeyDown={(event) => {
          if (event.key !== "Escape" || !open || event.defaultPrevented) return;
          event.preventDefault();
          event.stopPropagation();
          expand.onToggle();
          toggle.current?.focus();
        }}
      >
        {/* The row's own line toggles it; what opens under it is not a target, so its words can be
            selected. */}
        <div className="relative">
          <button
            ref={toggle}
            type="button"
            onClick={expand.onToggle}
            aria-label={`Review ${name}`}
            aria-expanded={open}
            aria-controls={panel}
            data-overview-row={row.group}
            data-overview-review={reviewKey(row)}
            className={cn(
              "absolute inset-0 outline-none focus-visible:ring-2 focus-visible:ring-ring",
              open ? "rounded-lg" : "rounded-md",
            )}
          />
          {body}
        </div>
        <div id={panel}>
          <Collapse open={open}>
            {/* From the "Workspace / Chat" text's edge to the age's; the line above keeps its own
                room at the top, and the card ends as far below. */}
            <div className="flex gap-2 px-3.5 pb-3.5">
              <span aria-hidden="true" className="w-[20px] shrink-0" />
              <div className="min-w-0 flex-1">
                <OverviewReview
                  inline
                  row={row}
                  short={expand.short}
                  onOpen={onOpen}
                  onAsk={onAsk}
                  canAsk={canAsk}
                />
              </div>
            </div>
          </Collapse>
        </div>
      </li>
    );

  return (
    <li
      data-overview-card={layout}
      data-overview-needs-row={waiting ? "" : undefined}
      data-board-card={layout === "card" ? "chat" : undefined}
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
    </li>
  );
}
