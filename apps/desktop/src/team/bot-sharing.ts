import type { TeamCommand, TeamView } from "@concors/api-client";

/** Who can message a bot directly: its owner, the whole team, or the people picked. */
export type Who = "me" | "everyone" | "people";
/** The people picked stay known while another choice is on, so going back to them restores them. */
export interface Access {
  who: Who;
  people: string[];
}

export function accessOf(bot: Pick<TeamView["bots"][number], "sharedWith" | "sharedWithTeam">) {
  const who: Who = bot.sharedWithTeam ? "everyone" : bot.sharedWith.length ? "people" : "me";
  return { who, people: bot.sharedWith } satisfies Access;
}

/** `everyone` is left out for a server that cannot open this bot to the whole team. */
export function shareCommand(
  botId: string,
  access: Access,
  peers: { id: string }[],
  everyone: boolean,
): TeamCommand {
  return {
    kind: "share",
    botId,
    // Someone who left the team is dropped, so they don't get the bot back by rejoining.
    people:
      access.who === "me" ? [] : access.people.filter((id) => peers.some((peer) => peer.id === id)),
    ...(everyone ? { everyone: access.who === "everyone" } : {}),
  };
}
