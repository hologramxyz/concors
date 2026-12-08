import { Box, GitPullRequest, Hash, Plus, SquareKanban, Users } from "lucide-react";
import { cn } from "cn";
import { SidebarSection } from "@/components/sidebar-section";
import { SidebarDot } from "@/workspace/sidebar-tabs";
import { BotAvatar, PersonAvatar } from "./avatars";
import { isUnread, roomName, useTeam, type TeamSection } from "./state";

/** Kept for callers that draw a bot's face inline. */
export function BotMark({ name }: { name: string }) {
  return <BotAvatar name={name} size={16} />;
}

const row =
  "flex w-full items-center gap-2 rounded-md px-2 py-2 text-ui hover:bg-sidebar-accent/70 text-left";

/**
 * The team's part of the sidebar: its board, pull requests and artifacts, then direct messages
 * with people and bots, then channels. A conversation with something new is in bold with a dot.
 */
export function TeamSidebar({ active }: { active: boolean }) {
  const { user, team, data, go, home, place, seen } = useTeam();
  const view = data.data;
  if (!user || !home.data) return null;
  const on = (section: TeamSection, room?: string) =>
    active && place.section === section && place.room === room;
  const item = (
    section: TeamSection,
    label: string,
    icon: React.ReactNode,
    extra?: { room?: string; count?: number; unread?: boolean },
  ) => (
    <button
      key={extra?.room ?? section}
      type="button"
      aria-label={label}
      aria-current={on(section, extra?.room) ? "page" : undefined}
      data-unread={extra?.unread || undefined}
      onClick={() => go(section, extra?.room)}
      className={cn(
        row,
        on(section, extra?.room)
          ? "bg-sidebar-accent text-sidebar-foreground hover:bg-sidebar-accent"
          : extra?.unread
            ? "font-medium text-sidebar-foreground"
            : "text-muted-foreground",
      )}
    >
      <span className="flex size-4 shrink-0 items-center justify-center">{icon}</span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {extra?.unread ? (
        <span aria-hidden="true" title="Unread" className="flex size-4 items-center justify-center">
          <SidebarDot dot="done" />
        </span>
      ) : extra?.count ? (
        <span aria-hidden="true" className="text-xs text-muted-foreground tabular-nums">
          {extra.count}
        </span>
      ) : null}
    </button>
  );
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
  const open = view?.tasks.filter((t) => t.stage !== "done").length ?? 0;
  const pulls = view?.pulls.filter((p) => !p.mergedAt).length ?? 0;
  return (
    <div className="space-y-4">
      <div className="space-y-0.5">
        {item("settings", team?.name ?? "Teams", <Users className="size-4" />)}
        {team && (
          <>
            {item("tasks", "Tasks", <SquareKanban className="size-4" />, { count: open })}
            {item("prs", "Pull requests", <GitPullRequest className="size-4" />, { count: pulls })}
            {item("artifacts", "Artifacts", <Box className="size-4" />, {
              count: view?.artifacts.length ?? 0,
            })}
          </>
        )}
      </div>
      {team &&
        (["dm", "channel"] as const).map((kind) => (
          <SidebarSection
            key={kind}
            title={kind === "dm" ? "Direct messages" : "Channels"}
            action={add(kind, kind === "dm" ? "New direct message" : "New channel")}
          >
            <div className="space-y-0.5">
              {view?.rooms
                .filter((r) => r.kind === kind)
                .map((room) => {
                  const name = roomName(room, view, user);
                  const bot = view.bots.find((b) => room.bots.includes(b.id));
                  const person = view.members.find(
                    (m) => m.id !== user && room.people.includes(m.id),
                  );
                  return item(
                    "room",
                    name,
                    room.kind === "channel" ? (
                      <Hash className="size-4" />
                    ) : bot ? (
                      <BotAvatar name={bot.name} size={18} />
                    ) : (
                      <PersonAvatar id={person?.id ?? room.id} name={name} size={18} />
                    ),
                    { room: room.id, unread: !on("room", room.id) && isUnread(room, seen) },
                  );
                })}
              {!view?.rooms.some((r) => r.kind === kind) && (
                <button
                  type="button"
                  onClick={() => go(kind === "dm" ? "dm" : "channel")}
                  className="px-2 py-1 text-left text-xs text-muted-foreground hover:text-sidebar-foreground"
                >
                  {kind === "dm" ? "Message a teammate or a bot" : "Start a channel"}
                </button>
              )}
            </div>
          </SidebarSection>
        ))}
    </div>
  );
}

export function MachineTools({ children }: { children: React.ReactNode }) {
  const { team } = useTeam();
  return team ? (
    <SidebarSection title="Machine tools" defaultExpanded={false}>
      {children}
    </SidebarSection>
  ) : (
    children
  );
}
