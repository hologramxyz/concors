import { expect, it } from "vitest";
import { addressedBots, money } from "./credits";

const room = {
  kind: "channel" as const,
  visibility: "public" as const,
  people: ["me"],
  bots: ["one", "two"],
};
const view = {
  bots: [
    { id: "one", name: "chief" },
    { id: "two", name: "sam" },
    { id: "three", name: "away" },
  ],
  members: [{ id: "other", name: "Sam Doe" }],
};
it("counts the hold once per bot and respects quoted text and teammate handles", () => {
  expect(addressedBots("hello", room, view)).toBe(0);
  expect(addressedBots("> @chief\n@Sam @away", room, view)).toBe(0);
  expect(addressedBots("@Chief @chief @Bot:sam", room, view)).toBe(2);
  expect(addressedBots("@sam", { ...room, visibility: "private" }, view)).toBe(1);
});
it("shows the reservation for an empty bot draft and skips human DMs", () => {
  expect(addressedBots("", { ...room, kind: "dm", bots: ["one"] }, view)).toBe(1);
  expect(addressedBots("@chief", { ...room, kind: "dm", bots: [] }, view)).toBe(0);
  expect(money(249999)).toBe("$0.249999");
});

it("does not reserve managed credits for a connected bot mentioned in a channel", () => {
  const bots = [{ id: "one", name: "chief", externalProvider: "grok-bot" as const }, view.bots[1]!];
  expect(addressedBots("@chief @sam", room, { ...view, bots, members: [] })).toBe(1);
});

it("does not reserve managed credits for a private external bot", () => {
  const dm = { ...room, kind: "dm" as const, bots: ["one"] };
  for (const externalProvider of ["devin", "grok-bot"] as const) {
    expect(
      addressedBots("hello", dm, {
        ...view,
        bots: [{ id: "one", name: "chief", externalProvider }],
      }),
    ).toBe(0);
  }
});
