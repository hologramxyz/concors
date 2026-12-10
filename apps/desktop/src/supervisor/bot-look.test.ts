import { describe, expect, it } from "vitest";
import { DEFAULT_APPEARANCE } from "@concors/supervisor-character";
import { supervisorLook } from "./bot-look";

const look = {
  schemaVersion: 2,
  body: "bear",
  palette: "blue",
  material: "fur",
  face: "face-cheeky",
  accessories: [],
};

describe("the Supervisor's look", () => {
  it("is the package's default look until the person saves one", () => {
    expect(supervisorLook(undefined)).toEqual({ appearance: DEFAULT_APPEARANCE, saved: false });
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
    expect(supervisorLook(saved)).toEqual({ appearance: saved, saved: true });
  });

  it("falls back to the default look when the package cannot draw the saved one", () => {
    for (const body of ["no-such-body", "unicorn"])
      expect(supervisorLook({ ...look, body })).toEqual({
        appearance: DEFAULT_APPEARANCE,
        saved: false,
      });
  });
});
