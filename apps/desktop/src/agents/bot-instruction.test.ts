import { expect, it } from "vitest";
import { botInstruction, botPreview } from "./bot-instruction";

const rule =
  "Do not merge, deploy, publish, change external services or approve requests. Stop and ask the host first.";

it("shows the bot and the host's note, without the lines written for the agent", () => {
  expect(
    botInstruction(
      [
        "From @reviewer, at the host’s request. Continuing in the coding chat.",
        "Work only on the requested changes and tests.",
        "Verify the release notes",
        "and the changelog",
        rule,
      ].join("\n"),
    ),
  ).toEqual({ bot: "reviewer", note: "Verify the release notes\nand the changelog" });
});

it("keeps a done condition the host wrote", () => {
  expect(
    botInstruction(
      [
        "From @qa, at the host’s request. Checking.",
        "Review only.",
        "Fix",
        "Done when CI passes",
        rule,
      ].join("\n"),
    )?.note,
  ).toBe("Fix\nDone when CI passes");
});

it("leaves a person's message whole", () => {
  expect(botInstruction("From @reviewer, at the host’s request. Thanks")).toBeNull();
  expect(botInstruction("Please review\nthe\nrelease\nnotes")).toBeNull();
});

it("previews a bot's message by the host's note, not the lines written for the agent", () => {
  const flat =
    "From @team-reviewer, at the host’s request. Continuing in the coding chat. Work only on the requested changes and tests. check the release note only " +
    rule;
  expect(botPreview(flat)).toBe("check the release note only");
  expect(botPreview(flat.slice(0, 160))).toBe("check the release note only");
  expect(botPreview(flat.slice(0, 60))).toBe("From @team-reviewer");
  expect(botPreview("Check the notes")).toBe("Check the notes");
});
