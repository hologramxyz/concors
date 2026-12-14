import { useState, useSyncExternalStore } from "react";
import { Pencil, Star, Box, Hash, Lock, Plus, SquareKanban, UserRound, Users } from "lucide-react";
import { cn } from "cn";
import { api } from "@/auth/api";
import { SidebarSection } from "@/components/sidebar-section";
import { useRunningPreviewCount } from "@/host/use-running-previews";
import { SidebarDot } from "@/workspace/sidebar-tabs";
import { BotAvatar } from "./avatars";
import { isUnread, placeTitle, useTeam, type TeamSection } from "./state";

const row =
  "flex w-full items-center gap-2 rounded-md px-2 py-2 text-ui hover:bg-sidebar-accent/70 text-left";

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
    <button
      type="button"
      aria-label={label}
      aria-current={current ? "page" : undefined}
      data-unread={unread || undefined}
      onClick={onClick}
      className={cn(
        row,
        current
          ? "bg-sidebar-accent text-sidebar-foreground hover:bg-sidebar-accent"
          : unread
            ? "font-medium text-sidebar-foreground"
            : "text-muted-foreground",
      )}
    >
      <span className="flex h-4 min-w-4 shrink-0 items-center justify-center">{icon}</span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {draft && !current && (
        <span title="Unsent draft">
          <Pencil size={12} />
        </span>
      )}
      {roomId && starred.includes(roomId) && (
        <Star className="size-3 fill-amber-400 text-amber-500" />
      )}
      {unread ? (
        <span aria-hidden="true" title="Unread" className="flex size-4 items-center justify-center">
          <SidebarDot dot="done" />
        </span>
      ) : count ? (
        <span aria-hidden="true" className="text-xs text-muted-foreground tabular-nums">
          {count}
        </span>
      ) : null}
    </button>
  );
}

/** Personal work remains available when Teams is disabled or still loading. */
export function TeamNav({ section, active }: { section: "tasks" | "artifacts"; active: boolean }) {
  const { user, team, solo, soloData, data, go, place } = useTeam();
  const previews = useRunningPreviewCount();
  const view = user && team ? data.data : undefined;
  const current =
    active && (place.section === section || (section === "tasks" && place.section === "personal"));
  if (section === "tasks")
    return (
      <Row
        label="Tasks"
        icon={<SquareKanban className="size-4" />}
        current={current}
        onClick={() => go("personal")}
      />
    );
  return (
    <Row
      label="Artifacts"
      icon={<Box className="size-4" />}
      current={current}
      count={
        previews +
        (view?.artifacts.length ?? 0) +
        (solo ? (soloData.data?.artifacts.length ?? 0) : 0)
      }
      onClick={() => go("artifacts")}
    />
  );
}

/** Keep conversations with bots available while person-to-person messaging is hidden. */
export function TeamConversations({ active }: { active: boolean }) {
  const { user, personal, team, data, go, home, place, seen, openSettings, starred } = useTeam();
  const [opening, setOpening] = useState<string | null>(null);
  const view = data.data;
  const invitations = user ? (home.data?.invitations ?? []) : [];
  const on = (room: string) => active && place.section === "room" && place.room === room;
  const add = (section: TeamSection, name: string) => (
    <button
      type="button"
      className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground"
      aria-label={name}
      onClick={() => go(section)}
    >
      <Plus className="size-3.5" />
    </button>
  );
  const hint = (text: string, section: TeamSection) => (
    <button
      type="button"
      onClick={() => go(section)}
      className="px-2 py-1 text-left text-xs text-muted-foreground hover:text-sidebar-foreground"
    >
      {text}
    </button>
  );
  // A bot's direct message is made the first time someone opens it.
  const openBot = async (bot: string) => {
    if (!user || !team || !view || opening) return;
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
  return (
    <>
      {invitations.length > 0 && (
        <button
          type="button"
          onClick={openSettings}
          className="flex w-full items-center gap-2 rounded-md border border-dashed px-2 py-2 text-left text-ui text-sidebar-foreground hover:bg-sidebar-accent/70"
        >
          <Users className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate">
            Join {invitations[0]?.name}
            {invitations.length > 1 && " and " + (invitations.length - 1) + " more"}
          </span>
        </button>
      )}
      {user && team && (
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
      {(team || personal.available) && (
        <SidebarSection
          title="Channels"
          action={
            team ? add("channel", "New channel") : add("personal-channel", "New personal channel")
          }
        >
          <div className="space-y-0.5">
            {personal.channels.map((channel) => (
              <Row
                key={channel.id}
                label={channel.name}
                icon={<UserRound aria-label="Personal" className="size-3.5" />}
                current={
                  active && place.section === "personal-channel" && place.room === channel.id
                }
                onClick={() => go("personal-channel", channel.id)}
              />
            ))}
            {team && personal.available && hint("New personal channel", "personal-channel")}
            {user &&
              team &&
              channels.map((room) => (
                <Row
                  key={room.id}
                  roomId={room.id}
                  label={room.name}
                  icon={
                    room.visibility === "private" ? (
                      <Lock className="size-3.5" />
                    ) : (
                      <Hash className="size-4" />
                    )
                  }
                  current={on(room.id)}
                  unread={!on(room.id) && isUnread(room, seen, user)}
                  onClick={() => go("room", room.id)}
                />
              ))}
            {team && !channels.length && hint("Start a team channel", "channel")}
            {!team &&
              !personal.channels.length &&
              hint("Start a personal channel", "personal-channel")}
          </div>
        </SidebarSection>
      )}
    </>
  );
}

/** Where Teams is, for the phone's one-line header. */
export function TeamTitle() {
  const { place, data, user, personal } = useTeam();
  if (place.section === "personal-channel")
    return personal.channels.find((c) => c.id === place.room)?.name ?? "Personal channels";
  return placeTitle(place, data.data, user);
}
