import { describe, expect, it } from "vitest";
import { finishedPrompt, finishedSentence, parseOutcome } from "./finished.ts";

describe("the finished sentence", () => {
  it("says one chat's outcome, and only names several", () => {
    expect(finishedSentence(["Game QA"], "the tests pass")).toBe(
      "Game QA finished: the tests pass.",
    );
    expect(finishedSentence(["Game QA"], null)).toBe("Game QA finished.");
    expect(finishedSentence(["Game QA", "HUD polish"], "the tests pass")).toBe(
      "Game QA and HUD polish finished.",
    );
    expect(finishedSentence(["Game QA", "HUD polish", "Notes"])).toBe(
      "Game QA, HUD polish and Notes finished.",
    );
    expect(finishedSentence(["A", "B", "C", "D", "E"])).toBe("A, B and 3 more finished.");
  });

  it("keeps an outcome only when it is a few plain words", () => {
    expect(parseOutcome("OUTCOME: The tests pass.")).toBe("the tests pass");
    expect(parseOutcome('Sure.\nOUTCOME: "the notes are updated"')).toBe("the notes are updated");
    expect(parseOutcome("OUTCOME: NONE")).toBeNull();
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
