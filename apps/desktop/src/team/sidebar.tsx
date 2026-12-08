import { Box, GitPullRequest, Hash, Kanban, MessagesSquare, Plus, Users } from "lucide-react";
import { SidebarSection } from "@/components/sidebar-section";
import { useTeam, roomName, type TeamSection } from "./state";
import { cn } from "cn";
export function BotMark({ name }: { name: string }) {
  const i = Array.from(name).reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % 4;
  const paths = [
    "M3 20v-8a9 9 0 1 1 18 0v8z",
    "M7 2h10l6 10-6 10H7L1 12z",
    "M12 3c8-6 15 2 9 9 6 8-2 15-9 9-8 6-15-2-9-9-6-8 2-15 9-9z",
    "M12 1 23 12 12 23 1 12z",
  ];
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4 shrink-0">
      <path d={paths[i]} fill={["#a99ed1", "#deae74", "#91bcb0", "#85acd6"][i]} />
      <path d="M9 11v3m6-3v3" stroke="#25242a" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
export function TeamSidebar({ active }: { active: boolean }) {
  const { user, team, data, go, home, place } = useTeam();
  const view = data.data;
  if (!user || !home.data) return null;
  const item = (section: TeamSection, label: string, icon: React.ReactNode, room?: string) => {
    const on = active && place.section === section && place.room === room;
    return (
      <button
        key={room ?? section}
        type="button"
        aria-current={on ? "page" : undefined}
        onClick={() => go(section, room)}
        className={cn(
          "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-ui hover:bg-sidebar-accent",
          on ? "bg-sidebar-accent" : "text-muted-foreground",
        )}
      >
        {icon}
        <span className="truncate">{label}</span>
      </button>
    );
  };
  const add = (section: TeamSection, name: string) => (
    <button
      type="button"
      className="rounded p-1 hover:bg-sidebar-accent"
      aria-label={name}
      onClick={() => go(section)}
    >
      <Plus className="size-3.5" />
    </button>
  );
  return (
    <div className="space-y-2">
      {item("settings", team?.name ?? "Teams", <Users className="size-4" />)}
      {team && (
        <>
          <div>
            {item("tasks", "Tasks", <Kanban className="size-4" />)}
            {item("prs", "Pull requests", <GitPullRequest className="size-4" />)}
            {item("artifacts", "Artifacts", <Box className="size-4" />)}
          </div>
          {(["dm", "channel"] as const).map((kind) => (
            <SidebarSection
              key={kind}
              title={kind === "dm" ? "Direct messages" : "Channels"}
              action={add(kind, kind === "dm" ? "New direct message" : "New channel")}
            >
              {view?.rooms
                .filter((r) => r.kind === kind)
                .map((room) =>
                  item(
                    "room",
                    roomName(room, view, user),
                    room.kind === "channel" ? (
                      <Hash className="size-4" />
                    ) : room.bots.length ? (
                      <BotMark name={roomName(room, view, user)} />
                    ) : (
                      <MessagesSquare className="size-4" />
                    ),
                    room.id,
                  ),
                )}
            </SidebarSection>
          ))}
        </>
      )}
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
