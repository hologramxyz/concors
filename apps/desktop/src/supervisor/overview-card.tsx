import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { shortAge } from "@/lib/format-date";
import { RowWorking, SidebarDot } from "@/workspace/sidebar-tabs";
import { AskButton } from "./ask-button";
import { useExplanation } from "./explanation";
import { reviewKey, type OverviewRow } from "./overview-model";
import { plainStatus } from "./plain-status";
import { QuickApproval } from "./quick-approval";
import { supervisorAgentName } from "./reference-context";
import { TryAgain } from "./try-again";

/**
 * One chat on Overview, the same in List and on Board: its name in the title style (after its
 * workspace only when several workspaces are on screen); one plain sentence, where it stands in
 * everyday words (`plainStatus`), the same on a phone and in the Supervisor's chat; then, quietly, the files it changed and how long ago; then what it needs done, with "Ask
 * Supervisor" at the right. No model, no command, no path. The whole card is one target: a Needs
 * you card opens the review (or, on a phone, the chat), any other its chat; its own controls sit
 * above it.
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
  const { agent, needs } = row;
  const waiting = row.group === "Needs you";
  // The written explanation is the Needs you dialog's alone; asked for here still, as before, so the
  // dialog has it at once. Rows and cards say what each needs in the same short words everywhere.
  useExplanation(agent);
  const sentence = plainStatus(row);
  const failed = needs?.action === "Failed";
  const approval = agent.pending[0]?.kind === "approval" ? agent.pending[0] : undefined;
  const question = agent.pending[0]?.kind === "questions";
  const paused = needs?.action === "Queue paused";
  const name = agent.supervisor ? "Supervisor" : supervisorAgentName(agent);
  const title = workspace ? `${workspace} / ${name}` : name;
  const files = row.files;
  const quiet = [
    files ? `${files} ${files === 1 ? "file" : "files"} changed` : "",
    row.queued && !paused
      ? `${row.queued} ${row.queued === 1 ? "message" : "messages"} waiting`
      : "",
    shortAge(row.updatedAt, now),
  ].filter(Boolean);
  // The card's own controls take clicks above the button that spans it.
  const control = "pointer-events-auto";
  return (
    <li
      data-overview-card={layout}
      data-overview-needs-row={waiting ? "" : undefined}
      data-board-card={layout === "card" ? "chat" : undefined}
      className={cn(
        "relative rounded-lg border bg-background hover:bg-accent/40 has-[:focus-visible]:bg-accent/40",
        selected && "bg-accent/40",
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
        className="absolute inset-0 rounded-lg outline-none"
      />
      <div
        className={cn(
          "pointer-events-none relative flex min-w-0 flex-col gap-1.5",
          layout === "row" ? "px-4 py-3.5" : "p-3.5",
        )}
      >
        <div className="flex min-w-0 items-center gap-2">
          {/* Short of room, the workspace gives way first; the chat's name is cut only once the
              workspace is gone. */}
          <h3 className="flex min-w-0 flex-1 text-base font-medium" title={title}>
            {workspace && (
              <span className="min-w-0 truncate whitespace-pre text-muted-foreground">
                {workspace} /{" "}
              </span>
            )}
            {onReview ? (
              // The review opens from the card; its chat, from its name.
              <button
                type="button"
                role="link"
                onClick={onOpen}
                className={cn(
                  control,
                  "max-w-full shrink-0 truncate rounded-sm text-left outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring",
                )}
              >
                {name}
              </button>
            ) : (
              <span className="max-w-full shrink-0 truncate">{name}</span>
            )}
          </h3>
          {row.group === "Working" ? (
            <RowWorking />
          ) : row.group === "Ready for review" ? (
            <span className="flex shrink-0" aria-label="Not opened yet">
              <SidebarDot dot="done" />
            </span>
          ) : null}
        </div>
        <p
          data-overview-sentence=""
          className="flex min-w-0 items-start gap-2 text-sm leading-5 break-words text-foreground"
        >
          {waiting && (
            // Everything here waits on a person; a failure wears the failure colour.
            <span className="flex h-5 shrink-0 items-center">
              <SidebarDot dot="attention" failed={failed} />
            </span>
          )}
          <span className={cn("min-w-0", layout === "card" && "line-clamp-3")}>{sentence}</span>
        </p>
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums">
          {quiet.map((part) => (
            <span key={part}>{part}</span>
          ))}
          {!waiting && <AskButton label="Ask Supervisor" disabled={!canAsk} onClick={onAsk} />}
        </div>
        {waiting && (
          <div className="mt-1.5 flex flex-wrap items-center gap-x-5 gap-y-2">
            {approval ? (
              <QuickApproval agent={agent} pending={approval} className={control} />
            ) : failed ? (
              <TryAgain key={agent.turnId ?? agent.id} agent={agent} className={control} />
            ) : paused ? (
              <Button size="xs" variant="outline" className={control} onClick={onOpen}>
                Review queue
              </Button>
            ) : question && onReview ? (
              // A question is answered in the review, which has room for its choices.
              <Button size="xs" className={control} onClick={onReview}>
                Answer
              </Button>
            ) : (
              <Button size="xs" variant="outline" className={control} onClick={onOpen}>
                Open chat
              </Button>
            )}
            <AskButton label="Ask Supervisor" disabled={!canAsk} onClick={onAsk} />
          </div>
        )}
      </div>
    </li>
  );
}
