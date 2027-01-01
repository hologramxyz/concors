import { expect, it } from "vitest";
import { accessOf, shareCommand } from "./bot-sharing";

const peers = [{ id: "maya" }, { id: "leo" }];

it("reads who can message a bot from what the server holds", () => {
  expect(accessOf({ sharedWith: [] }).who).toBe("me");
  expect(accessOf({ sharedWith: ["maya"] }).who).toBe("people");
  expect(accessOf({ sharedWith: ["maya"], sharedWithTeam: true }).who).toBe("everyone");
});

it("closes a bot completely when only its owner keeps access", () => {
  expect(shareCommand("bot", { who: "me", people: ["maya"] }, peers, true)).toEqual({
    kind: "share",
    botId: "bot",
    people: [],
    everyone: false,
  });
});

it("turns off the whole team when people are picked, and drops people who left", () => {
  expect(
    shareCommand("bot", { who: "people", people: ["maya", "gone"] }, peers, true),
  ).toMatchObject({ people: ["maya"], everyone: false });
});

it("keeps the people picked while the whole team has access", () => {
  expect(shareCommand("bot", { who: "everyone", people: ["maya"] }, peers, true)).toMatchObject({
    people: ["maya"],
    everyone: true,
  });
});

it("never mentions the whole team to a server that refuses it", () => {
  expect(shareCommand("bot", { who: "people", people: ["leo"] }, peers, false)).not.toHaveProperty(
    "everyone",
  );
});
