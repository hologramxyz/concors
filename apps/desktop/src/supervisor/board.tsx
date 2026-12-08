import type { ReactNode } from "react";
import type { AgentInfo, SupervisorHandoff, WorkspaceSnapshot } from "@concors/protocol";
import { cn } from "cn";
import { SidebarSection } from "@/components/sidebar-section";
import { BotWho } from "./bot-who";
import { botName as nameOf } from "./pane";
import { briefLine } from "./brief";
import { failureWords } from "@/agents/failure-words";
import { overviewGroups, reviewKey, type OverviewGroup, type OverviewRow } from "./overview-model";
import { cardPath, insideOwn, shortenPaths } from "./card-path";
import { supervisorAgentName } from "./reference-context";
import { SessionCard } from "./session-row";
import { sessionKind, shortTitle } from "./session-state";
import type { useBoard } from "./use-overview";

/** Done shows the newest this many cards. */
const DONE_LIMIT = 20;

type Card =
  | {
      kind: "chat";
      row: OverviewRow;
      owner: string;
      /** The open hand-off this waiting item came from, whose card it then is. */
      handoff?: SupervisorHandoff | undefined;
      updatedAt: string;
    }
  | { kind: "handoff"; handoff: SupervisorHandoff; updatedAt: string };

const handoffGroup = (status: SupervisorHandoff["status"]): OverviewGroup =>
  status === "needs you" || status === "in progress" ? "In progress" : "Done";

/**
 * Every bot's work on the Supervisor's page, in place of its chat: what needs the person, what is
 * in progress and what is done, side by side. A card is a chat some bot owns or a request one bot
 * handed another. Needs you cards answer as Overview's rows do and open the Needs you review;
 * any other card opens the bot whose work it is.
 */
