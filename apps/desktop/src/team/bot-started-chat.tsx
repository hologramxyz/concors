import { useContext } from "react";
import type { AgentInfo } from "@concors/protocol";
import type { TeamView } from "@concors/api-client";
import { BotAvatar } from "./avatars";
import { useAssignment } from "./host-jobs";
import { botStartFor } from "./bot-start";
import { TeamContext } from "./state";

type Bot = TeamView["bots"][number];

function OwnerAvatar({ bot }: { bot: Bot }) {
  const label = "Started by " + bot.name;
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      data-bot-start-owner=""
      className="flex max-w-[30%] min-w-0 items-center gap-ds-1 text-xs text-fg-secondary"
    >
      <BotAvatar name={bot.name} appearance={bot.appearance} size={16} />
      <span className="truncate">{label}</span>
    </span>
  );
}

export function BotStartedChatOwner({ agent }: { agent: AgentInfo }) {
  const state = useContext(TeamContext);
  const { latest } = useAssignment(agent);
  const solo = botStartFor(agent, state?.user, state?.solo?.id);
  const team = botStartFor(agent, state?.user, state?.activeTeam?.id);
  const bot = solo
    ? state?.soloData.data?.bots.find((bot) => bot.id === solo.botId)
    : team
      ? state?.data.data?.bots.find((bot) => bot.id === team.botId)
      : undefined;
  // Its own work in the chat already names it; another bot the chat was given to does not.
  return bot && latest?.botId !== bot.id ? <OwnerAvatar bot={bot} /> : null;
}
