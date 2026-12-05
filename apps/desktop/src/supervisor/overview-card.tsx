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
import { plainStatus } from "./plain-status";
import { QuickApproval } from "./quick-approval";
import { supervisorAgentName } from "./reference-context";
import { TryAgain } from "./try-again";

/**
 * A group's mark, the app's own for each state: the yellow dot for Needs you (red for a failure),
 * the working spinner, the review dot for Ready for review, and the step check for Done (a failed
 * turn's cross there). On each group's header and on each of its rows.
 */
export function GroupIcon({ group, failed = false }: { group: OverviewGroup; failed?: boolean }) {
  return (
    <span aria-hidden="true" className="flex size-[20px] shrink-0 items-center justify-center">
      {group === "Needs you" ? (
        <SidebarDot dot="attention" failed={failed} />
      ) : group === "Working" ? (
        <AgentLoadingIcon className="size-3.5" />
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
 * One chat on Overview. On a desktop's List, one line: its mark, "Workspace / Chat", where it
 * stands in muted words filling the row, the answers a Needs you item takes, and its age in a slot
 * of its own so ages line up. On the Board, a card: the workspace small and muted with the mark at
 * the top right, the chat's name and where it stands on up to two lines each, then its age and its
 * answers. On a phone, two lines (mark, name and age; where it stands), with a Needs you item's
 * answers and "Ask Supervisor" on a third, every line starting where the name does. Finished work
 * (Ready for review, Done) names how many files it changed just before its age. "Ask Supervisor" shows on a desktop only while the item
 * is hovered, focused or selected; on a phone, on Needs you items. The workspace shows only when
 * several are on screen, and gives way before the chat's name. No model, no command, no path.
 * The whole item is one target: a Needs you item opens the review (on a phone, the chat), any
 * other its chat; its own controls sit above it. A desktop List's Needs you row instead expands in
 * place, like a to-do, into a card: under its line, why it waits and what it asks, shown at once.
 * Its answers sit on its line 12px after its sentence, always shown and in the same place open or
 * shut, the sentence giving way so they fit; a question's is "Answer", which opens it to its choices
 * under the line. Asking sits at the right, shown while the row is hovered, focused or open. Escape
 * inside it folds it again.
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
  useExplanation(agent);
  const sentence = plainStatus(row);
  const failed = needs?.action === "Failed" || (row.group === "Done" && agent.status === "failed");
  const approval = agent.pending[0]?.kind === "approval" ? agent.pending[0] : undefined;
  const question = agent.pending[0]?.kind === "questions";
  const paused = needs?.action === "Queue paused";
  const name = agent.supervisor ? "Supervisor" : supervisorAgentName(agent);
  const title = workspace ? `${workspace} / ${name}` : name;
  const age = shortAge(row.updatedAt, now);
  // Finished work says how many files it changed, quietly, just before its age.
  const finished = row.group === "Ready for review" || row.group === "Done";
  const files = finished && row.files ? `${row.files} ${row.files === 1 ? "file" : "files"}` : "";
  // The item's own controls take clicks above the button that spans it.
  const control = "pointer-events-auto";
  // What shows only on the item in hand (hovered, focused, open or under review), fading in as a
  // chat's own hover actions do.
  const reveal =
    "opacity-0 transition-opacity group-hover/item:opacity-100 group-has-[:focus-visible]/item:opacity-100 motion-reduce:transition-none";
  // A desktop shows asking only on the item in hand; a phone, on what waits for the person.
  const ask = (className?: string, iconOnly = false) =>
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
        iconOnly={iconOnly}
        className={cn(reveal, (selected || open) && "opacity-100", className)}
      />
    );
  // A List row's answers are always on its line, right after its sentence, and stay put as it opens
  // and shuts. A question's is "Answer", which opens it; open, its choices are its answers.
  const answers = waiting && !(question && expand && open) && (
    <span data-overview-answers="" className="flex shrink-0 items-center gap-2">
      {question && expand ? (
        <Button size="xs" variant="outline" className={control} onClick={expand.onToggle}>
          Answer
        </Button>
      ) : approval ? (
        // Shut rows and Board cards show every answer alike; the pick is emphasised only where
        // "My pick" says it: an open row, the Needs you dialog, and a phone as before.
        <QuickApproval
          agent={agent}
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
  // "Workspace / Chat" on one line: the workspace gives way first, the name only once it is gone.
  const nameLine = (className: string) => (
    <h3 className={cn("flex min-w-0", className)} title={title}>
      {workspace && (
        <span className="min-w-0 truncate font-normal whitespace-pre text-muted-foreground">
          {workspace} /{" "}
        </span>
      )}
      {chatName("max-w-full shrink-0 truncate font-medium text-foreground")}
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
            {chatName("")}
          </h3>
          {!workspace && <GroupIcon group={row.group} failed={failed} />}
        </div>
        <p data-overview-sentence="" className={cn("line-clamp-2 text-xs break-words", stands)}>
          {sentence}
        </p>
        {/* Its age, then the files it changed; the answers a Needs you card holds at the right.
            Beside them, asking is its icon alone, named by its tooltip, so the answers keep their
            room in a narrow column. */}
        <div className="flex min-h-6 min-w-0 items-center gap-2">
          <span className={quiet}>{age}</span>
          {changed()}
          {ask(undefined, waiting)}
          {answers}
        </div>
      </div>
    );
  else if (compact)
    body = (
      // The mark in a column of its own, so every line starts where "Workspace / Chat" does.
      <div className="pointer-events-none relative flex min-w-0 items-start gap-2 px-2 py-2">
        <GroupIcon group={row.group} failed={failed} />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="flex min-h-[20px] min-w-0 items-center gap-2">
            {nameLine("flex-1 text-ui")}
            {changed()}
            <span className={cn("shrink-0", quiet)}>{age}</span>
          </div>
          <p data-overview-sentence="" className={cn("truncate text-ui", stands)}>
            {sentence}
          </p>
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
      // its label, the age as far from the right edge. 44px tall, so one row's answers stand clear
      // of the next's.
      <div className="@container pointer-events-none relative flex h-[44px] min-w-0 items-center gap-2 px-3.5">
        <GroupIcon group={row.group} failed={failed} />
        {/* Mark, "Workspace / Chat", then the sentence, in the room the right-hand column leaves.
            Short of room, the sentence gives way first, down to about twelve characters (it
            shrinks far faster than the name); then the workspace is cut and goes, then the chat's
            name, so the sentence never goes while its answers show. */}
        <div className="flex min-w-[calc(12ch+var(--spacing)*2)] flex-1 items-center gap-2 text-ui">
          {/* At most half the row, as wide as the line it was before the answers moved right. */}
          {nameLine("max-w-[50cqw] min-w-0 text-ui")}
          <p
            data-overview-sentence=""
            className={cn(
              "truncate text-ui",
              sentence.length > SENTENCE_KEPT ? "min-w-[12ch] shrink-[1000]" : "min-w-fit",
              stands,
            )}
          >
            {sentence}
          </p>
        </div>
        {/* Asking just left of the answers, while the row is in hand or open; its room is kept, so
            nothing moves as it shows. On a List narrower than 820px a shut row's is its icon
            alone, named by its tooltip, and keeps only the icon's room; open, it keeps its words
            down to a 480px List, where the line still has room for them. One of the two shows; the
            other takes no room and no Tab stop. */}
        {ask(cn("ml-0 shrink-0", open ? "@max-[480px]/list:hidden" : "@max-[820px]/list:hidden"))}
        {ask(
          cn("ml-0 shrink-0", open ? "@min-[480px]/list:hidden" : "@min-[820px]/list:hidden"),
          true,
        )}
        {changed()}
        {/* The answers in a column of their own at the right, ending 12px before the age, so the
            last answer's edge is the same on every row, at rest, hovered, open or shut. Ages line
            up in a slot of their own: "now", "5m", "12h", "3d". */}
        <span className="flex shrink-0 items-center gap-[12px]">
          {answers}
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
            "rounded-lg bg-card shadow-xs hover:bg-card has-[:focus-visible]:bg-card dark:bg-popover dark:[background-image:linear-gradient(var(--lift),var(--lift))] dark:[--lift:color-mix(in_oklab,var(--raised-fill)_50%,transparent)] dark:hover:bg-popover dark:has-[:focus-visible]:bg-popover",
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
          ? "rounded-lg bg-card shadow-xs hover:bg-sidebar-accent/70 has-[:focus-visible]:bg-sidebar-accent/70"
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
          // On a desktop's List, keyboard focus is the hover band with the focus ring.
          layout !== "card" && !compact && "focus-visible:ring-2 focus-visible:ring-ring",
          layout === "card" ? "rounded-lg" : "rounded-md",
        )}
      />
      {body}
    </li>
  );
}
