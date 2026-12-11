import { memo, type ReactNode, useState } from "react";
import { ChevronRight } from "lucide-react";
import { Collapse } from "./collapse";
import {
  activityFailureLabel,
  isActivityStep,
  onlyFailedCommands,
  stepSummary,
  summedRun,
} from "./step-groups";
import type { TimelineEntry } from "./thinking";
import type { ConversationHistory } from "./conversation-history";
import { sameRow, sameRows } from "./stable-rows";

// Retain disclosure for as long as the chat retains its reading position and message window.
const openActivities = new WeakMap<ConversationHistory, Set<string>>();

/** Whether `id` is open in this chat, and a toggle that remembers it as the activity does. */
function useDisclosure(history: ConversationHistory, id: string) {
  const [open, setOpen] = useState(() => openActivities.get(history)?.has(id) ?? false);
  const toggle = () => {
    let remembered = openActivities.get(history);
    if (!remembered) openActivities.set(history, (remembered = new Set()));
    if (open) remembered.delete(id);
    else remembered.add(id);
    setOpen(!open);
  };
  return [open, toggle] as const;
}

/** Memoized by value: while a later turn streams, an earlier turn's activity skips rendering. */
export const TurnActivity = memo(
  TurnActivityGroup,
  (before, next) =>
    sameRow(before.item, next.item) &&
    sameRows(before.rows, next.rows) &&
    before.history === next.history &&
    before.duration === next.duration &&
    before.interrupted === next.interrupted &&
    before.renderRow === next.renderRow &&
    before.inset === next.inset &&
    before.heading === next.heading,
);
function TurnActivityGroup({
  item,
  history,
  rows,
  duration,
  interrupted = false,
  renderRow,
  inset = false,
  heading,
}: {
  item: TimelineEntry;
  history: ConversationHistory;
  rows: TimelineEntry[];
  duration: string | undefined;
  /** The turn was stopped before it ended. */
  interrupted?: boolean;
  renderRow: (row: TimelineEntry) => ReactNode;
  /** In the Supervisor's bubbles: its rows in line with the bubbles, past the Supervisor's mark. */
  inset?: boolean;
  /**
   * In the Supervisor's bubbles, the name and time of the group its reply starts: over the header,
   * so the fold sits inside the group, and its reply close under it.
   */
  heading?: ReactNode;
}) {
  const [open, toggle] = useDisclosure(history, item.id);
  const failure = activityFailureLabel(rows);
  const sections: { id: string; folded: boolean; rows: TimelineEntry[] }[] = [];
  for (const row of rows) {
    const folded = isActivityStep(row);
    const last = sections.at(-1);
    if (last?.folded === folded) last.rows.push(row);
    else sections.push({ id: row.id, folded, rows: [row] });
  }
  // What the turn has done, in the words a run's line uses, across every run in the row: it grows
  // as calls arrive. Once the turn has ended, how long it worked; a turn under a second, or one
  // that was stopped, keeps the sentence.
  // When every call was a command and each one failed, "1 command failed" says it all.
  const said = onlyFailedCommands(rows) ? null : stepSummary(rows);
  const label = duration && duration !== "0s" ? `Worked for ${duration}` : said || null;
  // Unless a reply splits the turn, the row's label already says what a run's line would: the row
  // opens to its steps. A reply leaves each run between messages its own line.
  const split = sections.some(
    (section) => !section.folded && section.rows.some((row) => row.kind === "assistant"),
  );
  return (
    <article aria-label="Turn activity" className={inset ? "text-xs" : "text-sm"}>
      <div
        data-message-id={item.id}
        data-message-position={item.position}
        className={inset ? "pl-7" : undefined}
      >
        {heading}
        {/* Nothing done yet, so nothing to open: the header waits for the first call. */}
        {(label || failure) && (
          <button
            type="button"
            aria-expanded={open}
            onClick={toggle}
            className="mobile-tap-target flex max-w-full items-center gap-2 py-0.5 pr-2 text-left text-muted-foreground hover:text-foreground"
          >
            {label && <span>{label}</span>}
            {/* The spaces keep the words apart in the button's name; the gap does it on screen. */}
            {label && interrupted && " "}
            {interrupted && <span className="text-xs">Interrupted</span>}
            {(label || interrupted) && failure && " "}
            {failure && <span className="text-xs text-destructive">{failure}</span>}
            <ChevronRight
              className={`size-3 shrink-0 transition-transform motion-reduce:transition-none ${open ? "rotate-90" : ""}`}
            />
          </button>
        )}
      </div>
      {sections.map(({ id, folded, rows: section }, index) =>
        folded ? (
          <Collapse key={id} open={open}>
            <div className={inset ? "pl-7" : undefined}>
              <StepRun
                id={id}
                history={history}
                rows={section}
                renderRow={renderRow}
                summed={split}
              />
            </div>
          </Collapse>
        ) : (
          <div
            key={id}
            // Under a group's name and its fold, the reply that starts the group sits close.
            className={`${heading && sections.slice(0, index).every((before) => before.folded) ? "mt-1.5 mb-5" : "my-5"} space-y-5`}
          >
            {section.map(renderRow)}
          </div>
        ),
      )}
    </article>
  );
}

/**
 * The steps between two messages, as one line: "Ran 6 commands and edited 2 files". A long turn
 * runs dozens of calls, and listing each as soon as its activity opens buried the messages between
 * them. The line opens to the calls; a run of one call is shown as that call, and so is every run
 * of a turn no reply splits, whose row's own label says the same.
 */
function StepRun({
  id,
  history,
  rows,
  renderRow,
  summed,
}: {
  id: string;
  history: ConversationHistory;
  rows: TimelineEntry[];
  renderRow: (row: TimelineEntry) => ReactNode;
  /** Whether a run of two calls or more gets its own line; not when the row's label says it. */
  summed: boolean;
}) {
  const [open, toggle] = useDisclosure(history, `run:${id}`);
  const list = (
    <div data-collapse-rows className="mt-1 ml-[7px] space-y-1 border-l pl-4">
      {rows.map(renderRow)}
    </div>
  );
  if (!summed || !summedRun(rows)) return list;
  return (
    <div className="mt-1">
      <button
        type="button"
        aria-expanded={open}
        onClick={toggle}
        className="mobile-tap-target flex max-w-full items-center gap-2 py-0.5 pr-2 text-left text-muted-foreground hover:text-foreground"
      >
        <span className="min-w-0 truncate">{stepSummary(rows)}</span>
        <ChevronRight
          className={`size-3 shrink-0 transition-transform motion-reduce:transition-none ${open ? "rotate-90" : ""}`}
        />
      </button>
      <Collapse open={open}>{list}</Collapse>
    </div>
  );
}
