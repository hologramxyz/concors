import type { TeamView } from "@concors/api-client";

/** The bots a channel can take: the one rule the new-channel form and a channel's Members tab share. */
export const addableBots = (view: TeamView) =>
  view.bots.filter((b) => b.canDm && !b.externalProvider);
