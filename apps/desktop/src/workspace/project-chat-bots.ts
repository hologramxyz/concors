import type { AgentInfo } from "@concors/protocol";
import { workspaceBots } from "@/team/agent-bots";
import { botStartFor } from "@/team/bot-start";
import type { useTeamState } from "@/team/state";

export interface ProjectChatBot {
  name: string;
  appearance?: Record<string, unknown> | null;
}

/**
 * Bot identity decorates the project's existing chat row. Resolve from this machine's
 * profiles and the current person's visible rosters, never from a stored display name.
 */
export function projectChatBots(
  chats: readonly AgentInfo[],
  state: Pick<
    ReturnType<typeof useTeamState>,
    "activeTeam" | "user" | "solo" | "soloData" | "data"
  > | null,
) {
  const bySession = new Map<string, ProjectChatBot>();
  if (!state) return bySession;
  const local = new Map(
    workspaceBots(chats, state.activeTeam?.id).map(({ personalBot }) => [
      personalBot.id,
      personalBot.name,
    ]),
  );
  for (const chat of chats) {
    if (chat.personalBotStartId) {
      const name = local.get(chat.personalBotStartId);
      if (name) bySession.set(chat.id, { name });
    } else if (chat.botStart) {
      const roster = botStartFor(chat, state.user, state.solo?.id)
        ? state.soloData.data
        : botStartFor(chat, state.user, state.activeTeam?.id)
          ? state.data.data
          : undefined;
      const bot = roster?.bots.find(({ id }) => id === chat.botStart?.botId);
      if (bot) bySession.set(chat.id, { name: bot.name, appearance: bot.appearance });
    }
  }
  return bySession;
}
