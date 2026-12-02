import { type ReactNode, useState } from "react";
import { ChevronRight } from "lucide-react";
import { BrailleSpinner, Elapsed } from "./activity";
import { Collapse } from "./collapse";
import { activityFailureLabel, isActivityStep } from "./step-groups";
import type { TimelineEntry } from "./thinking";

export function TurnActivity({
  item,
  rows,
  duration,
  working,
  startedAt,
  waiting,
  renderRow,
}: {
  item: TimelineEntry;
  rows: TimelineEntry[];
  duration: string | undefined;
  working: boolean;
  startedAt: string | null | undefined;
  waiting: string | undefined;
  renderRow: (row: TimelineEntry) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const failure = activityFailureLabel(rows);
  const sections: { folded: boolean; rows: TimelineEntry[] }[] = [];
  for (const row of rows) {
    const folded = isActivityStep(row);
    const last = sections.at(-1);
    if (last?.folded === folded) last.rows.push(row);
    else sections.push({ folded, rows: [row] });
  }
  return (
    <article aria-label="Turn activity" className="text-sm">
      <div data-message-id={item.id} data-message-position={item.position}>
        <button
          type="button"
          data-live-line={working ? "" : undefined}
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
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
      {sections.map(({ folded, rows: section }) =>
        folded ? (
          <Collapse key={section[0]!.id} open={open}>
            <div data-collapse-rows className="mt-1 ml-[7px] space-y-1 border-l pl-4">
              {section.map(renderRow)}
            </div>
          </Collapse>
        ) : (
          <div key={section[0]!.id} className="my-5 space-y-5">
            {section.map(renderRow)}
          </div>
        ),
      )}
    </article>
  );
}
