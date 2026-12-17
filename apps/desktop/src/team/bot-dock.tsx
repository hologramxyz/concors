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
import { TeamContext, useTeam } from "./state";

type Props = PersonalWorkspace & { machine: string };
export function BotDock(props: Props) {
  const { activeTeam, user } = useTeam();
  const compact = useContext(CompactLayoutContext);
  return compact ? null : <Dock key={JSON.stringify([user, activeTeam?.id])} {...props} />;
}

function Dock(props: Props) {
  const state = useTeam();
  const { activeTeam, solo, soloData, data, user, go, goSolo } = state;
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
          scope: "",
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
  return (
    <aside
      // Shut, it is a label floating over the board, so glass. Open, it is read in: the page's own
      // surface with the floating shadow, as the bubbles in it are the raised one.
      className={cn(
        "absolute right-ds-4 bottom-0 z-20 max-w-[calc(100%-2*var(--ds-space-4))] overflow-hidden rounded-t-ds-lg rounded-b-none!",
        open
          ? "border border-b-0 border-border-default bg-surface shadow-(--ds-shadow-floating)"
          : "ds-glass",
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
        <button
          type="button"
          className="flex h-(--ds-size-row) items-center gap-ds-2 px-ds-4 text-ui font-medium text-fg-primary outline-none hover:bg-fill-hover focus-visible:ring-1 focus-visible:ring-focus focus-visible:ring-inset"
          onClick={() => setOpen(true)}
          aria-label="Open bot chats"
        >
          {current?.avatar ?? <MessagesSquare className="size-ds-icon-sm text-fg-secondary" />}
          {current?.name ?? "Bot chats"}
          {!current && (
            <span className="text-xs text-fg-secondary tabular-nums">{entries.length}</span>
          )}
        </button>
      ) : null}
      <div
        className={
          open
            ? "flex h-[min(480px,75dvh)] w-[360px] max-w-full flex-col duration-(--ds-motion-duration-base) ease-ds-out motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-2"
            : "hidden"
        }
      >
        <div className="flex h-ds-header shrink-0 items-center gap-ds-1 px-ds-2 text-ui">
          {current && (
            <Button variant="ghost" size="icon" aria-label="All bots" onClick={() => pick(null)}>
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
            {entries.map((e) => (
              <button
                type="button"
                key={e.key}
                disabled={busy}
                onClick={async () => {
                  start(true);
                  fail("");
                  try {
                    await e.enter();
                    pick(e.key);
                  } catch (err) {
                    fail(describeAuthError(err));
                  } finally {
                    start(false);
                  }
                }}
                className="flex min-h-(--ds-size-row) w-full items-center gap-ds-3 rounded-ds-sm px-ds-2 py-ds-1 text-left text-ui outline-none hover:bg-fill-hover focus-visible:ring-1 focus-visible:ring-focus disabled:opacity-(--ds-opacity-40)"
              >
                {e.avatar}
                <span className="flex-1 truncate font-medium">{e.name}</span>
                {e.scope &&
                  entries.some((other) => other.key !== e.key && other.name === e.name) && (
                    <span className="max-w-[45%] truncate text-xs text-fg-secondary">
                      {e.scope}
                    </span>
                  )}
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
