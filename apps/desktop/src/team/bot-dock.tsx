import { Activity, useContext, useState } from "react";
import { ArrowUpRight, ChevronLeft, MessagesSquare, Minus, X } from "lucide-react";
import { CompactLayoutContext } from "@/components/compact-layout";
import { Button } from "@/components/ui/button";
import { cn } from "cn";
import { describeAuthError } from "@/auth/auth-state";
import { MachineScope } from "@/machines/fleet";
import { useFleet, type Source } from "@/machines/fleet-context";
import type { PersonalWorkspace } from "@/personal/tasks";
import { AgentBotPage } from "./agent-bot-page";
import { useAgentBots, workspaceBots } from "./agent-bots";
import { BotAvatar } from "./avatars";
import { botRoom, ensureBotRoom } from "./bot-room";
import { TeamConversation } from "./conversation";
import { isUnread, TeamContext, useTeam } from "./state";

type Props = PersonalWorkspace & { machine: string };
const quickChatLimit = 3;
const launcherClass =
  "ds-glass pointer-events-auto relative flex size-(--ds-size-touch) shrink-0 items-center justify-center rounded-full text-fg-primary outline-none hover:bg-fill-hover focus-visible:ring-1 focus-visible:ring-focus disabled:opacity-(--ds-opacity-40)";

function UnreadDot({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn("size-ds-2 shrink-0 rounded-full bg-attention-mark", className)}
    />
  );
}

export function BotDock(props: Props) {
  const { activeTeam, user } = useTeam();
  const compact = useContext(CompactLayoutContext);
  return compact ? null : <Dock key={JSON.stringify([user, activeTeam?.id])} {...props} />;
}

