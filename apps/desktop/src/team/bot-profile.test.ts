import { describe, expect, it } from "vitest";
import { botProfile, freeBotName, inferBotProfile } from "./bot-profile";

const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
};

describe("inferBotProfile", () => {
  it("reads a role from any word of the name", () => {
    expect(inferBotProfile("designer").role).toBe("Product designer");
    expect(inferBotProfile("release-bot").role).toBe("Release manager");
    expect(inferBotProfile("frontend_dev2").role).toBe("Software engineer");
    expect(inferBotProfile("DocsWriter").role).toBe("Writer");
    expect(inferBotProfile("qa").role).toBe("QA engineer");
  });

  it("prefers the more specific role when a name has two", () => {
    expect(inferBotProfile("code-reviewer").role).toBe("Code reviewer");
    expect(inferBotProfile("frontend-designer").role).toBe("Product designer");
  });

  it("leaves the role to the model when the name gives nothing away", () => {
    expect(inferBotProfile("pixel")).toEqual({
      role: "",
      instructions: "Help with requests in this chat, in the role your name suggests.",
    });
  });
});

describe("botProfile", () => {
  it("uses the template even if a generated name suggests a different job", () => {
    expect(botProfile(form({ name: "Reviewer-2", template: "Designer" }))).toEqual({
      name: "reviewer-2",
      ...inferBotProfile("designer"),
    });
  });

  it("starts Custom without any inferred responsibilities", () => {
    expect(botProfile(form({ name: "bot", template: "Custom" }))).toEqual({
      name: "bot",
      role: "",
      instructions: "Help with requests in this chat.",
    });
  });

  it("infers role and responsibilities when both are left out", () => {
    expect(botProfile(form({ name: "Reviewer" }))).toEqual({
      name: "reviewer",
      role: "Code reviewer",
      instructions:
        "Review changes for correctness, risk and clarity, and say plainly what must change before they merge.",
    });
  });

  it("keeps what was written and infers nothing that would contradict it", () => {
    expect(botProfile(form({ name: "designer", role: "Editor" }))).toEqual({
      name: "designer",
      role: "Editor",
      instructions: "Help with requests in this chat.",
    });
    expect(botProfile(form({ name: "designer", instructions: "Keep the plan current." }))).toEqual({
      name: "designer",
      role: "",
      instructions: "Keep the plan current.",
    });
  });
});

describe("freeBotName", () => {
  it("numbers a role picked again", () => {
    expect(freeBotName("Engineer", [" engineer ", "ENGINEER-2"])).toBe("engineer-3");
    expect(freeBotName("writer", [])).toBe("writer");
    expect(freeBotName("writer", ["Writer", "writer-2"])).toBe("writer-3");
  });
});
