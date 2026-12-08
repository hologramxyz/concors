import { Box, Hash, Plus, SquareKanban, Users } from "lucide-react";
import { cn } from "cn";
import { SidebarSection } from "@/components/sidebar-section";
import { SidebarDot } from "@/workspace/sidebar-tabs";
import { BotAvatar, PersonAvatar } from "./avatars";
import { isUnread, placeTitle, roomName, useTeam, type TeamSection } from "./state";

const row =
  "flex w-full items-center gap-2 rounded-md px-2 py-2 text-ui hover:bg-sidebar-accent/70 text-left";

function useRow(active: boolean) {
  const { go, place } = useTeam();
  const on = (section: TeamSection, room?: string) =>
    active && place.section === section && place.room === room;
  return (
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
}

/** The team's board or its artifacts, as a row among the app's own pages. */
export function TeamNav({ section, active }: { section: "tasks" | "artifacts"; active: boolean }) {
  const { user, team, data } = useTeam();
  const item = useRow(active);
  if (!user || !team) return null;
  const view = data.data;
  return section === "tasks"
    ? item("tasks", "Tasks", <SquareKanban className="size-4" />, {
        count: view?.tasks.filter((t) => t.stage !== "done").length ?? 0,
      })
    : item("artifacts", "Artifacts", <Box className="size-4" />, {
        count: view?.artifacts.length ?? 0,
      });
}

/**
 * Direct messages with people and bots, then channels. A conversation with something new is in
 * bold with a dot. Someone invited to a team sees the invitation here until they answer it.
 */
export function TeamConversations({ active }: { active: boolean }) {
  const { user, team, data, go, home, place, seen, openSettings } = useTeam();
  const item = useRow(active);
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
                    { room: room.id, unread: !on(room.id) && isUnread(room, seen) },
                  );
                })}
              {!view?.rooms.some((r) => r.kind === kind) && (
                <button
                  type="button"
                  onClick={() => go(kind)}
                  className="px-2 py-1 text-left text-xs text-muted-foreground hover:text-sidebar-foreground"
                >
                  {kind === "dm" ? "Message a teammate or a bot" : "Start a channel"}
                </button>
              )}
            </div>
          </SidebarSection>
        ))}
    </>
  );
}

/** Where Teams is, for the phone's one-line header. */
export function TeamTitle() {
  const { place, data, user } = useTeam();
  return placeTitle(place, data.data, user);
}
