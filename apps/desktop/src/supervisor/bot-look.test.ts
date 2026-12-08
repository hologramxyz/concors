import { describe, expect, it } from "vitest";
import { BOT_SHAPES, type SupervisorBot } from "@concors/protocol";
import { DEFAULT_APPEARANCE } from "@concors/supervisor-character";
import { botLook, freshLook, startingLook, supervisorLook } from "./bot-look";

const bot = (id: string, extra: Partial<SupervisorBot> = {}): SupervisorBot => ({
  id,
  name: id,
  directory: `/tmp/${id}`,
  version: 0,
  tabs: [],
  ...extra,
});
const look = {
  schemaVersion: 2,
  body: "bear",
  palette: "blue",
  material: "fur",
  face: "face-cheeky",
  accessories: [],
};

describe("a bot's look", () => {
  it("is its saved look when the package can draw it", () => {
    const workspace = { bots: [bot("a", { shape: "triangle", appearance: look })] };
    expect(botLook(workspace, "a")).toEqual({ appearance: look, saved: true });
  });

  it("brings a version 1 look up to date", () => {
    const old = { ...look, schemaVersion: 1, material: "fur-dynamic" };
    const workspace = { bots: [bot("a", { appearance: old })] };
    expect(botLook(workspace, "a")).toEqual({
      appearance: { ...look, schemaVersion: 2, material: "fur" },
      saved: true,
    });
  });

  it("is the starting look for its old shape when it has none, or one the package cannot draw", () => {
    const workspace = {
      bots: [
        bot("plain", { shape: "diamond" }),
        bot("odd", { shape: "diamond", appearance: { ...look, body: "unicorn" } }),
      ],
    };
    for (const id of ["plain", "odd"])
      expect(botLook(workspace, id)).toEqual({ appearance: startingLook("diamond"), saved: false });
  });

  it("starts bots of different old shapes with different bodies and colours", () => {
    const looks = BOT_SHAPES.map((shape) => startingLook(shape));
    expect(new Set(looks.map((l) => l.body)).size).toBe(BOT_SHAPES.length);
    expect(new Set(looks.map((l) => l.palette)).size).toBe(BOT_SHAPES.length);
    // An older bot with no saved shape takes the shape for its place, and so its look.
    const workspace = { bots: [bot("a"), bot("b"), bot("c")] };
    expect(["a", "b", "c"].map((id) => botLook(workspace, id).appearance.body)).toEqual(
      ["square", "triangle", "diamond"].map((shape) => startingLook(shape as "square").body),
    );
  });
});

describe("the original Supervisor's look", () => {
  it("is the package's default look until the person saves one", () => {
    expect(supervisorLook({})).toEqual({ appearance: DEFAULT_APPEARANCE, saved: false });
    expect(supervisorLook(null)).toEqual({ appearance: DEFAULT_APPEARANCE, saved: false });
    // Supervisor body, Yellow, Flat (the package calls it "solid"), face 01.
    expect(DEFAULT_APPEARANCE).toMatchObject({
      body: "supervisor",
      palette: "yellow",
      material: "solid",
      face: "face-01",
    });
  });

  it("is its saved look when the package can draw it", () => {
    const saved = { ...look, body: "supervisor", palette: "sky", material: "glass" };
    expect(supervisorLook({ supervisorAppearance: saved })).toEqual({
      appearance: saved,
      saved: true,
    });
  });

  it("falls back to the default look when the package cannot draw the saved one", () => {
    for (const body of ["no-such-body", "unicorn"])
      expect(supervisorLook({ supervisorAppearance: { ...look, body } })).toEqual({
        appearance: DEFAULT_APPEARANCE,
        saved: false,
      });
  });

  it("is never a bot's look", () => {
    const workspace = { bots: [bot("a", { appearance: look })], supervisorAppearance: undefined };
    expect(supervisorLook(workspace).appearance).toBe(DEFAULT_APPEARANCE);
  });
});

describe("a new bot's look", () => {
  const saved = (body: string, palette: string) => ({ ...look, body, palette });

  it("is the first body and colour, in the registry's order, the Supervisor does not have", () => {
    expect(freshLook({ bots: [] })).toMatchObject({
      body: "supervisor",
      palette: "stone",
      material: DEFAULT_APPEARANCE.material,
      face: DEFAULT_APPEARANCE.face,
    });
  });

  it("skips every pair a bot has, whatever its material or face", () => {
    const workspace = {
      bots: [
        bot("a", { appearance: saved("supervisor", "stone") }),
        bot("b", { appearance: saved("supervisor", "olive") }),
      ],
    };
    expect(freshLook(workspace)).toMatchObject({ body: "supervisor", palette: "terracotta" });
  });

  it("counts a bot with no saved look by its starting look, and the Supervisor's saved one", () => {
    const workspace = {
      bots: [bot("a", { shape: "square" })],
      supervisorAppearance: saved("supervisor", "stone"),
    };
    // Yellow is free again once the Supervisor wears stone.
    expect(freshLook(workspace)).toMatchObject({ body: "supervisor", palette: "yellow" });
  });
});
