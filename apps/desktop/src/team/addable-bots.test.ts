import type { TeamView } from "@concors/api-client";
import { expect, it } from "vitest";
import { addableBots, joinable } from "./addable-bots";

type Bot = TeamView["bots"][number];
const bot = (id: string, more: Partial<Bot> = {}) =>
  ({ id, canDm: true, owner: "me", ...more }) as Bot;
const view = {
  bots: [
    bot("team"),
    bot("hidden", { canDm: false }),
    bot("mine", { externalProvider: "grok-bot" }),
    bot("theirs", { externalProvider: "devin", owner: "other" }),
  ],
};
const ids = (me: Parameters<typeof addableBots>[1]) => addableBots(view, me).map((b) => b.id);

it("offers a connected bot to its owner only, and only where the server takes it", () => {
  expect(ids({ user: "me", externalChannels: true })).toEqual(["team", "mine"]);
  // Shared with me is not mine to put in front of a channel.
  expect(ids({ user: "other", externalChannels: true })).toEqual(["team", "theirs"]);
  // An older server refuses connected bots in channels, so they are not offered.
  expect(ids({ user: "me" })).toEqual(["team"]);
  expect(ids({ user: null, externalChannels: true })).toEqual(["team"]);
});

it("leaves nobody to add once everyone who can join is in the channel", () => {
  const team = { ...view, members: [{ id: "me" }, { id: "other" }] as TeamView["members"] };
  const me = { user: "me", externalChannels: true };
  const left = (room: { people: string[]; bots: string[] }, more = {}) => {
    const { people, bots } = joinable(team, room, { ...me, ...more });
    return [...people, ...bots].map((x) => x.id);
  };
  expect(left({ people: ["me"], bots: ["team"] })).toEqual(["other", "mine"]);
  // A teammate's connected bot is never mine to add, so it does not keep the add button up.
  expect(left({ people: ["me", "other"], bots: ["team", "mine"] })).toEqual([]);
  expect(left({ people: ["me"], bots: ["team", "mine"] }, { solo: true })).toEqual([]);
});
