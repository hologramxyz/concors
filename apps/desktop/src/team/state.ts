import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { api } from "@/auth/api";
import { useApiResource } from "@/data/api-resource";
import type { TeamView } from "@concors/api-client";
/** Where Teams is. Members, bots and credits are in Settings, not here. */
export type TeamSection = "tasks" | "artifacts" | "room" | "dm" | "channel" | "bot";
interface Place {
  section: TeamSection;
  room?: string;
  /** The task open beside the board, or the note open among the artifacts. */
  item?: string;
}
type Seen = Record<string, string>;
const seenKey = (user: string) => "concors:team-seen:" + user;
function readSeen(user: string | null): Seen {
  if (!user) return {};
  try {
    const value: unknown = JSON.parse(localStorage.getItem(seenKey(user)) ?? "{}");
    return value && typeof value === "object" ? (value as Seen) : {};
  } catch {
    return {};
  }
}
/**
 * A conversation is unread when its latest message is newer than when this person last had it
 * open on this device. Opening it, or a new message arriving while it is open, marks it read.
 */
export function isUnread(room: TeamView["rooms"][number], seen: Seen) {
  if (!room.lastAt) return false;
  const at = seen[room.id];
  return !at || Date.parse(room.lastAt) > Date.parse(at);
}
export function useTeamState({
  user,
  open,
  openSettings,
  allowCheckout,
}: {
  user: string | null;
  open: () => void;
  /** Settings → Team: the team, its people, bots and the person's credits. */
  openSettings: () => void;
  /** The phone app spends credits bought on desktop. */
  allowCheckout: boolean;
}) {
  const home = useApiResource("team-home", () => api.teamHome(), { enabled: !!user });
  const [selected, setSelected] = useState<string | null>(null);
  const team = home.data?.teams.find((t) => t.id === selected) ?? home.data?.teams[0];
  const id = team?.id ?? "";
  const data = useApiResource("team:" + id, () => api.teamView(id), { enabled: !!user && !!id });
  const [place, setPlace] = useState<Place>({ section: "tasks" });
  // What this person has read, kept per person; another sign-in brings its own.
  const [read, setRead] = useState(() => ({ user, seen: readSeen(user) }));
  if (read.user !== user) setRead({ user, seen: readSeen(user) });
  const seen = read.seen;
  const markSeen = useCallback(
    (room: string, at: string | null) => {
      if (!user || !at) return;
      setRead((current) => {
        const before = current.seen[room];
        if (before && Date.parse(before) >= Date.parse(at)) return current;
        const next = { ...current.seen, [room]: at };
        try {
          localStorage.setItem(seenKey(user), JSON.stringify(next));
        } catch {
          // A full or unavailable store only means the dot comes back after a reload.
        }
        return { user, seen: next };
      });
    },
    [user],
  );
  const go = (section: TeamSection, room?: string, item?: string) => {
    setPlace({ section, ...(room ? { room } : {}), ...(item ? { item } : {}) });
    open();
  };
  const switchTeam = (id: string) => {
    setSelected(id);
    setPlace({ section: "tasks" });
  };
  useEffect(() => {
    if (!user) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") {
        void home.resource.load(15000);
        if (id) void data.resource.load(4000);
      }
    }, 5000);
    return () => clearInterval(timer);
  }, [id, user, data.resource, home.resource]);
  return {
    user,
    home,
    data,
    team,
    place,
    go,
    switchTeam,
    seen,
    markSeen,
    openSettings,
    allowCheckout,
  };
}
export const TeamContext = createContext<ReturnType<typeof useTeamState> | null>(null);
export function useTeam() {
  const state = useContext(TeamContext);
  if (!state) throw new Error("Team provider unavailable");
  return state;
}
export function roomName(room: TeamView["rooms"][number], data: TeamView, user: string | null) {
  if (room.kind === "channel") return room.name;
  return (
    data.bots.find((b) => room.bots.includes(b.id))?.name ??
    data.members.find((m) => m.id !== user && room.people.includes(m.id))?.name ??
    room.name
  );
}
/** Who wrote a message or made a task: a bot by its handle, a person by name. */
export function authorOf(view: TeamView, ids: { botId: string | null; userId: string | null }) {
  const bot = ids.botId ? view.bots.find((b) => b.id === ids.botId) : undefined;
  if (bot)
    return { kind: "bot" as const, id: bot.id, name: bot.name, appearance: bot.appearance ?? null };
  const person = ids.userId ? view.members.find((m) => m.id === ids.userId) : undefined;
  if (person) return { kind: "person" as const, id: person.id, name: person.name };
  return null;
}
export const STAGES = [
  { id: "backlog", name: "Backlog" },
  { id: "todo", name: "Todo" },
  { id: "working", name: "In progress" },
  { id: "review", name: "In review" },
  { id: "done", name: "Done" },
] as const;
export function shortTime(at: string) {
  return new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}
export const TeamHeaderLeadingContext = createContext<ReactNode>(null);

export type ChannelNotif = "all" | "mentions" | "muted";
const notifKey = (roomId: string) => "concors:team-notif:" + roomId;
export function readChannelNotif(roomId: string): ChannelNotif {
  try {
    const raw = localStorage.getItem(notifKey(roomId));
    if (raw === "mentions" || raw === "muted") return raw;
    return "all";
  } catch {
    return "all";
  }
}
export function writeChannelNotif(roomId: string, pref: ChannelNotif) {
  try {
    localStorage.setItem(notifKey(roomId), pref);
  } catch {
    // Best-effort local preference.
  }
}

export function shortModelName(model: string) {
  return model.includes("/") ? model.slice(model.indexOf("/") + 1) : model;
}

/** The name of where Teams is, for a header that has room for one line. */
export function placeTitle(place: Place, view: TeamView | null | undefined, user: string | null) {
  if (place.section === "artifacts") return "Artifacts";
  if (place.section === "room" && place.room && view) {
    const room = view.rooms.find((r) => r.id === place.room);
    if (room) return (room.kind === "channel" ? "#" : "") + roomName(room, view, user);
  }
  return "Tasks";
}
