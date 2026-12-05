import { describe, expect, it } from "vitest";
import { suggestPrompt, suggestion, suggestionLines } from "./suggest.ts";

describe("the Supervisor's suggestions", () => {
  it("never suggests answering a request for the person", () => {
    for (const text of [
      "Allow the push",
      "Approve it",
      "Yes",
      "Go ahead",
      "Run the tests",
      "please accept",
      "Push to main",
    ])
      expect(suggestion(text), text).toBeNull();
    expect(suggestion('"Why decline the push?"')).toBe("Why decline the push?");
  });
  it("reads up to three distinct messages and the likeliest", () => {
    expect(
      suggestionLines(
        "MESSAGE: What's going on?\nMESSAGE: what's going on?\nMESSAGE: Show what finished\nMESSAGE: Why decline the push?\nMESSAGE: A fourth\nNEXT: Show what finished",
      ),
    ).toEqual({
      messages: ["What's going on?", "Show what finished", "Why decline the push?"],
      next: "Show what finished",
    });
    expect(suggestionLines("MESSAGE: What's going on?\nNEXT: NONE")).toEqual({
      messages: ["What's going on?"],
    });
    // Too long to be a pill.
    expect(suggestionLines(`MESSAGE: ${"word ".repeat(20)}`).messages).toEqual([]);
  });
  it("gives the model the latest status message and the last messages", () => {
    const prompt = suggestPrompt({
      items: [
        {
          id: "a",
          group: "your-call",
          kind: "approval",
          sessionId: "00000000-0000-4000-8000-000000000001",
          chat: "Release editor",
          workspace: "Release Notes",
          text: "wants to run git push origin main.",
          pick: "decline",
          why: "It changes git history.",
          waiting: true,
        },
      ],
      messages: [{ from: "person", text: "What's going on?" }],
    });
    expect(prompt).toContain(
      "- Release Notes / Release editor wants to run git push origin main. (waiting, risky). Pick: decline. It changes git history.",
    );
    expect(prompt).toContain("Person: What's going on?");
    expect(prompt).toContain("Never suggest allowing");
  });
  it("never suggests asking what is going on right after a summary", () => {
    const raw =
      "MESSAGE: What's going on?\nMESSAGE: Why is the push risky?\nNEXT: What's going on?";
    expect(suggestionLines(raw, true)).toEqual({ messages: ["Why is the push risky?"] });
    expect(suggestionLines(raw).next).toBe("What's going on?");
    expect(suggestion("Decline the push")).toBeNull();
  });
});
