import type { TeamView } from "@concors/api-client";
import { api } from "@/auth/api";

/** Task requests and the sidebar use the same private conversation. A channel with the bot
 * is never a substitute for direct access. The server also checks access on every send. */
export function botRoom(view: TeamView, user: string, bot: string) {
  return view.rooms.find(
    (room) =>
      room.kind === "dm" &&
      room.bots.length === 1 &&
      room.bots[0] === bot &&
      room.people.length === 1 &&
      room.people[0] === user,
  );
}

export async function ensureBotRoom(team: string, view: TeamView, user: string, bot: string) {
  const recipient = view.bots.find((b) => b.id === bot && b.canDm);
  if (!recipient) throw new Error("You no longer have access to this bot.");
  const room = botRoom(view, user, bot);
  if (room) return room.id;
  const created = await api.teamCommand(team, {
    kind: "room",
    type: "dm",
    name: recipient.name,
    people: [],
    bots: [bot],
  });
  return created.id;
}
