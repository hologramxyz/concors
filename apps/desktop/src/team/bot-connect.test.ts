import { expect, test } from "vitest";
import { canConnectBot, canUseTemplates } from "./bot-connect";

const personal = { personal: true, activeTeam: false, team: false };
const inTeam = { personal: true, activeTeam: true, team: true };

test("signed out, there is no bot to connect", () => {
  expect(canConnectBot(undefined, personal)).toBe(false);
});

test("Personal connects once the server offers it", () => {
  expect(canConnectBot({}, personal)).toBe(false);
  expect(canConnectBot({ externalBots: true }, personal)).toBe(true);
});

test("a team connects only where the bot can be shared", () => {
  expect(canConnectBot({ externalBots: true }, inTeam)).toBe(false);
  expect(canConnectBot({ externalBots: true, externalSharing: true }, inTeam)).toBe(true);
  expect(
    canConnectBot({ externalBots: true, externalSharing: true }, { ...inTeam, personal: false }),
  ).toBe(true);
  expect(canConnectBot({ externalBots: true }, { ...personal, personal: false })).toBe(false);
});

test("a team without a model has no templates, only bots to connect", () => {
  const teamOnly = { personal: false, team: true };
  expect(canUseTemplates({ models: ["m"] }, teamOnly)).toBe(true);
  expect(canUseTemplates({ models: [] }, teamOnly)).toBe(false);
  expect(canUseTemplates(undefined, teamOnly)).toBe(false);
  // A computer runs a template bot without one.
  expect(canUseTemplates({ models: [] }, { personal: true, team: false })).toBe(true);
  expect(canUseTemplates({ models: ["m"] }, { personal: false, team: false })).toBe(false);
});
