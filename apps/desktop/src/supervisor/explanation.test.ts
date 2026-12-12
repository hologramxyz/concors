import { describe, expect, it } from "vitest";
import { pickLine, plainParagraphs, withoutFiller } from "./explanation";

describe("plainParagraphs", () => {
  it("keeps the words and paragraphs, never headings, lists, emphasis or links", () => {
    expect(
      plainParagraphs(
        "## Before I run the tests\n\nI checked **three** parts:\n\n1. The [parser](https://example.com)\n2. The `cli`\n- *The docs*\n\n```sh\npnpm test\n```\n\n> The last part needs the network.",
      ),
    ).toEqual([
      "Before I run the tests",
      "I checked three parts:",
      "The parser. The cli. The docs",
      "pnpm test",
      "The last part needs the network.",
    ]);
  });

  it("runs a paragraph's lines together and drops empty ones", () => {
    expect(plainParagraphs("One line,\nand the next.\n\n\n\n")).toEqual([
      "One line, and the next.",
    ]);
    expect(plainParagraphs("- Upgrades is complete\n- Pricing is not")).toEqual([
      "Upgrades is complete. Pricing is not",
    ]);
    expect(plainParagraphs("  ")).toEqual([]);
  });
});

describe("withoutFiller", () => {
  it("drops the generic sentences and keeps the item's own", () => {
    expect(withoutFiller("It has a question for you. Once you answer, it carries on.")).toBe("");
    expect(
      withoutFiller("It wants your OK before it goes on. Once you answer, it carries on."),
    ).toBe("");
    expect(withoutFiller("Game QA wants to save haiku.txt. Once you answer, it carries on.")).toBe(
      "Game QA wants to save haiku.txt.",
    );
    expect(withoutFiller("Its last turn stopped with an error.")).toBe(
      "Its last turn stopped with an error.",
    );
    // The daemon's line for a question before any work gives way to the chat's own words too.
    expect(withoutFiller("It has a question for you before it starts.")).toBe("");
  });
});

describe("pickLine", () => {
  it("says allow and decline in lower case, with no full stop", () => {
    expect(pickLine("allow")).toBe("My pick: allow");
    expect(pickLine("Decline.")).toBe("My pick: decline");
    expect(pickLine(" Allow ")).toBe("My pick: allow");
  });

  it("keeps a question's choice in its own words, without a trailing stop", () => {
    expect(pickLine("Blue")).toBe("My pick: Blue");
    expect(pickLine("Use the Dark theme.")).toBe("My pick: Use the Dark theme");
  });
});
