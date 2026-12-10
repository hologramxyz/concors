import { describe, expect, it } from "vitest";
import { parseIdentity, SUPERVISOR_NAME } from "./supervisor-identity";

describe("parseIdentity", () => {
  it("is the Supervisor with its own avatar when nothing is saved", () => {
    expect(parseIdentity(null)).toEqual({ name: SUPERVISOR_NAME, look: null });
    expect(parseIdentity("not json")).toEqual({ name: SUPERVISOR_NAME, look: null });
  });
  it("keeps a saved name to its limit and a look only when it is an object", () => {
    expect(parseIdentity(JSON.stringify({ name: "  Ada  ", look: { body: "bear" } }))).toEqual({
      name: "Ada",
      look: { body: "bear" },
    });
    expect(parseIdentity(JSON.stringify({ name: "x".repeat(80), look: [1] })).name).toHaveLength(
      40,
    );
    expect(parseIdentity(JSON.stringify({ name: "", look: "bear" }))).toEqual({
      name: SUPERVISOR_NAME,
      look: null,
    });
  });
});
