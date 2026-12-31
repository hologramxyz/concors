import { usePersonalChannels } from "@/personal/channels";
import {
  createContext,
  useMemo,
  useSyncExternalStore,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import { api } from "@/auth/api";
import { useApiResource } from "@/data/api-resource";
import type { TeamBinding, TeamView } from "@concors/api-client";
import type { BotWindows } from "./bot-windows";

/** Keep stored Kanban work intact while Tasks is exclusively a view of coding sessions.
 * This applies to every account, including team owners and people with personal bot tasks. */
export const manualBoardsEnabled = false;

/** Where Teams is. Members, bots and credits are in Settings, not here. */
export type TeamSection =
  "personal" | "agent-bot" | "personal-channel" | "tasks" | "artifacts" | "room" | "channel";
interface Place {
  solo?: boolean;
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
export function isUnread(room: TeamView["rooms"][number], seen: Seen, user: string) {
  const preference = readChannelNotif(room.id, user);
  const latest = preference === "mentions" ? room.lastMentionAt : room.lastAt;
  if (!latest || preference === "muted") return false;
  const at = seen[room.id];
  return !at || Date.parse(latest) > Date.parse(at);
}
function readStars(user: string | null): string[] {
  if (!user) return [];
  try {
    const ids: unknown = JSON.parse(localStorage.getItem("concors:starred:" + user) ?? "[]");
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}
/** What a reply was started under: the bot task above it, and the question that task was asking. */
export interface DraftUnder {
  task: string;
  question?: string | undefined;
}
export function draftStore(owner: string | null) {
  const entries = new Map<string, { text: string; under?: DraftUnder | undefined }>();
  const listeners = new Set<() => void>();
  return {
    owner,
    read: (key: string) => entries.get(key),
    hasDraft(team: string, room: string) {
      const prefix = JSON.stringify([team, room]).slice(0, -1) + ",";
      return Array.from(entries.keys()).some((key) => key.startsWith(prefix));
    },
    subscribe: (notify: () => void) => {
      listeners.add(notify);
      return () => {
        listeners.delete(notify);
      };
    },
    /** `under` is what shows now. A draft keeps what it was started under. */
    write(key: string, text: string, under?: DraftUnder) {
      const started = entries.get(key);
      if (text) entries.set(key, { text, under: started?.text.trim() ? started.under : under });
      else entries.delete(key);
      for (const listener of listeners) listener();
    },
  };
}
/**
 * The floating bot chats of each page, by page: a chat opened over Tasks is there when the person is
 * back on Tasks, and on no other page. For the session only, as drafts are; another sign-in starts
 * without them. The dock reads its page's as it mounts and writes them as they change.
 */
function floatStore(owner: string | null) {
  return { owner, pages: new Map<string, { windows: BotWindows; scroll: number }>() };
}
export function useTeamDraft(team: string, room: string, parent: string | null) {
  const { drafts } = useTeam();
  const key = JSON.stringify([team, room, parent]);
  const entry = useSyncExternalStore(drafts.subscribe, () => drafts.read(key));
  return [
    entry,
    (text: string, under?: DraftUnder) => drafts.write(key, text, under),
    (sent: { text: string }) => {
      if (drafts.read(key) === sent) drafts.write(key, "");
    },
    () => drafts.read(key),
  ] as const;
}
function savedWorkspace(user: string | null) {
  try {
    return user ? localStorage.getItem("concors:workspace:" + user) : null;
  } catch {
    return null;
  }
}

export function useTeamState({
  user,
  personalKey,
  open,
  openSettings,
}: {
  user: string | null;
  personalKey: string | null;
  open: () => void;
  /** Settings → Team: the team, its people and bots. */
  openSettings: (page: "team" | "usage" | "machines") => void;
}) {
  const personal = usePersonalChannels(personalKey);
  const drafts = useMemo(() => draftStore(user), [user]);
  const floats = useMemo(() => floatStore(user), [user]);
  const home = useApiResource("team-home:" + user, () => api.teamHome(), { enabled: !!user });
  const [choice, setChoice] = useState(() => ({ user, id: savedWorkspace(user) }));
  if (choice.user !== user) setChoice({ user, id: savedWorkspace(user) });
  const selected = user && choice.user === user ? choice.id : null;
  const activeTeam = home.data?.teams.find((t) => t.id === selected);
  function choose(next: string | null) {
    setChoice({ user, id: next });
    if (!user) return;
    try {
      const key = "concors:workspace:" + user;
      if (next) localStorage.setItem(key, next);
      else localStorage.removeItem(key);
    } catch {
      /* The selection still works in memory. */
    }
  }
  // In Personal this is the account's first team, for what reaches a team from there.
  const team = user ? (activeTeam ?? home.data?.teams[0]) : undefined;
  const id = team?.id ?? "";
  const data = useApiResource("team:" + id, () => api.teamView(id), { enabled: !!user && !!id });
  // Keep the private conversation cache separate even while a team is selected.
  const personalId = user ? (home.data?.personalSpaceId ?? "") : "";
  const solo = personalId && user ? { id: personalId, name: "Personal", owner: user } : undefined;
  const personalResource = useApiResource(
    "personal-space:" + personalId,
    () => api.teamView(personalId),
    {
      enabled: !!personalId,
    },
  );
  // All private DMs use the owner's store. Filter before exposing them to navigation, search and chat.
  const soloData = useMemo(() => {
    const view = personalResource.data;
    if (!view) return personalResource;
    const bots = view.bots.filter((b) => b.workspaceId === activeTeam?.id);
    const ids = new Set(bots.map((b) => b.id));
    const rooms = view.rooms.filter((r) =>
      r.kind === "channel" ? !activeTeam : r.bots.every((id) => ids.has(id)),
    );
    return { ...personalResource, data: { ...view, bots, rooms } };
  }, [personalResource, activeTeam]);
  const [settingsTarget, setSettingsTarget] = useState<{
    id: string;
    section: "members" | "invite";
  } | null>(null);
  const [place, setPlace] = useState<Place>({ section: "personal" });
  if (choice.user !== user || (selected && home.data && !activeTeam)) {
    if (choice.user === user) setChoice({ user, id: null });
    setPlace({ section: "personal" });
  }
  // What this person has read, kept per person; another sign-in brings its own.
  const [read, setRead] = useState(() => ({ user, seen: readSeen(user) }));
  if (read.user !== user) setRead({ user, seen: readSeen(user) });
  const seen = read.seen;
  const [stars, setStars] = useState(() => ({ user, ids: readStars(user) }));
  if (stars.user !== user) setStars({ user, ids: readStars(user) });
  function toggleStar(room: string) {
    if (!user) return;
    const ids = stars.ids.includes(room)
      ? stars.ids.filter((id) => id !== room)
      : [room, ...stars.ids];
    setStars({ user, ids });
    try {
      localStorage.setItem("concors:starred:" + user, JSON.stringify(ids));
    } catch {
      /* Keep stars for this session if storage is unavailable. */
    }
  }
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
    if (team && !["personal", "agent-bot", "personal-channel"].includes(section)) choose(team.id);
    setPlace({ section, ...(room ? { room } : {}), ...(item ? { item } : {}) });
    open();
  };
  const goSolo = (section: TeamSection, room?: string, item?: string) => {
    if (section === "personal" || section === "agent-bot" || section === "personal-channel")
      return go(section, room, item);
    setPlace({ section, solo: true, ...(room ? { room } : {}), ...(item ? { item } : {}) });
    open();
  };
  const switchTeam = (id: string) => {
    choose(id);
    setPlace({ section: "personal" });
  };
  useEffect(() => {
    if (!user) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") {
        void home.resource.load(15000);
        if (id) void data.resource.load(4000);
        if (personalId) void soloData.resource.load(4000);
      }
    }, 5000);
    return () => clearInterval(timer);
  }, [id, user, personalId, data.resource, home.resource, soloData.resource]);
  return {
    user,
    personal,
    solo,
    soloData,
    goSolo,
    home,
    data,
    team,
    place,
    go,
    activeTeam,
    switchWorkspace: (next: string | null) => {
      const artifacts = place.section === "artifacts";
      choose(next);
      setPlace(artifacts ? { section: "artifacts", solo: !next } : { section: "personal" });
      open();
    },
    switchTeam,
    seen,
    starred: stars.ids,
    toggleStar,
    markSeen,
    drafts,
    floats,
    settingsTarget: settingsTarget?.id === activeTeam?.id ? settingsTarget?.section : undefined,
    clearSettingsTarget: useCallback(() => setSettingsTarget(null), []),
    openTeamSection: (section: "members" | "invite") => {
      if (!activeTeam) return;
      setSettingsTarget({ id: activeTeam.id, section });
      openSettings("team");
    },
    openSettings: () => {
      setSettingsTarget(null);
      openSettings("team");
    },
    openUsage: () => openSettings("usage"),
    openMachines: () => openSettings("machines"),
  };
}
/** Both conversations and task requests target the machine selected on this page. */
export const TeamBindingContext = createContext<TeamBinding | null>(null);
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
  if (person) return { kind: "person" as const, ...person };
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
  return new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

export type ChannelNotif = "all" | "mentions" | "muted";
const notifKey = (roomId: string, user: string | null) =>
  "concors:team-notif:" + user + ":" + roomId;
const localPrefs = new Map<string, ChannelNotif>();
export function readChannelNotif(roomId: string, user: string | null): ChannelNotif {
  const key = notifKey(roomId, user);
  try {
    const raw = localStorage.getItem(key);
    if (raw === "mentions" || raw === "muted") return raw;
    return "all";
  } catch {
    return localPrefs.get(key) ?? "all";
  }
}
export function writeChannelNotif(roomId: string, pref: ChannelNotif, user: string | null) {
  const key = notifKey(roomId, user);
  localPrefs.set(key, pref);
  try {
    localStorage.setItem(key, pref);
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
  if (manualBoardsEnabled && place.section === "tasks")
    return place.solo ? "Bot tasks" : "Team board";
  if (place.section === "room" && place.room && view) {
    const room = view.rooms.find((r) => r.id === place.room);
    if (room) return (room.kind === "channel" ? "#" : "") + roomName(room, view, user);
  }
  return "Tasks";
}
