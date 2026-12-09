import { memo, type ReactNode, useState } from "react";
import { ChevronRight } from "lucide-react";
import { Collapse } from "./collapse";
import { activityFailureLabel, isActivityStep, stepKind, stepSummary } from "./step-groups";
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
    before.renderRow === next.renderRow,
);
function TurnActivityGroup({
  item,
  history,
  rows,
  duration,
  renderRow,
}: {
  item: TimelineEntry;
  history: ConversationHistory;
  rows: TimelineEntry[];
  duration: string | undefined;
  renderRow: (row: TimelineEntry) => ReactNode;
}) {
  const [open, toggle] = useDisclosure(history, item.id);
  const failure = activityFailureLabel(rows);
  // Every row the header folds away, thinking included, so whatever it hides it can also open.
  const steps = rows.filter(isActivityStep).length;
  // How long the turn worked once it has ended, else how many steps it has folded away so far:
  // a running turn's progress shows on the live line above the composer, and "0s" says nothing.
  const label =
    duration && duration !== "0s"
      ? `Worked for ${duration}`
      : steps
        ? `${steps} ${steps === 1 ? "step" : "steps"}`
        : null;
  const sections: { id: string; folded: boolean; rows: TimelineEntry[] }[] = [];
  for (const row of rows) {
    const folded = isActivityStep(row);
    const last = sections.at(-1);
    if (last?.folded === folded) last.rows.push(row);
    else sections.push({ id: row.id, folded, rows: [row] });
  }
  return (
    <article aria-label="Turn activity" className="text-sm">
      <div data-message-id={item.id} data-message-position={item.position}>
        {/* Nothing folded yet, so nothing to open: the header waits for the first step. */}
        {label && (
          <button
            type="button"
            aria-expanded={open}
            onClick={toggle}
            className="mobile-tap-target flex max-w-full items-center gap-2 py-0.5 pr-2 text-left text-muted-foreground hover:text-foreground"
          >
            <span>{label}</span>
            {/* The space keeps the two apart in the button's name; the gap does it on screen. */}
            {failure && " "}
            {failure && <span className="text-xs text-destructive">{failure}</span>}
            <ChevronRight
              className={`size-3 shrink-0 transition-transform motion-reduce:transition-none ${open ? "rotate-90" : ""}`}
            />
          </button>
        )}
      </div>
      {sections.map(({ id, folded, rows: section }) =>
        folded ? (
          <Collapse key={id} open={open}>
            <StepRun id={id} history={history} rows={section} renderRow={renderRow} />
          </Collapse>
        ) : (
          <div key={id} className="my-5 space-y-5">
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
 * them. The line opens to the calls; a run of one call is shown as that call.
 */
function StepRun({
  id,
  history,
  rows,
  renderRow,
}: {
  id: string;
  history: ConversationHistory;
  rows: TimelineEntry[];
  renderRow: (row: TimelineEntry) => ReactNode;
}) {
  const [open, toggle] = useDisclosure(history, `run:${id}`);
  const calls = rows.filter((row) => stepKind(row) !== "thinking");
  const list = (
    <div data-collapse-rows className="mt-1 ml-[7px] space-y-1 border-l pl-4">
      {rows.map(renderRow)}
    </div>
  );
  if (calls.length < 2) return list;
  const failure = activityFailureLabel(rows);
  return (
    <div className="mt-1">
      <button
        type="button"
        aria-expanded={open}
        onClick={toggle}
        className="mobile-tap-target flex max-w-full items-center gap-2 py-0.5 pr-2 text-left text-muted-foreground hover:text-foreground"
      >
        <span className="min-w-0 truncate">{stepSummary(rows)}</span>
        {failure && <span className="shrink-0 text-xs text-destructive">{failure}</span>}
        <ChevronRight
          className={`size-3 shrink-0 transition-transform motion-reduce:transition-none ${open ? "rotate-90" : ""}`}
        />
      </button>
      <Collapse open={open}>{list}</Collapse>
    </div>
  );
}
