import type { ReactNode } from "react";
import { MessageCircle } from "lucide-react";
import type { AgentInfo, SupervisorHandoff, WorkspaceSnapshot } from "@concors/protocol";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { SidebarSection } from "@/components/sidebar-section";
import { BotWho } from "./bot-who";
import { botName as nameOf } from "./pane";
import { briefLine } from "./brief";
import { failureWords } from "@/agents/failure-words";
import { NeedsText } from "./overview";
import { overviewGroups, reviewKey, type OverviewGroup, type OverviewRow } from "./overview-model";
import { QuickApproval } from "./quick-approval";
import { TryAgain } from "./try-again";
import { cardPath, insideOwn, shortenPaths } from "./card-path";
import { supervisorAgentName } from "./reference-context";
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
  canAsk,
  leaving = false,
}: {
  workspace: WorkspaceSnapshot | null;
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
                        <BotWho workspace={workspace} owner={card.owner} handoff={card.handoff} />
                      }
                      request={card.handoff?.title}
                      roots={roots}
                      workspace={names.get(card.row.agent.projectId) ?? ""}
                      onOpen={() =>
                        card.row.group === "Needs you"
                          ? onReview(reviewKey(card.row))
                          : open(card.owner)
                      }
                      onAsk={() => onAsk(card.row.agent)}
                      askBot={{
                        label: `Ask ${botName(card.owner)}`,
                        onAsk: () => onAskBot(card.owner === supervisorId ? null : card.owner),
                        onOpen: () => open(card.owner),
                      }}
                      canAsk={canAsk}
                    />
                  ) : (
                    <BoardCard
                      key={card.handoff.id}
                      kind="handoff"
                      label={`Open ${botName(card.handoff.askedId)}`}
                      who={pair(card.handoff)}
                      title={shortenPaths(card.handoff.title, roots)}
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
  onOpen,
  onAsk,
  askBot,
  canAsk,
}: {
  row: OverviewRow;
  who: ReactNode;
  /** For a bot's own failed turn or paused queue: asking that bot, and opening its page. */
  askBot: { label: string; onAsk: () => void; onOpen: () => void };
  /** The hand-off's original request, when this item waits for one: the card's title then. */
  request?: string | undefined;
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
  // A bot's own item is that bot's conversation, which the card's first line already names: what
  // it needs is the title.
  const own = !!agent.supervisor && !request;
  const title = shorten(request ?? (own ? line : supervisorAgentName(agent)));
  // A bot's own failed turn or paused queue reads as its Overview row does ("Failed: …" in the
  // failure colour, "Queue paused: …"), and the bot itself is the one to ask about it.
  const stopped =
    own && (needs?.action === "Failed" || needs?.action === "Queue paused") ? needs : null;
  const ask = (label: string, onClick: () => void) => (
    <button
      type="button"
      disabled={!canAsk}
      onClick={onClick}
      className="mobile-hit-area pointer-events-auto ml-auto flex items-center gap-1 rounded text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
    >
      <MessageCircle className="size-3.5" />
      <span className="[text-box:trim-both_cap_alphabetic]">{label}</span>
    </button>
  );
  if (stopped)
    return (
      <BoardCard
        kind="chat"
        label={`Review ${title}`}
        who={who}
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
                onClick={askBot.onOpen}
              >
                Review queue
              </Button>
            )}
            {ask(askBot.label, askBot.onAsk)}
          </>
        }
      />
    );
  return (
    <BoardCard
      kind={request ? "handoff" : "chat"}
      label={`${row.group === "Needs you" ? "Review" : "Open"} ${title}`}
      who={who}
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
