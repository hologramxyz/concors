import { describe, expect, it } from "vitest";
import { plainParagraphs } from "./explanation";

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
