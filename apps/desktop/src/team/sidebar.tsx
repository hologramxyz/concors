import { useFleet, resourceKey, type Source } from "@/machines/fleet-context";
import type { AgentInfo } from "@concors/protocol";
import { useState, useSyncExternalStore } from "react";
import {
  Eye,
  Bookmark,
  Pencil,
  Star,
  Box,
  Hash,
  Lock,
  Plus,
  SquareKanban,
  Users,
} from "lucide-react";
import { cn } from "cn";
import { api } from "@/auth/api";
import { describeAuthError } from "@/auth/auth-state";
import { useAgentBots } from "./agent-bots";
import { PersonalSpace } from "./provider";
import { SidebarSection } from "@/components/sidebar-section";
import { Button } from "@/components/ui/button";
import { SidebarItem } from "@/components/ui/sidebar-item";
import { StatusMark } from "@/components/ui/status-mark";
import { useRunningPreviews } from "@/host/use-running-previews";
import { SidebarDot } from "@/workspace/sidebar-tabs";
import { BotStartedChatOwner } from "./bot-started-chat";
import { isUnread, placeTitle, useTeam } from "./state";
import { RevealList } from "@/components/ui/reveal";
import { useAgents } from "@/agents/context";
import { AgentStatusIcon } from "@/agents/activity";
import { chatAgentStatus, chatDot } from "@/agents/agent-status";
import { chatName } from "@/agents/chat-actions";
import { useSharing } from "./sharing";
import { isLive } from "./share-choices";
import { botStartFor } from "./bot-start";

function Row({
  label,
  runtime,
  roomId,
  icon,
  current,
  count,
  unread,
  onClick,
}: {
  label: string;
  runtime?: string | undefined;
  roomId?: string | undefined;
  icon: React.ReactNode;
  current: boolean;
  count?: number;
  unread?: boolean;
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
              <SidebarDot dot="done" />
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

// Reviewed work stays in its project and on the original message. Keep shortcuts for
// live work, unread results and pins. A bot can run in many channels and private DMs.
function channelShortcut(agent: AgentInfo) {
  return (
    agent.pinned ||
    agent.status === "starting" ||
    agent.status === "working" ||
    agent.backgroundAgents ||
    agent.queue?.length ||
    chatDot(agent)
  );
}

function ChannelRows({
  active,
  onOpenAgent,
}: {
  active: boolean;
  onOpenAgent?: ((id: string) => void) | undefined;
}) {
  const { user, team, data, go, place, seen, starred } = useTeam();
  const fleet = useFleet();
  const agents = useAgents();
  const view = data.data;
  const sharing = useSharing();
  if (!user || !team || !view) return null;
  const on = (room: string) => active && place.section === "room" && place.room === room;
  const rank = (id: string) => (starred.includes(id) ? starred.indexOf(id) : Infinity);
  const channels = view.rooms
    .filter((r) => r.kind === "channel")
    .sort((a, b) => rank(a.id) - rank(b.id) || a.name.localeCompare(b.name));
  const started = new Map<string, { agent: AgentInfo; source: Source | undefined }[]>();
  for (const source of fleet?.sources ?? (onOpenAgent ? [undefined] : [])) {
    for (const agent of source?.agents ?? agents) {
      const roomId = botStartFor(agent, user, team.id)?.roomId;
      if (!roomId || !channelShortcut(agent)) continue;
      const chats = started.get(roomId) ?? [];
      chats.push({ agent, source });
      started.set(roomId, chats);
    }
  }
  return (
    <RevealList key={resourceKey(team.id, user)}>
      {channels.map((room) => (
        <div key={room.id} data-channel-sidebar-group={room.id}>
          <Row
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
          {sharing?.discovery &&
            sharing.teamId === team.id &&
            sharing.user === user &&
            sharing.shares
              .filter(
                (s) =>
                  s.roomId === room.id &&
                  !s.revoked &&
                  s.hostId !== user &&
                  (s.saved || isLive(s.status)),
              )
              .map((s) => (
                <div key={s.id} className="pl-ds-4">
                  <SidebarItem
                    type="button"
                    data-channel-chat=""
                    selected={on(room.id) && sharing.selectedId === s.id}
                    icon={
                      s.saved ? (
                        <Bookmark className="size-ds-icon-sm" />
                      ) : (
                        <Eye className="size-ds-icon-sm" />
                      )
                    }
                    label={s.title}
                    onClick={() => sharing.select(s.id)}
                  />
                </div>
              ))}
          <RevealList className="pl-ds-4">
            {(started.get(room.id) ?? []).map(({ agent, source }) => (
              <SidebarItem
                key={resourceKey(source?.host.machineId ?? "", agent.id)}
                type="button"
                data-bot-started-chat-row=""
                icon={<AgentStatusIcon agent={chatAgentStatus(agent)} />}
                label={chatName(agent)}
                trailing={<BotStartedChatOwner agent={agent} />}
                onClick={() =>
                  source
                    ? fleet?.visit(source.host, { kind: "agent", id: agent.id })
                    : onOpenAgent?.(agent.id)
                }
              />
            ))}
          </RevealList>
        </div>
      ))}
    </RevealList>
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
  const fleet = useFleet();
  const multiple = (fleet?.sources.length ?? 0) > 1;
  const sources: (Source | undefined)[] = fleet?.sources ?? [undefined];
  // Keep existing personal groups reachable on their original machines, without offering new ones.
  const groups = activeTeam
    ? []
    : sources.flatMap((source) =>
        (source?.channels ?? personal.channels).map((channel) => ({ channel, source })),
      );
  function openLocal(source: Source | undefined, id: string) {
    const open = () => go("personal-channel", id);
    if (source && fleet) return fleet.visit(source.host, { kind: "teams", then: open });
    open();
  }
  const personalChannel = !activeTeam && supportsPersonal;
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState("");
  async function createChannel() {
    if (!personalChannel) return go("channel");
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
    goSolo("channel");
  }
  const view = activeTeam ? data.data : soloData.data;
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
      {(supportsPersonal || team || groups.length > 0) && (
        <SidebarSection
          title="Channels"
          action={
            supportsPersonal || team ? (
              <Button
                variant="ghost"
                size="icon-sm"
                disabled={opening}
                aria-label="New channel"
                title="New channel"
                onClick={() => void createChannel()}
                className="text-fg-secondary hover:text-fg-primary"
              >
                <Plus className="size-ds-icon-xs" />
              </Button>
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
                  onClick={() => openLocal(source, channel.id)}
                />
              ))}
            </RevealList>
            {!activeTeam && solo && (
              <PersonalSpace>
                <ChannelRows active={active && !!place.solo} onOpenAgent={onOpenAgent} />
              </PersonalSpace>
            )}
            {activeTeam && <ChannelRows active={active && !place.solo} onOpenAgent={onOpenAgent} />}
            {!groups.length && !view?.rooms.some((r) => r.kind === "channel") && (
              <button
                type="button"
                disabled={opening}
                onClick={() => void createChannel()}
                className="rounded-ds-sm px-ds-2 py-ds-1 text-left text-xs text-fg-secondary outline-none hover:text-fg-primary focus-visible:ring-1 focus-visible:ring-focus"
              >
                {personalChannel ? "Channel with my bots" : "Start a team channel"}
              </button>
            )}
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
