import { useContext } from "react";
import type { AgentInfo } from "@concors/protocol";
import type { TeamView } from "@concors/api-client";
import { BotAvatar } from "./avatars";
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
      className="flex shrink-0 overflow-hidden rounded-ds-pill"
    >
      <BotAvatar name={bot.name} appearance={bot.appearance} />
    </span>
  );
}

export function BotStartedChatOwner({ agent }: { agent: AgentInfo | undefined }) {
  const state = useContext(TeamContext);
  const solo = botStartFor(agent, state?.user, state?.solo?.id);
  const team = botStartFor(agent, state?.user, state?.team?.id);
  const bot = solo
    ? state?.soloData.data?.bots.find((bot) => bot.id === solo.botId)
    : state?.data.data?.bots.find((bot) => bot.id === team?.botId);
  return bot ? <OwnerAvatar bot={bot} /> : null;
}
