import { describe, expect, it } from "vitest";
import { botRole, botWelcome } from "./bot-roles";

describe("a bot's welcome", () => {
  it("introduces each offered role in its own words", () => {
    expect(botWelcome("Ada", "Engineer")).toBe(
      "Hi, I'm Ada. I build features and fix bugs, and I come back to you when something needs your call.",
    );
    expect(botWelcome("Ada", "designer")).toBe(
      "Hi, I'm Ada. I polish screens and check them against your design rules.",
    );
    expect(botWelcome("Ada", " Reviewer ")).toBe(
      "Hi, I'm Ada. I read changes and tell you what's wrong before you merge.",
    );
    expect(botWelcome("Ada", "Writer")).toBe(
      "Hi, I'm Ada. I keep docs, release notes and READMEs up to date.",
    );
  });

  it("introduces the original Supervisor as yours", () => {
    expect(botWelcome(null, undefined)).toBe(
      "Hi, I'm your Supervisor. I hand work to your chats, watch them, and bring back what needs you.",
    );
  });

  it("says a custom role as a sentence, and only the name without one", () => {
    expect(botWelcome("Ada", "tidies the backlog")).toBe("Hi, I'm Ada. Tidies the backlog.");
    expect(botWelcome("Ada", "Keeps CI green.")).toBe("Hi, I'm Ada. Keeps CI green.");
    expect(botWelcome("Ada", undefined)).toBe("Hi, I'm Ada.");
    expect(botWelcome("Ada", "  ")).toBe("Hi, I'm Ada.");
  });

  it("tells an offered role from a custom one", () => {
    expect(botRole("engineer")).toBe("Engineer");
    expect(botRole("Senior engineer")).toBeNull();
    expect(botRole(undefined)).toBeNull();
  });
});
