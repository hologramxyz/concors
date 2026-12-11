import { describe, expect, it } from "vitest";
import { finishedPrompt, finishedSentence, NO_CHANGES, parseOutcome } from "./finished.ts";

describe("the finished sentence", () => {
  it("says what came of one chat, or that it changed nothing", () => {
    expect(finishedSentence([{ name: "Game QA", outcome: "the tests pass" }])).toBe(
      "Game QA finished: the tests pass.",
    );
    expect(finishedSentence([{ name: "Game QA", outcome: NO_CHANGES }])).toBe(
      "Game QA finished with no changes.",
    );
    // Unknown, as when the small model failed: only named, never "no changes".
    expect(finishedSentence([{ name: "Game QA", outcome: null }])).toBe("Game QA finished.");
  });

  it("says chats that finished together in one sentence, each with what came of it", () => {
    expect(
      finishedSentence([
        { name: "Release editor", outcome: "the notes are drafted" },
        { name: "Game QA", outcome: "the tests pass" },
      ]),
    ).toBe("Release editor and Game QA finished: the notes are drafted and the tests pass.");
    expect(
      finishedSentence([
        { name: "Release editor", outcome: "the notes are drafted" },
        { name: "HUD polish", outcome: NO_CHANGES },
      ]),
    ).toBe(
      "Release editor and HUD polish finished: the notes are drafted, and HUD polish with no changes.",
    );
    expect(
      finishedSentence([
        { name: "Game QA", outcome: NO_CHANGES },
        { name: "HUD polish", outcome: NO_CHANGES },
      ]),
    ).toBe("Game QA and HUD polish finished with no changes.");
    expect(
      finishedSentence([
        { name: "Game QA", outcome: NO_CHANGES },
        { name: "HUD polish", outcome: null },
      ]),
    ).toBe("Game QA and HUD polish finished.");
    expect(
      finishedSentence(["A", "B", "C", "D", "E"].map((name) => ({ name, outcome: "done" }))),
    ).toBe("A, B and 3 more finished.");
  });

  it("keeps an outcome only when it is a few plain words", () => {
    expect(parseOutcome("OUTCOME: The tests pass.")).toBe("the tests pass");
    expect(parseOutcome('Sure.\nOUTCOME: "the notes are updated"')).toBe("the notes are updated");
    expect(parseOutcome("OUTCOME: NONE")).toBe(NO_CHANGES);
    expect(parseOutcome("the tests pass")).toBeNull();
    expect(parseOutcome("OUTCOME: ran `pnpm test`")).toBeNull();
    expect(parseOutcome("OUTCOME: edited src/app.ts")).toBeNull();
    expect(parseOutcome(`OUTCOME: ${"word ".repeat(11)}`)).toBeNull();
  });

  it("asks from the chat's last message, cut to a few thousand characters", () => {
    const prompt = finishedPrompt("Game QA", "x".repeat(5000));
    expect(prompt).toContain('"Game QA"');
    expect(prompt).toContain("OUTCOME: <the outcome>");
    expect(prompt.split("Last message:\n")[1]).toHaveLength(3000);
  });
});
