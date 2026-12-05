import { describe, expect, it } from "vitest";
import { BOT_SHAPES, type SupervisorBot } from "@concors/protocol";
import { botLook, startingLook } from "./bot-look";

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
