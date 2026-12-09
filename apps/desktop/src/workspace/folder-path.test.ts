import { describe, expect, it } from "vitest";
import { homeRelative, shortenPath } from "./folder-path";

describe("homeRelative", () => {
  it("writes the home folder and what is under it with ~", () => {
    expect(homeRelative("/Users/sam", "/Users/sam")).toBe("~");
    expect(homeRelative("/Users/sam/Documents/app", "/Users/sam")).toBe("~/Documents/app");
    expect(homeRelative("/Users/sam/Documents", "/Users/sam/")).toBe("~/Documents");
  });
  it("leaves other folders, and every folder before home is known, as they are", () => {
    expect(homeRelative("/Users/samantha/app", "/Users/sam")).toBe("/Users/samantha/app");
    expect(homeRelative("/srv/app", "/home/sam")).toBe("/srv/app");
    expect(homeRelative("/Users/sam/app", null)).toBe("/Users/sam/app");
  });
  it("handles a Windows home", () => {
    expect(homeRelative("C:\\Users\\sam\\app", "C:\\Users\\sam")).toBe("~\\app");
  });
});

describe("shortenPath", () => {
  it("takes whole folders out of the middle, keeping the first and the last", () => {
    expect(shortenPath("~/Documents/Holo Work/Concors/agent-sandbox", 0)).toBe(
      "~/Documents/Holo Work/Concors/agent-sandbox",
    );
    expect(shortenPath("~/Documents/Holo Work/Concors/agent-sandbox", 2)).toBe(
      "~/…/Concors/agent-sandbox",
    );
    expect(shortenPath("~/Documents/Holo Work/Concors/agent-sandbox", 9)).toBe("~/…/agent-sandbox");
    expect(shortenPath("/private/var/folders/x", 1)).toBe("/…/var/folders/x");
  });
  it("has nothing to take from a short path", () => {
    expect(shortenPath("~/app", 3)).toBe("~/app");
    expect(shortenPath("~", 1)).toBe("~");
  });
});

describe("edge cases", () => {
  it("writes a path in full when home is the root", () => {
    expect(homeRelative("/srv/app", "/")).toBe("/srv/app");
  });
  it("ignores a trailing separator", () => {
    expect(shortenPath("/a/b/c/d/", 2)).toBe("/…/c/d");
  });
});
