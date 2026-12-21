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
      { name: personalBot.name, appearance: personalBot.appearance ?? null },
    ]),
  );
  for (const chat of chats) {
    if (chat.personalBotStartId) {
      const bot = local.get(chat.personalBotStartId);
      if (bot) bySession.set(chat.id, bot);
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
