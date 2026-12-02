import { expect, it } from "vitest";
import { accessCardIds, namesList } from "./bot-labels";

it("names workspaces in plain words, without separators", () => {
  expect(namesList([])).toBe("no workspace");
  expect(namesList(["Marketing"])).toBe("Marketing");
  expect(namesList(["Marketing", "Concors site", "Ava"])).toBe("Marketing, Concors site and Ava");
});

it("reads an access card's bot and request from its item ID only", () => {
  const bot = "11111111-1111-4111-8111-111111111111";
  const request = "22222222-2222-4222-8222-222222222222";
  expect(accessCardIds(`bot-access:${bot}:${request}`)).toEqual({ botId: bot, accessId: request });
  expect(accessCardIds(`supervisor-watch:${bot}:${request}`)).toBeNull();
});
