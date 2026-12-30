import type { ReactNode } from "react";
import { api } from "@/auth/api";
import { MachineScope } from "@/machines/fleet";
import { useFleet, type Source } from "@/machines/fleet-context";
import type { PersonalWorkspace } from "@/personal/tasks";
import { AgentBotPage, PersonalBotAway, PersonalBotSettings } from "./agent-bot-page";
import { useAgentBots, workspaceBots } from "./agent-bots";
import { BotAvatar, CustomizeBotDialog } from "./avatars";
import { canConnectBot } from "./bot-connect";
import type { BotEntry } from "./bot-directory";
import { agentPreview } from "./bot-previews";
import { botRoom, ensureBotRoom } from "./bot-room";
import { BotSettings } from "./bot-settings";
import { ExternalBotSettings } from "./external-chat";
import { TeamConversation } from "./conversation";
import { ManagedBotRename } from "./rename-bot";
import { isUnread, TeamContext, useTeam } from "./state";

// `away`: a bot on another machine, whose full chat opens over there, so there is no way back.
// `face`: the bot's avatar at a given size, for the launcher's cluster.
// `settings`: the bot's settings, for whoever may change them, opened from the header's pencil and
// avatar; `character`: Customize character, opened from inside them. `rename` is an external bot's
// pencil instead.
// `panel`: the same settings as Manage bots shows them, to whoever can use the bot, with only what
// they may change to change. `own`: a bot only this person can use.
export type ChatEntry = BotEntry & {
  rename?: ReactNode;
  settings?: ((close: () => void, customize: () => void) => ReactNode) | undefined;
  panel: (close: () => void, customize: () => void) => ReactNode;
  character?: ((close: () => void) => ReactNode) | undefined;
  away?: boolean;
  face: (size: number, glance?: number) => ReactNode;
  own: boolean;
};

/**
 * Every bot this person can chat with here, in the order the lists show them, and whether they can
 * make one. The dock and Manage bots both read it, so the two never disagree.
 */
