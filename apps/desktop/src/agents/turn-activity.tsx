import { type ReactNode, useState } from "react";
import { ChevronRight } from "lucide-react";
import { BrailleSpinner, Elapsed } from "./activity";
import { Collapse } from "./collapse";
import { activityFailureLabel, isActivityStep } from "./step-groups";
import type { TimelineEntry } from "./thinking";
import type { ConversationHistory } from "./conversation-history";

// Retain disclosure for as long as the chat retains its reading position and message window.
const openActivities = new WeakMap<ConversationHistory, Set<string>>();

export function TurnActivity({
  item,
  history,
  rows,
  duration,
  working,
  startedAt,
  waiting,
  renderRow,
}: {
  item: TimelineEntry;
  history: ConversationHistory;
  rows: TimelineEntry[];
  duration: string | undefined;
  working: boolean;
  startedAt: string | null | undefined;
  waiting: string | undefined;
  renderRow: (row: TimelineEntry) => ReactNode;
}) {
  const [open, setOpen] = useState(() => openActivities.get(history)?.has(item.id) ?? false);
  const toggle = () => {
    let remembered = openActivities.get(history);
    if (!remembered) openActivities.set(history, (remembered = new Set()));
    if (open) remembered.delete(item.id);
    else remembered.add(item.id);
    setOpen(!open);
  };
  const failure = activityFailureLabel(rows);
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
        <button
          type="button"
          data-live-line={working ? "" : undefined}
          aria-expanded={open}
          onClick={toggle}
          className="mobile-tap-target flex max-w-full items-center gap-2 py-0.5 pr-2 text-left text-muted-foreground hover:text-foreground"
        >
          {working && <BrailleSpinner />}
          <span className={working ? "agent-shimmer" : undefined}>
            {working ? (waiting ?? "Working…") : duration ? `Worked for ${duration}` : "Activity"}
          </span>
          {working && <Elapsed startedAt={startedAt} />}
          {failure && <span className="text-xs text-destructive">· {failure}</span>}
          <ChevronRight
            className={`size-3 shrink-0 transition-transform motion-reduce:transition-none ${open ? "rotate-90" : ""}`}
          />
        </button>
      </div>
      {sections.map(({ id, folded, rows: section }) =>
        folded ? (
          <Collapse key={id} open={open}>
            <div data-collapse-rows className="mt-1 ml-[7px] space-y-1 border-l pl-4">
              {section.map(renderRow)}
            </div>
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
