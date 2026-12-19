import { useFleet, resourceKey, type Source } from "@/machines/fleet-context";
import { workspaceBots } from "./agent-bots";
import { useState, useSyncExternalStore } from "react";
import { Pencil, Star, Box, Hash, Lock, Plus, SquareKanban, Users } from "lucide-react";
import { cn } from "cn";
import { api } from "@/auth/api";
import { describeAuthError } from "@/auth/auth-state";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAgentBots } from "./agent-bots";
import { PersonalSpace } from "./provider";
import { SidebarSection } from "@/components/sidebar-section";
import { Button } from "@/components/ui/button";
import { SidebarItem } from "@/components/ui/sidebar-item";
import { StatusMark } from "@/components/ui/status-mark";
import { useRunningPreviews } from "@/host/use-running-previews";
import { SidebarDot } from "@/workspace/sidebar-tabs";
import { BotAvatar } from "./avatars";
import { botRoom, ensureBotRoom } from "./bot-room";
import { isUnread, placeTitle, useTeam } from "./state";
import { RevealList } from "@/components/ui/reveal";
import { useAgents } from "@/agents/context";
import { AgentStatusIcon } from "@/agents/activity";
import { chatAgentStatus } from "@/agents/agent-status";
import { chatName } from "@/agents/chat-actions";
import { botStartFor } from "./bot-start";

