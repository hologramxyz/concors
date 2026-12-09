import { useState } from "react";
import { Box, Hash, Plus, SquareKanban, Users } from "lucide-react";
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
  icon,
  current,
  count,
  unread,
  onClick,
}: {
  label: string;
  icon: React.ReactNode;
  current: boolean;
  count?: number;
  unread?: boolean;
  onClick: () => void;
}) {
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
      <span className="flex size-4 shrink-0 items-center justify-center">{icon}</span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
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
        icon={<SquareKanban className="size-4" />}
        current={current}
        count={view?.tasks.filter((t) => t.stage !== "done").length ?? 0}
        onClick={() => go("tasks")}
      />
    ) : null;
  return (
    <Row
      label="Artifacts"
      icon={<Box className="size-4" />}
      current={current}
      count={previews + (view?.artifacts.length ?? 0)}
      onClick={() => go("artifacts")}
    />
  );
}

/**
 * The team's agents, each opening a direct message with it, then channels of people and agents.
 * Something new is in bold with a dot. Someone invited to a team sees the invitation first.
 */
export function TeamConversations({ active }: { active: boolean }) {
  const { user, team, data, go, home, place, seen, openSettings } = useTeam();
  const [opening, setOpening] = useState<string | null>(null);
  const view = data.data;
  if (!user || !home.data) return null;
  const invitations = home.data.invitations;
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
  // An agent's direct message is made the first time someone opens it.
  const openAgent = async (bot: string) => {
    if (!team || !view || opening) return;
    const room = view.rooms.find(
      (r) => r.kind === "dm" && r.bots.includes(bot) && r.people.includes(user),
    );
    if (room) return go("room", room.id);
    setOpening(bot);
    try {
      const name = view.bots.find((b) => b.id === bot)?.name ?? "Agent";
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
  const agents = view?.bots.filter((b) => b.canDm) ?? [];
  const channels = view?.rooms.filter((r) => r.kind === "channel") ?? [];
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
      {team && (
        <SidebarSection title="Agents" action={add("bot", "New agent")}>
          <div className="space-y-0.5">
            {agents.map((bot) => {
              const room = view?.rooms.find(
                (r) => r.kind === "dm" && r.bots.includes(bot.id) && r.people.includes(user),
              );
              return (
                <Row
                  key={bot.id}
                  label={bot.name}
                  icon={<BotAvatar name={bot.name} size={18} />}
                  current={!!room && on(room.id)}
                  unread={!!room && !on(room.id) && isUnread(room, seen)}
                  onClick={() => void openAgent(bot.id)}
                />
              );
            })}
            {!agents.length && hint("Make an agent", "bot")}
          </div>
        </SidebarSection>
      )}
      {team && (
        <SidebarSection title="Channels" action={add("channel", "New channel")}>
          <div className="space-y-0.5">
            {channels.map((room) => (
              <Row
                key={room.id}
                label={room.name}
                icon={<Hash className="size-4" />}
                current={on(room.id)}
                unread={!on(room.id) && isUnread(room, seen)}
                onClick={() => go("room", room.id)}
              />
            ))}
            {!channels.length && hint("Start a channel", "channel")}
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