function Dock(props: Props) {
  const state = useTeam();
  const { activeTeam, solo, soloData, data, user, seen, go, goSolo } = state;
  const fleet = useFleet();
  const local = useAgentBots();
  const [open, setOpen] = useState(false);
  const [selected, pick] = useState<string | null>(null);
  const [busy, start] = useState(false);
  const [error, fail] = useState("");
  const sources: (Source | undefined)[] = fleet?.sources ?? [undefined];
  // Keep a machine and a private/shared space in the identity. Labels are not unique.
  const personal = sources.flatMap((source) =>
    (source ? workspaceBots(source.agents, activeTeam?.id) : local.bots).flatMap((agent) => {
      const bot = agent.personalBot;
      if (!bot || agent.supervisor || source?.indexed) return [];
      const key = JSON.stringify(["agent", source?.host.machineId, bot.id]);
      return [
        {
          key,
          name: bot.name,
          scope: source?.host.label ?? "",
          unread: !!agent.attention && !agent.attention.seen,
          lastActive: Date.parse(agent.updatedAt),
          avatar: <BotAvatar name={bot.name} size={24} working={agent.status === "working"} />,
          enter: () => Promise.resolve(),
          expand: () =>
            source && fleet
              ? fleet.visit(source.host, { kind: "teams", then: () => go("agent-bot", bot.id) })
              : go("agent-bot", bot.id),
          chat: () => (
            <MachineScope source={source}>
              <AgentBotPage
                {...props}
                workspace={source ? source.connection.workspace : props.workspace}
                canEdit={source?.canEdit ?? props.canEdit}
                docked
                botId={bot.id}
              />
            </MachineScope>
          ),
        },
      ];
    }),
  );
  const managed = [
    { team: solo, resource: soloData, privateRoom: true },
    { team: activeTeam, resource: data, privateRoom: false },
  ].flatMap(({ team, resource, privateRoom }) => {
    const view = resource.data;
    if (!team || !user || !view) return [];
    return view.bots
      .filter((b) => b.canDm)
      .map((bot) => {
        const room = botRoom(view, user, bot.id);
        return {
          key: JSON.stringify([team.id, bot.id]),
          name: bot.name,
          scope: team.name,
          unread: !!room && isUnread(room, seen, user),
          lastActive: Date.parse(room?.lastAt ?? "") || 0,
          avatar: <BotAvatar name={bot.name} size={24} appearance={bot.appearance} />,
          enter: async () => {
            if (!room) {
              await ensureBotRoom(team.id, view, user, bot.id);
              await resource.refresh();
            }
          },
          expand: () => room && (privateRoom ? goSolo : go)("room", room.id),
          chat: () =>
            room ? (
              <TeamContext
                value={{
                  ...state,
                  team,
                  data: resource,
                  go: privateRoom ? goSolo : go,
                  place: { section: "room", room: room.id, solo: privateRoom },
                }}
              >
                <TeamConversation
                  docked
                  id={room.id}
                  view={view}
                  teamId={team.id}
                  machine={props.machine}
                  workspace={props.workspace}
                />
              </TeamContext>
            ) : (
              <p className="px-ds-4 py-ds-3 text-ui text-fg-secondary">
                Chat unavailable. Reopen it from the bot list.
              </p>
            ),
        };
      });
  });
  const entries = [...personal, ...managed];
  const current = entries.find((e) => e.key === selected);
  if (!entries.length) return null;
  const hasOverflow = entries.length > quickChatLimit;
  const quickChats = hasOverflow
    ? [...entries]
        .sort(
          (a, b) =>
            Number(b.key === selected) - Number(a.key === selected) ||
            Number(b.unread) - Number(a.unread) ||
            b.lastActive - a.lastActive,
        )
        .slice(0, quickChatLimit)
    : entries;
  const unreadOverflow =
    hasOverflow && entries.some((entry) => entry.unread && !quickChats.includes(entry));
  const scopeOf = (entry: (typeof entries)[number]) =>
    entries.some((other) => other.key !== entry.key && other.name === entry.name)
      ? entry.scope
      : "";
  const openList = () => {
    fail("");
    pick(null);
    setOpen(true);
  };
  const openChat = async (entry: (typeof entries)[number]) => {
    start(true);
    fail("");
    try {
      await entry.enter();
      pick(entry.key);
      setOpen(true);
    } catch (err) {
      pick(null);
      setOpen(true);
      fail(describeAuthError(err));
    } finally {
      start(false);
    }
  };
  return (
    <aside
      data-bot-dock=""
      className={cn(
        "absolute right-ds-4 bottom-0 z-20 flex max-h-[calc(100%-var(--ds-layout-header))] max-w-[calc(100%-2*var(--ds-space-4))] flex-col items-end",
        !open && "pointer-events-none",
      )}
      aria-label="Bot chats"
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.defaultPrevented) {
          e.stopPropagation();
          setOpen(false);
        }
      }}
    >
      {!open ? (
        <div className="flex min-h-0 flex-col items-end gap-ds-1 pb-ds-4">
          <div className="flex min-h-0 flex-col gap-ds-2 overflow-y-auto p-ds-2">
            {quickChats.map((entry) => {
              const scope = scopeOf(entry);
              const label = `Open chat with ${entry.name}${scope ? ` (${scope})` : ""}`;
              return (
                <button
                  key={entry.key}
                  type="button"
                  className={launcherClass}
                  aria-label={label}
                  aria-description={entry.unread ? "Unread" : undefined}
                  title={label}
                  disabled={busy}
                  onClick={() => void openChat(entry)}
                >
                  {entry.avatar}
                  {entry.unread && (
                    <UnreadDot className="absolute top-0 right-0 ring-2 ring-surface" />
                  )}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            className={cn(launcherClass, "mr-ds-2")}
            aria-label="Open bot chats"
            aria-description={unreadOverflow ? "Unread" : undefined}
            title="Open bot chats"
            disabled={busy}
            onClick={hasOverflow ? openList : () => setOpen(true)}
          >
            <MessagesSquare className="size-ds-icon-lg" />
            {unreadOverflow && <UnreadDot className="absolute top-0 right-0 ring-2 ring-surface" />}
          </button>
        </div>
      ) : null}
      <div
        className={
          open
            ? "flex h-[min(720px,90dvh)] min-h-0 w-[360px] max-w-full flex-col overflow-hidden rounded-t-ds-lg border border-b-0 border-border-default bg-surface shadow-(--ds-shadow-floating) duration-(--ds-motion-duration-base) ease-ds-out motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-2"
            : "hidden"
        }
      >
        <div className="flex h-ds-header shrink-0 items-center gap-ds-1 px-ds-2 text-ui">
          {current && (
            <Button variant="ghost" size="icon" aria-label="All bots" onClick={openList}>
              <ChevronLeft />
            </Button>
          )}
          {current?.avatar ?? (
            <MessagesSquare className="mx-ds-2 size-ds-icon-sm text-fg-secondary" />
          )}
          <span className={cn("min-w-0 flex-1 truncate font-medium", current && "pl-ds-1")}>
            {current?.name ?? "Bot chats"}
          </span>
          {current && (
            <Button
              variant="ghost"
              size="icon"
              aria-label="Open full chat"
              onClick={current.expand}
            >
              <ArrowUpRight />
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            aria-label="Minimize bot chats"
            onClick={() => setOpen(false)}
          >
            <Minus />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Close bot chats"
            onClick={() => {
              pick(null);
              setOpen(false);
            }}
          >
            <X />
          </Button>
        </div>
        {current ? (
          <div key={current.key} className="min-h-0 flex-1">
            {/* Keep the draft and scroll position, but stop marking replies seen while minimized. */}
            <Activity mode={open ? "visible" : "hidden"}>{current.chat()}</Activity>
          </div>
        ) : (
          <div className="min-h-0 flex-1 space-y-px overflow-auto px-ds-2 pb-ds-2">
            {entries.map((entry) => (
              <button
                type="button"
                key={entry.key}
                disabled={busy}
                aria-description={entry.unread ? "Unread" : undefined}
                onClick={() => void openChat(entry)}
                className="flex min-h-(--ds-size-row) w-full items-center gap-ds-3 rounded-ds-sm px-ds-2 py-ds-1 text-left text-ui outline-none hover:bg-fill-hover focus-visible:ring-1 focus-visible:ring-focus disabled:opacity-(--ds-opacity-40)"
              >
                {entry.avatar}
                <span className="flex-1 truncate font-medium">{entry.name}</span>
                {scopeOf(entry) && (
                  <span className="max-w-[45%] truncate text-xs text-fg-secondary">
                    {entry.scope}
                  </span>
                )}
                {entry.unread && <UnreadDot />}
              </button>
            ))}
            {error && (
              <p role="alert" className="px-ds-2 py-ds-2 text-ui text-status-danger">
                {error}
              </p>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