export function SupervisorBoard({
  workspace,
  board,
  onOpenBot,
  onReview,
  onAsk,
  onAskBot,
  onOpenChat,
  canAsk,
  leaving = false,
  botId = null,
  askLabel = "Ask Supervisor",
}: {
  workspace: WorkspaceSnapshot | null;
  /** On a bot's own page, that bot: its cards need not name it. */
  botId?: string | null;
  /** Asking on this page: the Supervisor, or the bot whose page it is. */
  askLabel?: string;
  /** Fading out as the chat comes back: on screen, out of reach. */
  leaving?: boolean;
  /** What it shows, read by the page, which also reviews its Needs you items. */
  board: ReturnType<typeof useBoard>;
  /** A bot's page; null is the original Supervisor's. */
  onOpenBot: (botId: string | null) => void;
  onReview: (key: string) => void;
  onAsk: (agent: AgentInfo) => void;
  /** Asks a bot about its own failed turn or paused queue, on its page; null is the original's. */
  onAskBot: (botId: string | null) => void;
  /** Opens a card's chat, in its workspace. */
  onOpenChat: (sessionId: string) => void;
  canAsk: boolean;
}) {
  const { rows, owner, handoffs, waits } = board;
  const supervisorId = workspace?.supervisor?.id ?? "";
  const names = new Map(
    [...(workspace?.projects ?? []), ...(workspace?.closedProjects ?? [])].map((project) => [
      project.id,
      project.name,
    ]),
  );
  const botName = (id: string) => nameOf(workspace, id);
  // Asker first, then the bot it asked.
  const pair = (handoff: SupervisorHandoff) => (
    <BotWho workspace={workspace} owner={handoff.askedId} handoff={handoff} />
  );
  const roots = (workspace?.projects ?? []).map((project) => project.directory);
  const open = (id: string) => onOpenBot(id === supervisorId ? null : id);
  // A hand-off whose waiting item shows as its card is not shown a second time.
  const shownAsWaiting = new Set([...waits.values()].map((handoff) => handoff.id));
  const cards: Card[] = [
    ...rows.map((row) => ({
      kind: "chat" as const,
      row,
      owner: owner.get(row.agent.id) ?? supervisorId,
      handoff: waits.get(row.agent.id),
      updatedAt: row.updatedAt,
    })),
    ...handoffs
      .filter((handoff) => !shownAsWaiting.has(handoff.id))
      .map((handoff) => ({
        kind: "handoff" as const,
        handoff,
        updatedAt: handoff.updatedAt,
      })),
  ].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const group = (card: Card) =>
    card.kind === "chat" ? card.row.group : handoffGroup(card.handoff.status);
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
        const all = cards.filter((card) => group(card) === title);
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
                {shown.map((card) =>
                  card.kind === "chat" ? (
                    <ChatCard
                      key={card.row.agent.id}
                      row={card.row}
                      who={
                        card.owner === botId && !card.handoff ? null : (
                          <BotWho workspace={workspace} owner={card.owner} handoff={card.handoff} />
                        )
                      }
                      askLabel={askLabel}
                      request={card.handoff?.title}
                      roots={roots}
                      workspace={names.get(card.row.agent.projectId) ?? ""}
                      onReview={() => onReview(reviewKey(card.row))}
                      onOpenOwner={() => open(card.owner)}
                      onOpenChat={() => onOpenChat(card.row.agent.id)}
                      onAsk={() => onAsk(card.row.agent)}
                      askBot={{
                        label: `Ask ${botName(card.owner)}`,
                        onAsk: () => onAskBot(card.owner === supervisorId ? null : card.owner),
                      }}
                      canAsk={canAsk}
                    />
                  ) : (
                    <BoardCard
                      key={card.handoff.id}
                      kind="handoff"
                      label={`Open ${botName(card.handoff.askedId)}`}
                      who={pair(card.handoff)}
                      title={shortTitle(shortenPaths(card.handoff.title, roots))}
                      // What this request got back once it ended. While it runs, nothing: the
                      // asked bot's latest message may be about something else.
                      failed={card.handoff.status === "failed"}
                      line={
                        card.handoff.status === "failed"
                          ? failureWords(card.handoff.error)
                          : card.handoff.status === "done"
                            ? shortenPaths(briefLine(card.handoff.reply ?? ""), roots)
                            : ""
                      }
                      onOpen={() => open(card.handoff.askedId)}
                    />
                  ),
                )}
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
  who,
  request,
  workspace,
  roots,
  onReview,
  onOpenOwner,
  onOpenChat,
  onAsk,
  askBot,
  askLabel,
  canAsk,
}: {
  row: OverviewRow;
  askLabel: string;
  who: ReactNode;
  /** For a bot's own failed turn or paused queue: asking that bot, as before. */
  askBot: { label: string; onAsk: () => void };
  /** The hand-off's original request, when this item waits for one: the card's title then. */
  request?: string | undefined;
  workspace: string;
  /** The machine's workspace folders, which a file a bot names is shortened against. */
  roots: readonly string[];
  onReview: () => void;
  onOpenOwner: () => void;
  onOpenChat: () => void;
  onAsk: () => void;
  canAsk: boolean;
}) {
  const { agent } = row;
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
  // A bot's own item is that bot's conversation, which the card's first line already names.
  const own = !!agent.supervisor && !request;
  const title = shortTitle(shorten(request ?? supervisorAgentName(agent)));
  const needs = row.group === "Needs you";
  return (
    <SessionCard
      kind={request ? "handoff" : "chat"}
      agent={agent}
      update={shorten(row.update)}
      task={shorten(row.task)}
      who={who}
      workspace={own ? "" : workspace}
      title={title}
      cardLabel={`${needs ? "Review" : "Open"} ${title}`}
      onCard={needs ? onReview : onOpenOwner}
      onOpen={own ? onOpenOwner : onOpenChat}
      onAnswer={onReview}
      // Asking is the Supervisor's on its page; a bot's own failed turn or paused queue is asked
      // of that bot, as before.
      ask={
        own && (sessionKind(agent) === "failed" || sessionKind(agent) === "paused")
          ? { label: askBot.label, onAsk: askBot.onAsk, canAsk }
          : { label: askLabel, onAsk, canAsk }
      }
      short={pathOf}
    />
  );
}

/**
 * One card: whose work it is, then its title, its workspace and its latest line, two lines at
 * most. The whole card is one target, as an Overview row is; its own controls sit above it.
 */
function BoardCard({
  kind,
  label,
  who,
  title,
  workspace,
  line,
  onOpen,
  actions,
  failed = false,
  titleText,
}: {
  kind: "chat" | "handoff";
  /** The title as styled text, in place of `title`, which still names the card. */
  titleText?: ReactNode;
  /** Ended without its request done: "Failed" beside the title, and the reason on one line. */
  failed?: boolean;
  label: string;
  who: ReactNode;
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
        <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
          {who}
        </span>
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
