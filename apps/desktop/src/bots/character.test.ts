import { describe, expect, it } from "vitest";
import { BOT_LOOK_FACES, BOT_LOOK_TEXTURES } from "@concors/protocol";
import {
  BOT_CHARACTER_COLORS,
  SUPERVISOR_LOOK,
  botLook,
  characterFor,
  lookKey,
  memberLook,
  parseLookKey,
  shuffleLook,
} from "./character";

const ID = "3f6c1e0a-8b8e-4c1e-9f57-2d1f5a7c9b10";

describe("bot characters", () => {
  it("chooses the same character for the same bot, every time", () => {
    expect(characterFor(ID)).toEqual(characterFor(ID));
    expect(botLook({ id: ID })).toEqual(characterFor(ID));
  });

  it("spreads bots across colours, textures and faces, and never gives a bot Supervisor's yellow", () => {
    const looks = Array.from({ length: 400 }, (_, index) =>
      characterFor(`00000000-0000-4000-8000-${String(index).padStart(12, "0")}`),
    );
    expect(new Set(looks.map((look) => look.color))).toEqual(new Set(BOT_CHARACTER_COLORS));
    expect(new Set(looks.map((look) => look.texture))).toEqual(new Set(BOT_LOOK_TEXTURES));
    expect(new Set(looks.map((look) => look.face))).toEqual(new Set(BOT_LOOK_FACES));
    expect(looks.some((look) => look.color === "yellow")).toBe(false);
  });

  it("keeps a picked character, and gives Supervisor its own", () => {
    const look = { color: "olive", texture: "fuzzy", face: "plate" } as const;
    expect(botLook({ id: ID, look })).toEqual(look);
    expect(botLook({ id: ID, look, supervisor: true })).toEqual(SUPERVISOR_LOOK);
  });

  it("carries a character through a direct message's colour, and falls back to the bot's id", () => {
    const look = { color: "sky", texture: "smooth", face: "dots" } as const;
    expect(lookKey(look)).toBe("sky-smooth-dots");
    expect(parseLookKey("sky-smooth-dots")).toEqual(look);
    for (const text of ["green", "sky-smooth", "sky-smooth-dots-x", "teal-smooth-dots", null])
      expect(parseLookKey(text)).toBeNull();
    expect(memberLook({ botId: ID, color: "sky-smooth-dots", name: "QA" })).toEqual(look);
    // Added before characters: its colour is a palette name, so its id decides, as on its machine.
    expect(memberLook({ botId: ID, color: "green", name: "QA" })).toEqual(characterFor(ID));
    expect(memberLook({ name: "QA" })).toEqual(characterFor("QA"));
  });

  it("shuffles to a colour no other bot wears while one is left", () => {
    const taken = BOT_CHARACTER_COLORS.filter((color) => color !== "pink");
    for (const roll of [0, 0.3, 0.99]) expect(shuffleLook(taken, () => roll).color).toBe("pink");
    expect(BOT_CHARACTER_COLORS).toContain(shuffleLook(BOT_CHARACTER_COLORS, () => 0.5).color);
  });
});
