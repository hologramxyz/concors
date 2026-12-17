import { Activity, useContext, useState } from "react";
import { ArrowUpRight, ChevronLeft, MessagesSquare, Minus, X } from "lucide-react";
import { CompactLayoutContext } from "@/components/compact-layout";
import { Button } from "@/components/ui/button";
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
          avatar: <BotAvatar name={bot.name} size={25} working={agent.status === "working"} />,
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
          avatar: <BotAvatar name={bot.name} size={25} appearance={bot.appearance} />,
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
              <p className="p-4 text-ui">Chat unavailable. Reopen it from the bot list.</p>
            ),
        };
      });
  });
  const entries = [...personal, ...managed];
  const current = entries.find((e) => e.key === selected);
  if (!entries.length) return null;
  return (
    <aside
      className="absolute right-4 bottom-0 z-20 max-w-[calc(100%-2rem)] overflow-hidden rounded-t-xl border border-b-0 bg-background shadow-[0_6px_32px_#0002]"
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
          className="flex h-11 items-center gap-2 px-4 text-ui font-medium hover:bg-muted"
          onClick={() => setOpen(true)}
          aria-label="Open bot chats"
        >
          {current?.avatar ?? <MessagesSquare className="size-4" />}
          {current?.name ?? "Bot chats"}
          <span className="text-xs text-muted-foreground">{current ? "" : entries.length}</span>
        </button>
      ) : null}
      <div className={open ? "flex h-[min(35rem,75dvh)] w-[26rem] max-w-full flex-col" : "hidden"}>
        <div className="flex h-12 shrink-0 items-center gap-2 border-b px-2 text-ui">
          {current && (
            <Button variant="ghost" size="icon-sm" aria-label="All bots" onClick={() => pick(null)}>
              <ChevronLeft />
            </Button>
          )}
          {current?.avatar ?? <MessagesSquare className="ml-2 size-4" />}
          <span className="min-w-0 flex-1 truncate font-medium">
            {current?.name ?? "Bot chats"}
          </span>
          {current && (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Open full chat"
              onClick={current.expand}
            >
              <ArrowUpRight />
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Minimize bot chats"
            onClick={() => setOpen(false)}
          >
            <Minus />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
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
          <div className="overflow-auto p-2">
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
                className="flex w-full items-center gap-3 rounded-lg p-3 text-left text-ui hover:bg-muted"
              >
                {e.avatar}
                <span className="flex-1 truncate font-medium">{e.name}</span>
                {e.scope &&
                  entries.some((other) => other.key !== e.key && other.name === e.name) && (
                    <span className="max-w-[45%] truncate text-xs text-muted-foreground">
                      {e.scope}
                    </span>
                  )}
              </button>
            ))}
            {error && (
              <p role="alert" className="p-3 text-ui text-destructive">
                {error}
              </p>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
