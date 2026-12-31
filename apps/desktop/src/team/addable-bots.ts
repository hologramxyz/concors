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
