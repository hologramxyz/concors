import { describe, expect, it } from "vitest";
import { answerParts } from "./pick-text";

describe("answerParts", () => {
  it("takes out each paragraph that is only the pick, and keeps the rest whole", () => {
    expect(
      answerParts(
        'Game QA wants to run its tests, safe to allow. HUD polish asks "Which color?".\n\nMy pick: Blue\n\nRelease editor wants you to review its plan.\n\nDocs finished.',
      ),
    ).toEqual([
      {
        text: 'Game QA wants to run its tests, safe to allow. HUD polish asks "Which color?".',
      },
      { text: "My pick: Blue", pick: "Blue" },
      { text: "Release editor wants you to review its plan.\n\nDocs finished." },
    ]);
  });

  it("leaves a pick said inside a sentence or a list where it is", () => {
    const text = "- Game QA wants to run its tests. My pick: allow\n- HUD polish asks.";
    expect(answerParts(text)).toEqual([{ text }]);
  });
});