export function useBotRoster(props: PersonalWorkspace & { machine: string }) {
  const state = useTeam();
  const { activeTeam, solo, soloData, data, user, seen, go, goSolo } = state;
  const fleet = useFleet();
  const local = useAgentBots();
  const canCreatePersonal =
    (!!user && state.home.data?.personalSpaceId !== undefined) ||
    (local.available && state.personal.available && !state.team);
  const canCreateTeam = !!state.team;
  const canCreate = canCreatePersonal || canCreateTeam;
  const connects = canConnectBot(state.home.data, {
    personal: canCreatePersonal,
    activeTeam: !!activeTeam,
    team: !!state.team,
  });
  const sources: (Source | undefined)[] = fleet?.sources ?? [undefined];
  // Keep a machine and a private/shared space in the identity. Labels are not unique.
  const personal: ChatEntry[] = sources.flatMap((source) =>
    (source ? workspaceBots(source.agents, activeTeam?.id) : local.bots).flatMap((agent) => {
      const bot = agent.personalBot;
      if (!bot || agent.supervisor) return [];
      const key = JSON.stringify(["agent", source?.host.machineId, bot.id]);
      const connection = source ? source.connection.transport : local.connection;
      const canEdit = source?.canEdit ?? props.canEdit;
      const settings =
        canEdit && connection
          ? (close: () => void) => (
              <MachineScope source={source}>
                <PersonalBotSettings agent={agent} close={close} />
              </MachineScope>
            )
          : undefined;
      return [
        {
          key,
          away: !!source && source.host.machineId !== props.machine,
          name: bot.name,
          scope: source?.host.label ?? "",
          privateBot: !!activeTeam,
          own: true,
          indexed: !!source?.indexed,
          needsYou: agent.status === "needs_input" || agent.attention?.kind === "needs_input",
          starred: state.starred.includes(bot.id),
          draft: { team: "machine:" + agent.id, room: bot.id },
          unread: !!agent.attention && !agent.attention.seen,
          lastActive: Date.parse(agent.updatedAt),
          preview: { ...agentPreview(agent), local: { connection, session: agent.id } },
          settings,
          panel: settings ?? (() => <PersonalBotAway name={bot.name} />),
          avatar: (
            <BotAvatar
              name={bot.name}
              appearance={bot.appearance}
              size={24}
              working={agent.status === "working"}
            />
          ),
          face: (size: number, glance?: number) => (
            <BotAvatar
              name={bot.name}
              appearance={bot.appearance}
              size={size}
              working={agent.status === "working"}
              glance={glance}
            />
          ),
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
                canEdit={canEdit}
                docked
                botId={bot.id}
              />
            </MachineScope>
          ),
        },
      ];
    }),
  );
  const managed: ChatEntry[] = [
    { team: solo, resource: soloData, privateRoom: true },
    { team: activeTeam, resource: data, privateRoom: false },
  ].flatMap(({ team, resource, privateRoom }) => {
    const view = resource.data;
    if (!team || !user || !view) return [];
    return view.bots
      .filter((b) => b.canDm)
      .map((bot) => {
        const room = botRoom(view, user, bot.id);
        const open = privateRoom ? goSolo : go;
        const panel = (close: () => void, customize: () => void) => (
          <TeamContext
            value={{
              ...state,
              team,
              data: resource,
              // Going somewhere from the settings (a channel under Access) leaves them.
              go: (...to) => {
                close();
                open(...to);
              },
              place: { section: "room", ...(room && { room: room.id }), solo: privateRoom },
            }}
          >
            {bot.externalProvider ? (
              <ExternalBotSettings teamId={team.id} bot={bot} room={room?.id} close={close} />
            ) : (
              <BotSettings
                open
                onOpenChange={(next) => !next && close()}
                trigger={false}
                teamId={team.id}
                room={room?.id}
                view={view}
                bot={bot}
                working={false}
                onCustomize={customize}
                onModel={async (model) => {
                  await api.teamCommand(team.id, {
                    kind: "configure_bot",
                    botId: bot.id,
                    model,
                  });
                  await resource.refresh();
                }}
              />
            )}
          </TeamContext>
        );
        return {
          key: JSON.stringify([team.id, bot.id]),
          name: bot.name,
          scope: team.name,
          privateBot: privateRoom && !!activeTeam,
          own: privateRoom,
          panel,
          indexed: false,
          needsYou: false,
          starred: !!room && state.starred.includes(room.id),
          draft: room ? { team: team.id, room: room.id } : undefined,
          preview: {
            started: !!room?.lastAt,
            version: room?.lastAt ?? "",
            room: room && { team: team.id, room: room.id },
          },
          unread: !!room && isUnread(room, seen, user),
          lastActive: Date.parse(room?.lastAt ?? "") || 0,
          ...(bot.externalProvider
            ? {
                rename: (
                  <ManagedBotRename
                    bot={bot}
                    teamId={team.id}
                    user={user}
                    refresh={resource.refresh}
                  />
                ),
              }
            : bot.owner === user
              ? {
                  settings: room ? panel : undefined,
                  character: (close: () => void) => (
                    <CustomizeBotDialog
                      botName={bot.name}
                      initialAppearance={bot.appearance}
                      onSave={async (appearance) => {
                        await api.teamCommand(team.id, {
                          kind: "configure_bot",
                          botId: bot.id,
                          appearance,
                        });
                        await resource.refresh();
                      }}
                      onClose={close}
                    />
                  ),
                }
              : {}),
          avatar: <BotAvatar name={bot.name} size={24} appearance={bot.appearance} />,
          face: (size: number, glance?: number) => (
            <BotAvatar name={bot.name} size={size} appearance={bot.appearance} glance={glance} />
          ),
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
  const roster = [...personal, ...managed];
  const entries = [...roster].sort(
    (a, b) =>
      Number(b.needsYou) - Number(a.needsYou) ||
      Number(b.unread) - Number(a.unread) ||
      Number(b.starred) - Number(a.starred) ||
      b.lastActive - a.lastActive,
  );
  const counts = new Map<string, number>();
  for (const entry of entries) counts.set(entry.name, (counts.get(entry.name) ?? 0) + 1);
  const scopeOf = (entry: BotEntry) => (counts.get(entry.name) === 1 ? "" : entry.scope);
  // Until every list that could have a bot has answered, none does not mean there are none.
  const waiting = (resource: { data: unknown; error: unknown }) =>
    !resource.data && resource.error == null;
  const loading =
    !!user &&
    (waiting(state.home) || (!!solo && waiting(soloData)) || (!!activeTeam && waiting(data)));
  return { entries, scopeOf, canCreate, canCreatePersonal, canCreateTeam, connects, loading };
}
