import type { ReactNode } from "react";
import { AskButton } from "./ask-button";
import type { AgentInfo, WorkspaceSnapshot } from "@concors/protocol";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { SidebarSection } from "@/components/sidebar-section";
import { briefLine } from "./brief";
import { NeedsText } from "./overview";
import { overviewGroups, reviewKey, type OverviewRow } from "./overview-model";
import { QuickApproval } from "./quick-approval";
import { TryAgain } from "./try-again";
import { cardPath, insideOwn, shortenPaths } from "./card-path";
import { supervisorAgentName } from "./reference-context";
import type { useBoard } from "./use-overview";

/** Done shows the newest this many cards. */
const DONE_LIMIT = 20;

/**
 * The Supervisor's work, in place of its chat: what needs the person, what is in progress and what
 * is done, side by side. A card is a chat the Supervisor owns, or the Supervisor's own conversation
 * while it waits on the person. Needs you cards answer as Overview's rows do and open the Needs you
 * review; any other card opens its chat.
 */
export function SupervisorBoard({
  workspace,
  board,
  onOpenAgent,
  onReview,
  onAsk,
  onAskSupervisor,
  canAsk,
  leaving = false,
}: {
  workspace: WorkspaceSnapshot | null;
  /** Fading out as the chat comes back: on screen, out of reach. */
  leaving?: boolean;
  /** What it shows, read by the page, which also reviews its Needs you items. */
  board: ReturnType<typeof useBoard>;
  onOpenAgent: (sessionId: string) => void;
  onReview: (key: string) => void;
  onAsk: (agent: AgentInfo) => void;
  /** Asks the Supervisor about its own failed turn or paused queue, in its chat. */
  onAskSupervisor: () => void;
  canAsk: boolean;
}) {
  const { rows } = board;
  const names = new Map(
    [...(workspace?.projects ?? []), ...(workspace?.closedProjects ?? [])].map((project) => [
      project.id,
      project.name,
    ]),
  );
  const roots = (workspace?.projects ?? []).map((project) => project.directory);
  return (
    <div
      data-board=""
      data-glide-leaving={leaving ? "" : undefined}
      aria-hidden={leaving || undefined}
      className={cn(
        "chat-scroll flex min-h-0 min-w-0 flex-1 gap-4 overflow-x-auto px-4 pt-3 pb-4",
        leaving && "pointer-events-none absolute inset-0",
      )}
    >
      {overviewGroups.map((title) => {
        const all = rows.filter((row) => row.group === title);
        const shown = title === "Done" ? all.slice(0, DONE_LIMIT) : all;
        return (
          <div
            key={title}
            data-board-column={title}
            className="chat-scroll min-h-0 min-w-[220px] flex-1 basis-0 overflow-y-auto"
          >
            <SidebarSection
              title={title}
              label
              action={
                title === "Needs you" && all.length > 0 ? (
                  // What waits on the person, as the Kanban's own badge counts it.
                  <span
                    data-board-needs-count=""
                    className="mr-2 shrink-0 rounded-full bg-warning px-1.5 text-[11px] leading-4 font-medium text-warning-foreground tabular-nums"
                  >
                    {all.length}
                  </span>
                ) : (
                  <span className="shrink-0 pr-2 text-xs text-muted-foreground tabular-nums">
                    {all.length}
                  </span>
                )
              }
            >
              <ul className="space-y-2 pt-1">
                {shown.map((row) => (
                  <ChatCard
                    key={row.agent.id}
                    row={row}
                    roots={roots}
                    workspace={names.get(row.agent.projectId) ?? ""}
                    onOpen={() =>
                      row.group === "Needs you"
                        ? onReview(reviewKey(row))
                        : onOpenAgent(row.agent.id)
                    }
                    onAsk={() => onAsk(row.agent)}
                    onAskSupervisor={onAskSupervisor}
                    canAsk={canAsk}
                  />
                ))}
              </ul>
            </SidebarSection>
          </div>
        );
      })}
    </div>
  );
}

