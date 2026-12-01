import type { ReactNode } from "react";
import { ChevronRight, MessageCircle } from "lucide-react";
import type { AgentInfo, SupervisorHandoff, WorkspaceSnapshot } from "@concors/protocol";
import { SidebarSection } from "@/components/sidebar-section";
import { BotIcon } from "./bot-icon";
import { botShape } from "./bot-shapes";
import { briefLine } from "./brief";
import { overviewGroups, reviewKey, type OverviewGroup, type OverviewRow } from "./overview-model";
import { QuickApproval } from "./quick-approval";
import { supervisorAgentName } from "./reference-context";
import type { useBoard } from "./use-overview";

/** Done shows the newest this many cards. */
const DONE_LIMIT = 20;

type Card =
  | { kind: "chat"; row: OverviewRow; owner: string; updatedAt: string }
  | { kind: "handoff"; handoff: SupervisorHandoff; updatedAt: string };

// What a waiting hand-off needs is a card of its own under Needs you, from the shared list, so the
// hand-off itself stays under In progress until it ends.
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
  canAsk,
}: {
  workspace: WorkspaceSnapshot | null;
  /** What it shows, read by the page, which also reviews its Needs you items. */
  board: ReturnType<typeof useBoard>;
  /** A bot's page; null is the original Supervisor's. */
  onOpenBot: (botId: string | null) => void;
  onReview: (key: string) => void;
  onAsk: (agent: AgentInfo) => void;
  canAsk: boolean;
}) {
  const { rows, owner, handoffs, latest } = board;
  const supervisorId = workspace?.supervisor?.id ?? "";
  const names = new Map(
    [...(workspace?.projects ?? []), ...(workspace?.closedProjects ?? [])].map((project) => [
      project.id,
      project.name,
    ]),
  );
  const botName = (id: string) =>
    id === supervisorId
      ? "Supervisor"
      : (workspace?.bots?.find((bot) => bot.id === id)?.name ?? "Supervisor");
  const avatar = (id: string) => (
    <BotIcon
      shape={botShape(workspace, id === supervisorId ? null : id)}
      className="size-4 shrink-0"
      aria-hidden="true"
    />
  );
  const open = (id: string) => onOpenBot(id === supervisorId ? null : id);
  const cards: Card[] = [
    ...rows.map((row) => ({
      kind: "chat" as const,
      row,
      owner: owner.get(row.agent.id) ?? supervisorId,
      updatedAt: row.updatedAt,
    })),
    ...handoffs.map((handoff) => ({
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
      className="chat-scroll flex min-h-0 min-w-0 flex-1 gap-4 overflow-x-auto px-4 pt-3 pb-4"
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
                <span className="shrink-0 pr-2 text-xs text-muted-foreground tabular-nums">
                  {all.length}
                </span>
              }
            >
              <ul className="space-y-2 pt-1">
                {shown.map((card) =>
                  card.kind === "chat" ? (
                    <ChatCard
                      key={card.row.agent.id}
                      row={card.row}
                      who={botName(card.owner)}
                      avatars={avatar(card.owner)}
                      workspace={names.get(card.row.agent.projectId) ?? ""}
                      onOpen={() =>
                        card.row.group === "Needs you"
                          ? onReview(reviewKey(card.row))
                          : open(card.owner)
                      }
                      onAsk={() => onAsk(card.row.agent)}
                      canAsk={canAsk}
                    />
                  ) : (
                    <BoardCard
                      key={card.handoff.id}
                      kind="handoff"
                      label={`Open ${botName(card.handoff.askedId)}`}
                      who={
                        <>
                          {avatar(card.handoff.askerId)}
                          <span className="min-w-0 truncate">{botName(card.handoff.askerId)}</span>
                          <ChevronRight className="size-3 shrink-0" aria-hidden="true" />
                          {avatar(card.handoff.askedId)}
                          <span className="min-w-0 truncate">{botName(card.handoff.askedId)}</span>
                        </>
                      }
                      title={card.handoff.title}
                      // What this request got back once it ended; while it runs, the asked
                      // bot's latest message.
                      line={
                        card.handoff.status === "failed"
                          ? (card.handoff.error ?? "")
                          : card.handoff.status === "done"
                            ? briefLine(card.handoff.reply ?? "")
                            : (latest.get(card.handoff.askedId) ?? "")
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
  avatars,
  workspace,
  onOpen,
  onAsk,
  canAsk,
}: {
  row: OverviewRow;
  who: string;
  avatars: ReactNode;
  workspace: string;
  onOpen: () => void;
  onAsk: () => void;
  canAsk: boolean;
}) {
  const { agent, needs } = row;
  const request = agent.pending[0]?.kind === "approval" ? agent.pending[0] : undefined;
  // What it needs, as its Overview row says it; otherwise its latest update or what it was asked.
  const line = needs
    ? needs.description || [needs.verb, needs.text].filter(Boolean).join(" ")
    : briefLine(row.update || row.task);
  return (
    <BoardCard
      kind="chat"
      label={`${row.group === "Needs you" ? "Review" : "Open"} ${supervisorAgentName(agent)}`}
      who={
        <>
          {avatars}
          <span className="min-w-0 truncate">{who}</span>
        </>
      }
      title={supervisorAgentName(agent)}
      workspace={workspace}
      line={line}
      onOpen={onOpen}
      actions={
        row.group === "Needs you" &&
        request && (
          // As on its Overview row: the answers from the left, asking at the right edge.
          <>
            <QuickApproval agent={agent} pending={request} className="pointer-events-auto" />
            <button
              type="button"
              disabled={!canAsk}
              onClick={onAsk}
              className="mobile-hit-area pointer-events-auto ml-auto flex items-center gap-1 rounded text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            >
              <MessageCircle className="size-3.5" />
              <span className="[text-box:trim-both_cap_alphabetic]">Ask Supervisor</span>
            </button>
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
}: {
  kind: "chat" | "handoff";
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
        <span className="truncate font-medium">{title}</span>
        {workspace && <span className="truncate text-xs text-muted-foreground">{workspace}</span>}
        {line && <span className="line-clamp-2 text-xs break-words text-foreground">{line}</span>}
        {actions && (
          <div className="mt-1.5 flex flex-wrap items-center gap-x-5 gap-y-2">{actions}</div>
        )}
      </div>
    </li>
  );
}
