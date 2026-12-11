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

  it("joins chats that finished together with the same outcome, or none known", () => {
    expect(
      finishedSentence([
        { name: "Game QA", outcome: "the tests pass" },
        { name: "HUD polish", outcome: "the tests pass" },
      ]),
    ).toBe("Game QA and HUD polish finished: the tests pass.");
    expect(
      finishedSentence([
        { name: "Game QA", outcome: NO_CHANGES },
        { name: "HUD polish", outcome: NO_CHANGES },
      ]),
    ).toBe("Game QA and HUD polish finished with no changes.");
    expect(
      finishedSentence([
        { name: "Game QA", outcome: null },
        { name: "Release editor", outcome: null },
      ]),
    ).toBe("Game QA and Release editor finished.");
    expect(
      finishedSentence(["A", "B", "C", "D", "E"].map((name) => ({ name, outcome: "done" }))),
    ).toBe("A, B and 3 more finished.");
    expect(
      finishedSentence(["A", "B", "C", "D"].map((name, index) => ({ name, outcome: `o${index}` }))),
    ).toBe("A, B and 2 more finished.");
  });

  it("gives each chat its own short sentence when their outcomes differ", () => {
    expect(
      finishedSentence([
        { name: "Game QA", outcome: "the tests pass" },
        { name: "Release editor", outcome: NO_CHANGES },
      ]),
    ).toBe("Game QA finished: the tests pass. Release editor finished with no changes.");
    expect(
      finishedSentence([
        { name: "Release editor", outcome: "the notes are drafted" },
        { name: "Game QA", outcome: "the tests pass" },
      ]),
    ).toBe("Release editor finished: the notes are drafted. Game QA finished: the tests pass.");
    expect(
      finishedSentence([
        { name: "Game QA", outcome: NO_CHANGES },
        { name: "HUD polish", outcome: null },
      ]),
    ).toBe("Game QA finished with no changes. HUD polish finished.");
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
