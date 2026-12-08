import { createContext, useContext, useEffect, useState } from "react";
import { api } from "@/auth/api";
import { useApiResource } from "@/data/api-resource";
import type { TeamView } from "@concors/api-client";
export type TeamSection =
  "settings" | "tasks" | "prs" | "artifacts" | "room" | "dm" | "channel" | "bot";
interface Place {
  section: TeamSection;
  room?: string;
}
export function useTeamState(user: string | null, open: () => void) {
  const home = useApiResource("team-home", () => api.teamHome(), { enabled: !!user });
  const [selected, setSelected] = useState<string | null>(null);
  const team = home.data?.teams.find((t) => t.id === selected) ?? home.data?.teams[0];
  const id = team?.id ?? "";
  const data = useApiResource("team:" + id, () => api.teamView(id), { enabled: !!user && !!id });
  const [place, setPlace] = useState<Place>({ section: "tasks" });
  const go = (section: TeamSection, room?: string) => {
    setPlace(room ? { section, room } : { section });
    open();
  };
  const switchTeam = (id: string) => {
    setSelected(id);
    go("tasks");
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
  return { user, home, data, team, place, go, switchTeam };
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
