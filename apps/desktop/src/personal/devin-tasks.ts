// Work of the person's connected bots, shown beside the machine's own chats in Tasks: sessions of
// a connected Devin organization, and what was asked of a connected Grok Bot.
// They are read-only here. Devin owns its conversation, so a row opens the session in Devin. Grok
// answers in its Concors chat, so a row opens that chat.
// A Devin connected by its own prompt has no key to list sessions with, so its work is known the
// way Grok's is: the message sent, which opens its chat.
// Nothing is guessed. A Devin row says only what Devin reports: title, stage and age. Grok reports
// no progress, so its row is the message sent, in progress until the reply arrives.
import { useEffect } from "react";
import type { BotTask, DevinSession, GrokTask, TeamView } from "@concors/api-client";
import { api } from "@/auth/api";
import { useApiResource } from "@/data/api-resource";
import { useTeam } from "@/team/state";

export interface DevinTask extends Omit<DevinSession, "url"> {
  /** The connected service, as the Agent filter and groups name it. */
  agent: "Devin" | "Grok Bot";
  /** Where a Devin session opens, outside Concors. */
  url?: string;
  /** The Concors chat a task without a session opens. */
  roomId?: string;
  owner: Pick<TeamView["bots"][number], "name" | "appearance"> | undefined;
}

/** Rows keep the order the server sends: latest activity first. A bot no longer in view keeps its sessions. */
export function devinTasks(
  sessions: readonly DevinSession[] | null | undefined,
  bots: TeamView["bots"] | undefined,
): DevinTask[] {
  return (sessions ?? []).map((session) => ({
    ...session,
    agent: "Devin",
    owner: bots?.find((bot) => bot.id === session.botId),
  }));
}

/** A request without the bots' mentions it opens with. The row already names the bot, and on a
 *  narrow row the names would push what was asked out of view. Only a bot's name is dropped, so
 *  "@acme/ui fails to build" keeps its package, and a message that is only mentions stays. */
export function withoutMentions(title: string, names: readonly string[]) {
  const known = new Set(names.map((name) => "@" + name.toLowerCase()));
  const words = title.split(/(\s+)/);
  let at = 0;
  while (at < words.length && known.has((words[at] ?? "").toLowerCase())) at += 2;
  return words.slice(at).join("").trim() || title.trim();
}

export function grokTasks(
  tasks: readonly (GrokTask & Partial<Pick<BotTask, "provider">>)[] | null | undefined,
  bots: TeamView["bots"] | undefined,
): DevinTask[] {
  const names = (bots ?? []).map((bot) => bot.name);
  return (tasks ?? []).map((task) => ({
    ...task,
    title: withoutMentions(task.title, names),
    agent: task.provider === "devin" ? "Devin" : "Grok Bot",
    owner: bots?.find((bot) => bot.id === task.botId),
  }));
}

/** Both services' rows as one list, latest activity first. */
export const connectedTasks = (devin: DevinTask[], grok: DevinTask[]) =>
  grok.length ? [...devin, ...grok].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) : devin;

/** The line under a title. Only a waiting session has one; other stages already say it all. */
export const devinSummary = (task: Pick<DevinTask, "stage">) =>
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
  // Older servers list Grok's tasks only, and the oldest none.
  const every = !!home.data?.botTasks;
  const grokEnabled = !!user && !!space && !activeTeam && (every || !!home.data?.grokTasks);
  const grok = useApiResource(
    (every ? "bot-tasks:" : "grok-tasks:") + (space ?? ""),
    (): Promise<{ tasks: Parameters<typeof grokTasks>[0] & object }> =>
      space ? (every ? api.botTasks(space) : api.grokTasks(space)) : Promise.resolve({ tasks: [] }),
    { enabled: grokEnabled },
  );
  // The minute clock that moves the ages on also brings in new sessions.
  useEffect(() => {
    if (document.visibilityState !== "visible") return;
    if (enabled) void resource.load(30_000);
    if (grokEnabled) void grok.resource.load(30_000);
  }, [enabled, resource, grokEnabled, grok.resource, now]);
  const bots = soloData.data?.bots;
  return {
    tasks: connectedTasks(
      enabled ? devinTasks(data?.sessions, bots) : [],
      grokEnabled ? grokTasks(grok.data?.tasks, bots) : [],
    ),
    blocked: enabled ? devinBlockedLine(data?.blocked ?? [], bots) : "",
  };
}
