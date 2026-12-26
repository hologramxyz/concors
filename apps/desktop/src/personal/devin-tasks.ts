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

export function useDevinTasks(now: number) {
  const { user, solo, soloData, home } = useTeam();
  const space = solo?.id;
  const enabled = !!user && !!space && !!home.data?.devinSessions;
  const { resource, data } = useApiResource(
    "devin-sessions:" + (space ?? ""),
    () => (space ? api.devinSessions(space) : Promise.resolve([])),
    { enabled },
  );
  // The minute clock that moves the ages on also brings in new sessions.
  useEffect(() => {
    if (enabled && document.visibilityState === "visible") void resource.load(30_000);
  }, [enabled, resource, now]);
  return enabled ? devinTasks(data, soloData.data?.bots) : [];
}