function ChatCard({
  row,
  workspace,
  roots,
  onOpen,
  onAsk,
  onAskSupervisor,
  canAsk,
}: {
  row: OverviewRow;
  /** For the Supervisor's own failed turn or paused queue: asking it, in its chat. */
  onAskSupervisor: () => void;
  workspace: string;
  /** The machine's workspace folders, which a file a bot names is shortened against. */
  roots: readonly string[];
  onOpen: () => void;
  onAsk: () => void;
  canAsk: boolean;
}) {
  const { agent, needs } = row;
  const approval = agent.pending[0]?.kind === "approval" ? agent.pending[0] : undefined;
  // A question is answered in the Needs you review, which has room for its choices.
  const question = agent.pending[0]?.kind === "questions";
  const failed = needs?.action === "Failed";
  // Paths from the session's folder or the workspace it is in (a bot works from its own folder);
  // any other path by its last two parts. Titles and lines alike, so no card shows a full path.
  // A bot's own conversation works in its own folder, whose name is only its ID: a path there
  // is written from inside it.
  const home = agent.supervisor ? agent.directory : null;
  const places = home ? roots : [agent.directory, ...roots];
  const shorten = (text: string) => shortenPaths(insideOwn(text, home), places);
  const pathOf = (path: string) => {
    const inside = insideOwn(path, home);
    return inside === path ? cardPath(path, places) : inside;
  };
  // What it needs, as its Overview row says it; otherwise its latest update or what it was asked.
  const line = shorten(
    needs
      ? // Codex gives the tool's name as the reason, which is no words of its own.
        (needs.description !== needs.verb && needs.description) ||
          [needs.verb, needs.path ? pathOf(needs.text) : needs.text].filter(Boolean).join(" ")
      : briefLine(row.update || row.task),
  );
  // The Supervisor's own item is its conversation: what it needs is the title.
  const own = !!agent.supervisor;
  const title = shorten(own ? line : supervisorAgentName(agent));
  // Its own failed turn or paused queue reads as an Overview row does ("Failed: …" in the failure
  // colour, "Queue paused: …"), and the Supervisor itself is the one to ask about it.
  const stopped =
    own && (needs?.action === "Failed" || needs?.action === "Queue paused") ? needs : null;
  const ask = (label: string, onClick: () => void) => (
    <AskButton label={label} disabled={!canAsk} onClick={onClick} />
  );
  if (stopped)
    return (
      <BoardCard
        kind="chat"
        label={`Review ${title}`}
        title={title}
        titleText={
          <NeedsText
            needs={{ ...stopped, text: shorten(stopped.text) }}
            short={pathOf}
            dot={false}
            title
          />
        }
        failed={stopped.action === "Failed"}
        line=""
        onOpen={onOpen}
        actions={
          <>
            {stopped.action === "Failed" && (
              <TryAgain
                key={agent.turnId ?? agent.id}
                agent={agent}
                className="pointer-events-auto"
              />
            )}
            {stopped.action === "Queue paused" && (
              // As on its Overview row, outlined as the chat's own "Review queue".
              <Button
                size="xs"
                variant="outline"
                className="pointer-events-auto"
                onClick={onAskSupervisor}
              >
                Review queue
              </Button>
            )}
            {ask("Ask Supervisor", onAskSupervisor)}
          </>
        }
      />
    );
  return (
    <BoardCard
      kind="chat"
      label={`${row.group === "Needs you" ? "Review" : "Open"} ${title}`}
      title={title}
      workspace={workspace}
      line={own ? "" : line}
      onOpen={onOpen}
      actions={
        row.group === "Needs you" &&
        (approval || question || failed) && (
          // As on its Overview row: the answers, or trying a failure again, from the left, asking
          // at the right edge.
          <>
            {approval ? (
              <QuickApproval agent={agent} pending={approval} className="pointer-events-auto" />
            ) : failed ? (
              <TryAgain
                key={agent.turnId ?? agent.id}
                agent={agent}
                className="pointer-events-auto"
              />
            ) : (
              <Button size="xs" className="pointer-events-auto" onClick={onOpen}>
                Answer
              </Button>
            )}
            {ask("Ask Supervisor", onAsk)}
          </>
        )
      }
    />
  );
}

/**
 * One card: its title, its workspace and its latest line, two lines at most. The whole card is one
 * target, as an Overview row is; its own controls sit above it.
 */
function BoardCard({
  kind,
  label,
  title,
  workspace,
  line,
  onOpen,
  actions,
  failed = false,
  titleText,
}: {
  kind: "chat";
  /** The title as styled text, in place of `title`, which still names the card. */
  titleText?: ReactNode;
  /** Ended without its request done: "Failed" beside the title, and the reason on one line. */
  failed?: boolean;
  label: string;
  title: string;
  workspace?: string;
  line: string;
  onOpen: () => void;
  actions?: ReactNode;
}) {
  return (
    <li
      data-board-card={kind}
      className="relative rounded-lg border bg-background text-ui hover:bg-accent/40 has-[:focus-visible]:bg-accent/40"
    >
      <button
        type="button"
        aria-label={label}
        onClick={onOpen}
        className="absolute inset-0 rounded-lg outline-none"
      />
      <div className="pointer-events-none relative flex min-w-0 flex-col gap-1 p-3">
        {titleText ? (
          <span data-board-failed={failed ? "" : undefined} className="truncate font-medium">
            {titleText}
          </span>
        ) : failed ? (
          // As Overview marks a failed row: the word beside its name, in the destructive colour.
          <span className="flex min-w-0 items-center gap-2">
            <span className="min-w-0 truncate font-medium">{title}</span>
            <span data-board-failed="" className="shrink-0 text-xs text-destructive">
              Failed
            </span>
          </span>
        ) : (
          <span className="truncate font-medium">{title}</span>
        )}
        {workspace && <span className="truncate text-xs text-muted-foreground">{workspace}</span>}
        {line && (
          <span
            className={cn(
              "text-xs break-words text-foreground",
              failed ? "truncate" : "line-clamp-2",
            )}
          >
            {line}
          </span>
        )}
        {actions && (
          <div className="mt-1.5 flex flex-wrap items-center gap-x-5 gap-y-2">{actions}</div>
        )}
      </div>
    </li>
  );
}
