// Sessions of a connected Devin organization, shown beside the machine's own chats in Tasks.
// They are read-only here: Devin owns the conversation, so a row opens the session in Devin.
// Nothing about a session is guessed. The row says only what Devin reports: title, stage and age.
import { useEffect } from "react";
import type { DevinSession, TeamView } from "@concors/api-client";
import { api } from "@/auth/api";
import { useApiResource } from "@/data/api-resource";
import { useTeam } from "@/team/state";

export interface DevinTask extends DevinSession {
  owner: Pick<TeamView["bots"][number], "name" | "appearance"> | undefined;
}

/** Rows keep the order the server sends: latest activity first. A bot no longer in view keeps its sessions. */
export function devinTasks(
  sessions: readonly DevinSession[] | null | undefined,
  bots: TeamView["bots"] | undefined,
): DevinTask[] {
  return (sessions ?? []).map((session) => ({
    ...session,
    owner: bots?.find((bot) => bot.id === session.botId),
  }));
}

/** The line under a title. Only a waiting session has one; other stages already say it all. */
export const devinSummary = (task: Pick<DevinSession, "stage">) =>
  task.stage === "Needs you" ? "Waiting for you in Devin" : "";

/** Finished sessions shown before Earlier, after the chats already in view: five rows in all. */
export const DONE_IN_VIEW = 5;
export const devinDoneInView = (chats: number, sessions: number) =>
  Math.min(sessions, Math.max(0, DONE_IN_VIEW - chats));

/** What to tell the owner when Devin refuses a bot's key, so an empty list is not a mystery. */
export function devinBlockedLine(blocked: readonly string[], bots: TeamView["bots"] | undefined) {
  if (!blocked.length) return "";
  const name = blocked.length === 1 && bots?.find((bot) => bot.id === blocked[0])?.name;
  return (
    (name ? name + "’s Devin key" : "A connected Devin key") +
    " can’t list sessions. Give it the ViewOrgSessions permission in Devin."
  );
}

export function useDevinTasks(now: number) {
  const { user, solo, soloData, home, activeTeam } = useTeam();
  const space = solo?.id;
  // These are the owner's own sessions. They belong to the personal space, never a shared team's.
  const enabled = !!user && !!space && !activeTeam && !!home.data?.devinSessions;
  const { resource, data } = useApiResource(
    "devin-sessions:" + (space ?? ""),
    () => (space ? api.devinSessions(space) : Promise.resolve({ blocked: [], sessions: [] })),
    { enabled },
  );
  // The minute clock that moves the ages on also brings in new sessions.
  useEffect(() => {
    if (enabled && document.visibilityState === "visible") void resource.load(30_000);
  }, [enabled, resource, now]);
  const bots = soloData.data?.bots;
  return enabled
    ? {
        tasks: devinTasks(data?.sessions, bots),
        blocked: devinBlockedLine(data?.blocked ?? [], bots),
      }
    : { tasks: [], blocked: "" };
}
