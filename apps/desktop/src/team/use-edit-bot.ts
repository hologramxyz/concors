import type { TeamView } from "@concors/api-client";
import { api } from "@/auth/api";
import { botProfile } from "./bot-profile";
import { useTeam } from "./state";
import { useSubmit } from "./use-submit";

/** Saves what changed of a bot's name, role and responsibilities, from its form. */
export function useEditBot(bot: TeamView["bots"][number], onSaved: () => void) {
  const { team, data } = useTeam();
  return useSubmit(async (form) => {
    if (!team) return;
    const { name, role, instructions } = botProfile(form);
    if (name !== bot.name || role !== bot.role || instructions !== bot.instructions) {
      await api.teamCommand(team.id, {
        kind: "configure_bot",
        botId: bot.id,
        ...(name !== bot.name ? { name } : {}),
        ...(role !== bot.role ? { role } : {}),
        ...(instructions !== bot.instructions ? { instructions } : {}),
      });
      await data.refresh();
    }
    onSaved();
  });
}
