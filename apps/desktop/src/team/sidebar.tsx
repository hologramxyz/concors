import { useState, useSyncExternalStore } from "react";
import { Pencil, Star, Box, Hash, Lock, Plus, SquareKanban, Users } from "lucide-react";
import { cn } from "cn";
import { api } from "@/auth/api";
import { SidebarSection } from "@/components/sidebar-section";
import { Button } from "@/components/ui/button";
import { SidebarItem } from "@/components/ui/sidebar-item";
import { StatusMark } from "@/components/ui/status-mark";
import { useRunningPreviewCount } from "@/host/use-running-previews";
import { SidebarDot } from "@/workspace/sidebar-tabs";
import { BotAvatar, PersonAvatar } from "./avatars";
import { isUnread, placeTitle, roomName, useTeam, type TeamSection } from "./state";

function Row({
  label,
  roomId,
  icon,
  current,
  count,
  unread,
  onClick,
}: {
  label: string;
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
      selected={current}
      data-unread={unread || undefined}
      onClick={onClick}
      className={cn(!current && (unread ? "font-medium text-fg-primary" : "text-fg-secondary"))}
      icon={<span className="flex size-4 shrink-0 items-center justify-center">{icon}</span>}
      label={label}
      trailing={
        <>
          {draft && !current && (
            <span title="Unsent draft">
              <Pencil size={12} />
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

/**
 * Tasks or Artifacts, at the top of the sidebar beside Pull requests. Tasks needs an account;
 * Artifacts also lists what this machine is serving, so it is there without one.
 */
export function TeamNav({ section, active }: { section: "tasks" | "artifacts"; active: boolean }) {
  const { user, data, go, place } = useTeam();
  const previews = useRunningPreviewCount();
  const view = user ? data.data : undefined;
  const current = active && place.section === section;
  if (section === "tasks")
    return user ? (
      <Row
        label="Tasks"
        icon={<SquareKanban className="size-ds-icon-sm" />}
        current={current}
        count={view?.tasks.filter((t) => !t.archivedAt && t.stage !== "done").length ?? 0}
        onClick={() => go("tasks")}
      />
    ) : null;
  return (
    <Row
      label="Artifacts"
      icon={<Box className="size-ds-icon-sm" />}
      current={current}
      count={previews + (view?.artifacts.length ?? 0)}
      onClick={() => go("artifacts")}
    />
  );
}

/**
 * The team's bots (each opening a direct message with it), channels, and direct messages with
 * teammates. Something new is in bold with a dot. Someone invited to a team sees the invitation first.
 */
export function TeamConversations({ active }: { active: boolean }) {
  const { user, team, data, go, home, place, seen, openSettings, starred } = useTeam();
  const [opening, setOpening] = useState<string | null>(null);
  const view = data.data;
  if (!user || !home.data) return null;
  const invitations = home.data.invitations;
  const on = (room: string) => active && place.section === "room" && place.room === room;
  const add = (section: TeamSection, name: string) => (
    <Button
      variant="ghost"
      size="icon-sm"
      className="text-fg-secondary hover:text-fg-primary"
      aria-label={name}
      onClick={() => go(section)}
    >
      <Plus className="size-ds-icon-xs" />
    </Button>
  );
  const hint = (text: string, section: TeamSection) => (
    <button
      type="button"
      onClick={() => go(section)}
      className="rounded-ds-pill px-ds-2 py-ds-1 text-left text-xs text-fg-secondary outline-none hover:text-fg-primary focus-visible:ring-1 focus-visible:ring-focus"
    >
      {text}
    </button>
  );
  // A bot's direct message is made the first time someone opens it.
  const openBot = async (bot: string) => {
    if (!team || !view || opening) return;
    const room = view.rooms.find(
      (r) => r.kind === "dm" && r.bots.includes(bot) && r.people.includes(user),
    );
    if (room) return go("room", room.id);
    setOpening(bot);
    try {
      const name = view.bots.find((b) => b.id === bot)?.name ?? "Bot";
      const created = await api.teamCommand(team.id, {
        kind: "room",
        type: "dm",
        name,
        people: [],
        bots: [bot],
      });
      await data.refresh();
      go("room", created.id);
    } finally {
      setOpening(null);
    }
  };
  const rank = (id: string) => (starred.includes(id) ? starred.indexOf(id) : Infinity);
  const bots =
    view?.bots
      .filter((b) => b.canDm)
      .sort((a, b) => {
        const dm = (id: string) =>
          view.rooms.find((r) => r.kind === "dm" && r.bots.includes(id))?.id ?? "";
        return rank(dm(a.id)) - rank(dm(b.id));
      }) ?? [];
  const channels =
    view?.rooms
      .filter((r) => r.kind === "channel")
      .sort((a, b) => rank(a.id) - rank(b.id) || a.name.localeCompare(b.name)) ?? [];
  const directMessages =
    view?.rooms
      .filter((r) => r.kind === "dm" && r.bots.length === 0)
      .sort((a, b) => rank(a.id) - rank(b.id) || (b.lastAt ?? "").localeCompare(a.lastAt ?? "")) ??
    [];
  return (
    <>
      {invitations.length > 0 && (
        <SidebarItem
          type="button"
          onClick={openSettings}
          className="text-fg-secondary"
          icon={<Users className="size-ds-icon-sm shrink-0" />}
          // A pending invitation needs you: a small attention mark (the yellow, amber on light).
          trailing={<StatusMark status="needs-you" />}
          label={
            <>
              Join {invitations[0]?.name}
              {invitations.length > 1 && " and " + (invitations.length - 1) + " more"}
            </>
          }
        />
      )}
      {team && (
        <SidebarSection title="Bots" action={add("bot", "New bot")}>
          <div className="space-y-0.5">
            {bots.map((bot) => {
              const room = view?.rooms.find(
                (r) => r.kind === "dm" && r.bots.includes(bot.id) && r.people.includes(user),
              );
              return (
                <Row
                  key={bot.id}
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
                  onClick={() => void openBot(bot.id)}
                />
              );
            })}
            {!bots.length && hint("Make a bot", "bot")}
          </div>
        </SidebarSection>
      )}
      {team && (
        <SidebarSection title="Channels" action={add("channel", "New channel")}>
          <div className="space-y-0.5">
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
            {!channels.length && hint("Start a channel", "channel")}
          </div>
        </SidebarSection>
      )}
      {team && view && (
        <SidebarSection title="Direct messages" action={add("dm", "New direct message")}>
          <div className="space-y-0.5">
            {directMessages.map((room) => {
              const peer = view.members.find((p) => p.id !== user && room.people.includes(p.id));
              const label = roomName(room, view, user);
              return (
                <Row
                  key={room.id}
                  roomId={room.id}
                  label={label}
                  icon={
                    <PersonAvatar
                      id={peer?.id ?? room.id}
                      name={label}
                      image={peer?.image}
                      size={20}
                    />
                  }
                  current={on(room.id)}
                  unread={!on(room.id) && isUnread(room, seen, user)}
                  onClick={() => go("room", room.id)}
                />
              );
            })}
            {!directMessages.length && hint("Message a teammate", "dm")}
          </div>
        </SidebarSection>
      )}
    </>
  );
}

/** Where Teams is, for the phone's one-line header. */
export function TeamTitle() {
  const { place, data, user } = useTeam();
  return placeTitle(place, data.data, user);
}
