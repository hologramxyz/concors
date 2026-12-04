import { useLayoutEffect, useRef } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import type { AgentInfo, WorkspaceSnapshot } from "@concors/protocol";
import type { ReviewState } from "./needs-you-rows";
import { plainStatus } from "./plain-status";
import { fromWorkspace, insideOwn } from "./card-path";
import { reviewKey, severalWorkspaces, type OverviewRow } from "./overview-model";
import { OverviewReview } from "./overview-review";

/**
 * The review of a Supervisor's Needs you items, as a centred dialog over the dimmed page: opened
 * from the header's Needs you line on the oldest item, or from an Overview row on that row's. Its
 * previous and next step through the rest; Escape, its close button and the dimmed area close it.
 */
export function NeedsYouDialog({
  workspace,
  rows,
  review,
  setReview,
  names,
  askLabel,
  canAsk,
  onAsk,
  onOpenAgent,
}: {
  workspace: WorkspaceSnapshot | null;
  rows: OverviewRow[];
  review: ReviewState | null;
  setReview: (next: ReviewState | null) => void;
  names: ReadonlyMap<string, string>;
  askLabel: string;
  canAsk: boolean;
  onAsk: (agent: AgentInfo, quote?: string) => void;
  onOpenAgent: (sessionId: string) => void;
}) {
  const keys = rows.map(reviewKey);
  const position = review ? keys.indexOf(review.key) : -1;
  const active = rows[position];
  // Its workspace before the chat's name only when what waits comes from more than one, as on the
  // rows.
  const several = severalWorkspaces(rows);
  // Paths inside a workspace from its folder's name down, as is a chat's own folder; a bot's
  // own folder, whose name is only its ID, from inside it.
  const home = active?.agent.supervisor ? active.agent.directory : null;
  const roots = [
    ...(workspace?.projects ?? []).map((project) => project.directory),
    ...(active && !home ? [active.agent.directory] : []),
  ];
  const short = (path: string) => {
    const inside = insideOwn(path, home);
    return inside === path ? (fromWorkspace(path, roots) ?? path) : inside;
  };
  // An item answered while it shows gives way to the next one still waiting.
  useLayoutEffect(() => {
    if (!review || position >= 0) return;
    const next = review.following.find((key) => keys.includes(key));
    setReview(next ? { key: next, following: keys.slice(keys.indexOf(next) + 1) } : null);
  });
  // Focus goes back to what opened it, unless the person went on to a chat or the composer.
  const returnFocus = useRef(true);
  const opener = useRef<HTMLElement | null>(null);
  const close = () => setReview(null);
  return (
    <Dialog open={!!active} onOpenChange={(next) => !next && close()}>
      <DialogContent
        aria-label="Review Needs you item"
        aria-describedby={undefined}
        showCloseButton={false}
        onOpenAutoFocus={() => {
          returnFocus.current = true;
          opener.current =
            document.activeElement instanceof HTMLElement ? document.activeElement : null;
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (returnFocus.current && opener.current?.isConnected) opener.current.focus();
        }}
        className="max-w-[480px] gap-0 p-5"
      >
        {/* Named for assistive tech without a second heading: the item's own title is the heading. */}
        <DialogTitle asChild>
          <span className="sr-only">Review Needs you item</span>
        </DialogTitle>
        {active && (
          <OverviewReview
            row={active}
            workspace={several ? (names.get(active.agent.projectId) ?? "") : ""}
            title={plainStatus(active)}
            short={short}
            index={position}
            count={keys.length}
            onMove={(offset) => {
              const key = keys[position + offset];
              if (key) setReview({ key, following: keys.slice(position + offset + 1) });
            }}
            onClose={close}
            onOpen={() => {
              returnFocus.current = false;
              close();
              onOpenAgent(active.agent.id);
            }}
            askLabel={askLabel}
            onAsk={(quote) => {
              returnFocus.current = false;
              close();
              onAsk(active.agent, quote);
            }}
            canAsk={canAsk}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
