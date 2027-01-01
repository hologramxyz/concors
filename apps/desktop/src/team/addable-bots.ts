import type { TeamView } from "@concors/api-client";

/**
 * The bots a channel can take: the one rule the new-channel form and a channel's Members tab share.
 * A connected Grok or Devin bot runs on its owner's account and everyone in the channel can then
 * ask it things, so only its owner is offered it, and only where the server accepts it.
 */
export const addableBots = (
  view: Pick<TeamView, "bots">,
  me: { user: string | null | undefined; externalChannels?: boolean | undefined },
) =>
  view.bots.filter(
    (b) => b.canDm && (!b.externalProvider || (!!me.externalChannels && b.owner === me.user)),
  );

/**
 * Who a channel can still take. The Members tab lists them and the header's add button shows only
 * while there is someone, so neither offers an add that has nobody to pick.
 */
export const joinable = (
  view: Pick<TeamView, "bots" | "members">,
  room: { people: string[]; bots: string[] },
  me: Parameters<typeof addableBots>[1] & { solo?: boolean | undefined },
) => ({
  people: me.solo ? [] : view.members.filter((m) => !room.people.includes(m.id)),
  bots: addableBots(view, me).filter((b) => !room.bots.includes(b.id)),
});
