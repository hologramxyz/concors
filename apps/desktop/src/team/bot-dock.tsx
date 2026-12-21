import { Activity, useContext, useEffect, useRef, useState } from "react";
import { ArrowUpRight, ChevronLeft, MessagesSquare, Minus, X } from "lucide-react";
import { CompactLayoutContext } from "@/components/compact-layout";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { BotDirectory, NewBot, BotDot, type BotEntry } from "./bot-directory";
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

type Props = PersonalWorkspace & { machine: string; tasks: boolean };
const quickChatLimit = 3;
const launcherClass =
  "ds-glass pointer-events-auto relative flex size-(--ds-size-touch) shrink-0 items-center justify-center rounded-full text-fg-primary outline-none hover:bg-fill-hover focus-visible:ring-1 focus-visible:ring-focus disabled:opacity-(--ds-opacity-40)";

export function BotDock(props: Props) {
  const { activeTeam, user, place } = useTeam();
  // Route changes dismiss the overlay. Conversation drafts live above it in TeamContext.
  return (
    <Dock
      key={JSON.stringify([user, activeTeam?.id, props.machine, props.tasks, place])}
      {...props}
    />
  );
}

function Dock(props: Props) {
  const compact = useContext(CompactLayoutContext);
  const state = useTeam();
  const { activeTeam, solo, soloData, data, user, seen, go, goSolo } = state;
  const fleet = useFleet();
  const local = useAgentBots();
  const canCreatePersonal =
    (!!user && state.home.data?.personalSpaceId !== undefined) ||
    (local.available && state.personal.available && !state.team);
  const canCreateTeam = !!state.team;
  const [open, setOpen] = useState(false);
  const [selected, pick] = useState<string | null>(null);
  const [busy, start] = useState(false);
  const [error, fail] = useState("");
  // Creating a DM may finish after the person has closed the dock or changed space.
  const opening = useRef(false);
  useEffect(
    () => () => {
      opening.current = false;
    },
    [],
  );

  const sources: (Source | undefined)[] = fleet?.sources ?? [undefined];
  // Keep a machine and a private/shared space in the identity. Labels are not unique.
  const personal: BotEntry[] = sources.flatMap((source) =>
    (source ? workspaceBots(source.agents, activeTeam?.id) : local.bots).flatMap((agent) => {
      const bot = agent.personalBot;
      if (!bot || agent.supervisor) return [];
      const key = JSON.stringify(["agent", source?.host.machineId, bot.id]);
      return [
        {
          key,
          name: bot.name,
          scope: source?.host.label ?? "",
          indexed: !!source?.indexed,
          needsYou: agent.status === "needs_input" || agent.attention?.kind === "needs_input",
          starred: state.starred.includes(bot.id),
          draft: { team: "machine:" + agent.id, room: bot.id },
          unread: !!agent.attention && !agent.attention.seen,
          lastActive: Date.parse(agent.updatedAt),
          avatar: <BotAvatar name={bot.name} size={24} working={agent.status === "working"} />,
          enter: () => Promise.resolve(undefined),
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
  const managed: BotEntry[] = [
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
          indexed: false,
          needsYou: false,
          starred: !!room && state.starred.includes(room.id),
          draft: room ? { team: team.id, room: room.id } : undefined,
          unread: !!room && isUnread(room, seen, user),
          lastActive: Date.parse(room?.lastAt ?? "") || 0,
          avatar: <BotAvatar name={bot.name} size={24} appearance={bot.appearance} />,
          enter: async () => {
            if (room) return room.id;
            const id = await ensureBotRoom(team.id, view, user, bot.id);
            await resource.refresh();
            return id;
          },
          expand: (id = room?.id) => {
            if (id) (privateRoom ? goSolo : go)("room", id);
          },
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
  const entries = [...personal, ...managed].sort(
    (a, b) =>
      Number(b.needsYou) - Number(a.needsYou) ||
      Number(b.unread) - Number(a.unread) ||
      Number(b.starred) - Number(a.starred) ||
      b.lastActive - a.lastActive,
  );
  const current = entries.find((e) => e.key === selected);
  if (!entries.length && !canCreatePersonal && !canCreateTeam) return null;
  const hasOverflow = entries.length > quickChatLimit;
  const quickChats =
    props.tasks && !compact
      ? (current && hasOverflow
          ? [current, ...entries.filter((entry) => entry !== current)]
          : entries
        ).slice(0, quickChatLimit)
      : [];
  const overflow = entries.find(
    (entry) => (entry.needsYou || entry.unread) && !quickChats.includes(entry),
  );
  const counts = new Map<string, number>();
  for (const entry of entries) counts.set(entry.name, (counts.get(entry.name) ?? 0) + 1);
  const scopeOf = (entry: BotEntry) => (counts.get(entry.name) === 1 ? "" : entry.scope);
  const openList = () => {
    fail("");
    pick(null);
    setOpen(true);
  };
  const minimize = () => {
    opening.current = false;
    setOpen(false);
  };
  const close = () => {
    pick(null);
    minimize();
    fail("");
  };
  const openChat = async (entry: BotEntry) => {
    opening.current = true;
    start(true);
    fail("");
    try {
      const room = await entry.enter();
      if (!opening.current) return;
      if (compact || entry.indexed) {
        close();
        entry.expand(room);
        return;
      }
      pick(entry.key);
      setOpen(true);
    } catch (err) {
      if (!opening.current) return;
      pick(null);
      setOpen(true);
      fail(describeAuthError(err));
    } finally {
      opening.current = false;
      start(false);
    }
  };
  const create = (
    <NewBot personal={canCreatePersonal} team={canCreateTeam} busy={busy} close={close} />
  );
  const directory = (
    <BotDirectory
      entries={entries}
      busy={busy}
      error={error}
      openChat={(entry) => void openChat(entry)}
      scopeOf={scopeOf}
    />
  );
  const launcher = (
    <button
      type="button"
      className={
        compact
          ? "mobile-glass pointer-events-auto relative flex size-(--ds-size-control-xl) shrink-0 items-center justify-center rounded-ds-pill text-fg-primary outline-none hover:bg-fill-hover focus-visible:ring-1 focus-visible:ring-focus"
          : cn(launcherClass, "mr-ds-2")
      }
      aria-label="Open bot chats"
      aria-description={overflow?.needsYou ? "Needs you" : overflow ? "Unread" : undefined}
      title="Open bot chats"
      disabled={busy}
      onClick={compact || hasOverflow ? openList : () => setOpen(true)}
    >
      <MessagesSquare className="size-ds-icon-lg" />
      {overflow && <BotDot needsYou={overflow.needsYou} floating />}
    </button>
  );
  if (compact)
    return (
      <aside data-bot-dock="" aria-label="Bot chats">
        {launcher}
        <Dialog open={open} onOpenChange={close}>
          <DialogContent
            size="fullscreen"
            showCloseButton={false}
            aria-describedby={undefined}
            className="bg-surface pt-[var(--mobile-safe-top)] pb-[var(--mobile-safe-bottom)]"
            onOpenAutoFocus={(event) => event.preventDefault()}
          >
            <div className="flex min-h-ds-header shrink-0 items-center gap-ds-2 px-ds-3">
              <DialogTitle className="min-w-0 flex-1 truncate">Bot chats</DialogTitle>
              {create}
              <Button variant="ghost" size="icon-xl" aria-label="Close bot chats" onClick={close}>
                <X />
              </Button>
            </div>
            {directory}
          </DialogContent>
        </Dialog>
      </aside>
    );
  return (
    <aside
      data-bot-dock=""
      className={cn(
        "absolute right-ds-4 bottom-0 z-20 flex max-h-[calc(100%-var(--ds-layout-header))] max-w-[calc(100%-2*var(--ds-space-4))] flex-col items-end",
        !open && "pointer-events-none",
        !open && !props.tasks && "bottom-[min(2*var(--ds-space-12),50%)]",
      )}
      aria-label="Bot chats"
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.defaultPrevented) {
          e.stopPropagation();
          minimize();
        }
      }}
    >
      {!open ? (
        <div className="flex min-h-0 flex-col items-end gap-ds-1 pb-ds-4">
          {quickChats.length > 0 && (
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
                    aria-description={
                      entry.needsYou ? "Needs you" : entry.unread ? "Unread" : undefined
                    }
                    title={label}
                    disabled={busy}
                    onClick={() => void openChat(entry)}
                  >
                    {entry.avatar}
                    {(entry.needsYou || entry.unread) && (
                      <BotDot needsYou={entry.needsYou} floating />
                    )}
                  </button>
                );
              })}
            </div>
          )}
          {launcher}
        </div>
      ) : null}
      <div
        className={
          open
            ? cn(
                "flex max-h-[min(720px,90dvh)] min-h-0 max-w-full flex-col overflow-hidden rounded-t-ds-lg border border-b-0 border-border-default bg-surface shadow-(--ds-shadow-floating) duration-(--ds-motion-duration-base) ease-ds-out motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-2",
                current
                  ? "h-[min(720px,90dvh)] w-[calc(var(--ds-layout-reading)*2/3)]"
                  : "w-[360px]",
              )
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
          {!current && create}
          {current && (
            <Button
              variant="ghost"
              size="icon"
              title="Open full chat"
              aria-label="Open full chat"
              onClick={() => {
                close();
                current.expand();
              }}
            >
              <ArrowUpRight />
            </Button>
          )}
          <Button variant="ghost" size="icon" aria-label="Minimize bot chats" onClick={minimize}>
            <Minus />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Close bot chats" onClick={close}>
            <X />
          </Button>
        </div>
        {current ? (
          <div
            key={current.key}
            // The dock stays narrow even on a wide desktop. Use the compact gutters and let
            // long bubbles fill the space beside the avatar, just as they do on a phone.
            className="min-h-0 flex-1 [--ds-layout-gutter:var(--ds-layout-gutter-compact)] [&_[data-message-box]]:max-w-full"
          >
            {/* Keep the draft and scroll position, but stop marking replies seen while minimized. */}
            <Activity mode={open ? "visible" : "hidden"}>{current.chat()}</Activity>
          </div>
        ) : (
          open && directory
        )}
      </div>
    </aside>
  );
}