function Row({
  label,
  runtime,
  roomId,
  icon,
  current,
  count,
  unread,
  needsYou,
  disabled,
  onClick,
}: {
  label: string;
  runtime?: string | undefined;
  roomId?: string | undefined;
  icon: React.ReactNode;
  current: boolean;
  count?: number;
  unread?: boolean;
  /** What is unread waits for an answer: the attention mark. */
  needsYou?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  const { drafts, team, starred } = useTeam();
  const draft = useSyncExternalStore(
    drafts.subscribe,
    () => !!roomId && !!team && drafts.hasDraft(team.id, roomId),
  );
  return (
    <SidebarItem
      type="button"
      aria-label={label}
      aria-description={runtime}
      title={runtime}
      selected={current}
      data-unread={unread || undefined}
      disabled={disabled}
      onClick={onClick}
      className={cn(!current && (unread ? "font-medium text-fg-primary" : "text-fg-secondary"))}
      icon={<span className="flex h-4 min-w-4 shrink-0 items-center justify-center">{icon}</span>}
      label={label}
      trailing={
        <>
          {draft && !current && (
            <span title="Unsent draft">
              <Pencil className="size-ds-icon-xs" />
            </span>
          )}
          {roomId && starred.includes(roomId) && <Star className="size-ds-icon-xs fill-current" />}
          {unread ? (
            <span
              aria-hidden="true"
              title="Unread"
              className="flex size-4 items-center justify-center"
            >
              <SidebarDot dot={needsYou ? "attention" : "done"} />
            </span>
          ) : count ? (
            <span
              aria-hidden="true"
              className={cn("text-xs tabular-nums", !current && "text-fg-secondary")}
            >
              {count}
            </span>
          ) : null}
        </>
      }
    />
  );
}

/** Personal work remains available when Teams is disabled or still loading. */
export function TeamNav({ section, active }: { section: "tasks" | "artifacts"; active: boolean }) {
  const { activeTeam, solo, soloData, data, go, goSolo, place } = useTeam();
  const fleet = useFleet();
  const shared = !!activeTeam;
  const { personal } = useRunningPreviews(section === "artifacts");
  const previews =
    personal.length +
    (fleet?.sources.reduce((sum, source) => sum + (source.previewCount ?? 0), 0) ?? 0);
  const current =
    active && (place.section === section || (section === "tasks" && place.section === "personal"));
  if (section === "tasks")
    return (
      <Row
        label="Tasks"
        icon={<SquareKanban className="size-ds-icon-sm" />}
        current={current}
        onClick={() => go("personal")}
      />
    );
  return (
    <Row
      label="Artifacts"
      icon={<Box className="size-ds-icon-sm" />}
      current={current}
      count={
        previews +
        (solo ? (soloData.data?.artifacts.length ?? 0) : 0) +
        (shared ? (data.data?.artifacts.length ?? 0) : 0)
      }
      onClick={() => (shared ? go("artifacts") : goSolo("artifacts"))}
    />
  );
}

function ConversationRows({
  active,
  kind,
  onOpenAgent,
}: {
  active: boolean;
  kind: "bot" | "channel";
  onOpenAgent?: ((id: string) => void) | undefined;
}) {
  const { user, team, data, go, place, seen, starred } = useTeam();
  const fleet = useFleet();
  const agents = useAgents();
  const [opening, setOpening] = useState<string | null>(null);
  const [error, setError] = useState("");
  const view = data.data;
  const on = (room: string) => active && place.section === "room" && place.room === room;
  if (!user || !team || !view) return null;
  // A bot's direct message is made the first time someone opens it.
  const openBot = async (bot: string) => {
    if (!user || !team || !view || opening) return;
    const room = botRoom(view, user, bot);
    if (room) return go("room", room.id);
    setOpening(bot);
    setError("");
    try {
      const id = await ensureBotRoom(team.id, view, user, bot);
      await data.refresh();
      go("room", id);
    } catch (err) {
      setError(describeAuthError(err));
    } finally {
      setOpening(null);
    }
  };
  const rank = (id: string) => (starred.includes(id) ? starred.indexOf(id) : Infinity);
  const channels =
    view?.rooms
      .filter((r) => r.kind === "channel")
      .sort((a, b) => rank(a.id) - rank(b.id) || a.name.localeCompare(b.name)) ?? [];

  if (kind === "channel")
    return (
      <RevealList>
        {channels.map((room) => (
          <Row
            key={room.id}
            roomId={room.id}
            label={room.name}
            icon={
              room.visibility === "private" ? (
                <Lock className="size-ds-icon-xs" />
              ) : (
                <Hash className="size-ds-icon-sm" />
              )
            }
            current={on(room.id)}
            unread={!on(room.id) && isUnread(room, seen, user)}
            onClick={() => go("room", room.id)}
          />
        ))}
      </RevealList>
    );
  const startedChats = (fleet?.sources ?? (onOpenAgent ? [undefined] : [])).flatMap((source) =>
    (source?.agents ?? agents).flatMap((agent) => {
      const start = botStartFor(agent, user, team.id);
      return start ? [{ agent, source, botId: start.botId }] : [];
    }),
  );
  const bots = view.bots
    .map((bot) => ({
      bot,
      room: bot.canDm ? botRoom(view, user, bot.id) : undefined,
      chats: startedChats.filter(({ botId }) => botId === bot.id),
    }))
    .filter(({ bot, chats }) => bot.canDm || chats.length > 0)
    .sort((a, b) => rank(a.room?.id ?? "") - rank(b.room?.id ?? ""));
  return (
    <>
      <RevealList>
        {bots.map(({ bot, room, chats }) => {
          return (
            <div key={bot.id} data-bot-sidebar-group={bot.id}>
              <Row
                roomId={room?.id}
                label={bot.name}
                icon={
                  <BotAvatar
                    name={bot.name}
                    appearance={bot.appearance}
                    size={24}
                    className="-mx-0.5"
                  />
                }
                current={!!room && on(room.id)}
                unread={!!room && !on(room.id) && isUnread(room, seen, user)}
                disabled={!bot.canDm}
                onClick={() => {
                  if (bot.canDm) void openBot(bot.id);
                }}
              />
              <RevealList className="pl-ds-4">
                {chats.map(({ agent, source }) => (
                  <SidebarItem
                    key={resourceKey(source?.host.machineId ?? "", agent.id)}
                    type="button"
                    data-bot-started-chat-row=""
                    icon={<AgentStatusIcon agent={chatAgentStatus(agent)} />}
                    label={chatName(agent)}
                    onClick={() =>
                      source
                        ? fleet?.visit(source.host, { kind: "agent", id: agent.id })
                        : onOpenAgent?.(agent.id)
                    }
                  />
                ))}
              </RevealList>
            </div>
          );
        })}
      </RevealList>
      {error && (
        <p role="alert" className="px-ds-2 text-xs text-status-danger">
          {error}
        </p>
      )}
    </>
  );
}

interface Choice {
  label: string;
  select: () => void;
  icon: typeof Users;
}

function CreateAction({ name, choices, busy }: { name: string; choices: Choice[]; busy: boolean }) {
  const first = choices[0];
  if (!first) return null;
  const trigger = (
    <Button
      variant="ghost"
      size="icon-sm"
      disabled={busy}
      aria-label={name}
      title={name}
      onClick={choices.length === 1 ? first.select : undefined}
      className="text-fg-secondary hover:text-fg-primary"
    >
      <Plus className="size-ds-icon-xs" />
    </Button>
  );
  if (choices.length === 1) return trigger;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-max">
        {choices.map(({ label, icon: Icon, select }) => (
          <DropdownMenuItem
            key={label}
            onSelect={select}
            aria-label={label}
            className="whitespace-nowrap"
          >
            <Icon />
            {label === "Personal bot" ? "Personal" : label === "Team bot" ? "Team" : label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function TeamConversations({
  active,
  onOpenAgent,
}: {
  active: boolean;
  onOpenAgent?: (id: string) => void;
}) {
  const {
    user,
    activeTeam,
    personal,
    team,
    data,
    go,
    home,
    place,
    openSettings,
    solo,
    soloData,
    goSolo,
  } = useTeam();
  const invitations = user ? (home.data?.invitations ?? []) : [];
  const supportsPersonal = !!user && home.data?.personalSpaceId !== undefined;
  const { available, bots: localBots } = useAgentBots();
  const fleet = useFleet();
  const multiple = (fleet?.sources.length ?? 0) > 1;
  const sources: (Source | undefined)[] = fleet?.sources ?? [undefined];
  const bots = sources.flatMap((source) =>
    (source ? workspaceBots(source.agents, activeTeam?.id) : localBots).map((agent) => ({
      agent,
      source,
    })),
  );
  // Keep existing personal groups reachable on their original machines, without offering new ones.
  const groups = activeTeam
    ? []
    : sources.flatMap((source) =>
        (source?.channels ?? personal.channels).map((channel) => ({ channel, source })),
      );
  function openLocal(
    source: Source | undefined,
    section: "agent-bot" | "personal-channel",
    id: string,
  ) {
    if (source && fleet)
      return fleet.visit(source.host, { kind: "teams", then: () => go(section, id) });
    go(section, id);
  }
  const supportsBots = supportsPersonal || (available && personal.available && !team);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState("");
  async function createPersonal(kind: "bot" | "channel") {
    if (kind === "bot") return goSolo("bot");
    if (opening || !user || !home.data) return;
    setError("");
    if (!solo) {
      setOpening(true);
      try {
        const { id } = await api.ensurePersonalSpace();
        const current = home.resource.getSnapshot().data;
        if (!current) return;
        home.resource.set({ ...current, personalSpaceId: id });
      } catch (err) {
        setError(describeAuthError(err));
        return;
      } finally {
        setOpening(false);
      }
    }
    goSolo(kind);
  }
  function choices(kind: "bot" | "channel") {
    const items: Choice[] = [];
    if (kind === "bot" ? supportsBots : supportsPersonal && !activeTeam)
      items.push({
        icon: Lock,
        label: kind === "bot" ? "Personal bot" : "Channel with my bots",
        select: () => void createPersonal(kind),
      });
    if (team && (kind === "bot" || !!activeTeam || !supportsPersonal))
      items.push({
        icon: Users,
        label: kind === "bot" ? "Team bot" : "Team channel",
        select: () => go(kind),
      });
    return items;
  }
  const conversations = (kind: "bot" | "channel") => (
    <>
      {(!activeTeam || kind === "bot") && solo && (
        <PersonalSpace>
          <ConversationRows kind={kind} active={active && !!place.solo} onOpenAgent={onOpenAgent} />
        </PersonalSpace>
      )}
      {activeTeam && (
        <ConversationRows kind={kind} active={active && !place.solo} onOpenAgent={onOpenAgent} />
      )}
    </>
  );
  const views = [activeTeam ? data.data : soloData.data];
  const hasPrivate = bots.length > 0 || soloData.data?.bots.some((b) => b.canDm);
  const hint = (label: string, select: () => void) => (
    <button
      type="button"
      disabled={opening}
      onClick={select}
      className="rounded-ds-sm px-ds-2 py-ds-1 text-left text-xs text-fg-secondary outline-none hover:text-fg-primary focus-visible:ring-1 focus-visible:ring-focus"
    >
      {label}
    </button>
  );
  return (
    <>
      {invitations.length > 0 && (
        <SidebarItem
          type="button"
          onClick={openSettings}
          className="text-fg-secondary"
          icon={<Users className="size-ds-icon-sm shrink-0" />}
          // A pending invitation needs you: a small attention mark (darker on light).
          trailing={<StatusMark status="needs-you" />}
          label={
            <>
              Join {invitations[0]?.name}
              {invitations.length > 1 && " and " + (invitations.length - 1) + " more"}
            </>
          }
        />
      )}

      {error && (
        <p role="alert" className="px-ds-2 text-xs text-status-danger">
          {error}
        </p>
      )}
      {(supportsBots || team || !!bots.length) && (
        <SidebarSection
          title="Bots"
          action={<CreateAction choices={choices("bot")} name="New bot" busy={opening} />}
        >
          <div className="space-y-0.5">
            <RevealList key={activeTeam?.id ?? "personal"}>
              {bots.map(({ agent, source }) => (
                <Row
                  key={resourceKey(source?.host.machineId ?? "", agent.personalBot.id)}
                  label={agent.personalBot.name}
                  runtime={multiple ? source?.host.label : (agent.providerLabel ?? agent.provider)}
                  icon={
                    <BotAvatar
                      name={agent.personalBot.name}
                      working={agent.status === "working"}
                      size={24}
                      className="-mx-0.5"
                    />
                  }
                  current={
                    active &&
                    source?.host.machineId === fleet?.focused &&
                    place.section === "agent-bot" &&
                    place.room === agent.personalBot.id
                  }
                  unread={!!agent.attention && !agent.attention.seen}
                  needsYou={agent.attention?.kind === "needs_input"}
                  onClick={() => openLocal(source, "agent-bot", agent.personalBot.id)}
                />
              ))}
            </RevealList>
            {conversations("bot")}
            {!hasPrivate &&
              !views.some((v) => v?.bots.some((b) => b.canDm)) &&
              hint(!activeTeam && supportsBots ? "Create a personal bot" : "Make a bot", () =>
                !activeTeam && supportsBots ? void createPersonal("bot") : go("bot"),
              )}
          </div>
        </SidebarSection>
      )}
      {(supportsPersonal || team || groups.length > 0) && (
        <SidebarSection
          title="Channels"
          action={
            supportsPersonal || team ? (
              <CreateAction choices={choices("channel")} name="New channel" busy={opening} />
            ) : undefined
          }
        >
          <div className="space-y-0.5">
            <RevealList key={activeTeam?.id ?? "personal"}>
              {groups.map(({ channel, source }) => (
                <Row
                  key={resourceKey(source?.host.machineId ?? "", channel.id)}
                  runtime={multiple ? source?.host.label : undefined}
                  label={channel.name}
                  icon={<Lock aria-label="Personal" className="size-ds-icon-xs" />}
                  current={
                    active &&
                    source?.host.machineId === fleet?.focused &&
                    place.section === "personal-channel" &&
                    place.room === channel.id
                  }
                  onClick={() => openLocal(source, "personal-channel", channel.id)}
                />
              ))}
            </RevealList>
            {conversations("channel")}
            {!groups.length &&
              !views.some((v) => v?.rooms.some((r) => r.kind === "channel")) &&
              (activeTeam
                ? hint("Start a team channel", () => go("channel"))
                : supportsPersonal
                  ? hint("Channel with my bots", () => void createPersonal("channel"))
                  : hint("Start a team channel", () => go("channel")))}
          </div>
        </SidebarSection>
      )}
    </>
  );
}

/** Where Teams is, for the phone's one-line header. */
export function TeamTitle() {
  const { place, data, user, personal, soloData } = useTeam();
  const { bots } = useAgentBots();
  if (place.section === "agent-bot")
    return (
      bots.find((agent) => agent.personalBot.id === place.room)?.personalBot.name ?? "Personal bot"
    );
  if (place.section === "personal-channel")
    return personal.channels.find((c) => c.id === place.room)?.name ?? "Personal channels";
  return placeTitle(place, place.solo ? soloData.data : data.data, user);
}
