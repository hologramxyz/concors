import { describe, expect, it } from "vitest";
import { MAX_PARTS, replyParts } from "./reply-parts";

describe("a bot reply as chat bubbles", () => {
  it("draws each short paragraph as its own bubble", () => {
    expect(
      replyParts(
        "I checked the board.\n\n12 tasks are waiting on review.\n\nWant me to triage them?",
      ),
    ).toEqual([
      "I checked the board.",
      "12 tasks are waiting on review.",
      "Want me to triage them?",
    ]);
  });
  it("keeps a list, a quote or code with the paragraph that introduces it", () => {
    const text =
      "Run the tests from the root.\n\n```sh\npnpm test\n\npnpm lint\n```\n\nThree things to fix:\n\n- the flaky story\n- the icon test\n\n> quoted\n\nWant me to start?";
    expect(replyParts(text)).toEqual([
      "Run the tests from the root.\n\n```sh\npnpm test\n\npnpm lint\n```",
      "Three things to fix:\n\n- the flaky story\n- the icon test\n\n> quoted",
      "Want me to start?",
    ]);
  });
  it("leaves a reply shaped like a document in one bubble", () => {
    expect(replyParts("## Plan\n\nFirst.\n\nSecond.")).toHaveLength(1);
    expect(replyParts("Totals:\n\n| a | b |\n|---|---|\n\nDone.")).toHaveLength(1);
    const long = Array.from({ length: MAX_PARTS + 1 }, (_, i) => "Line " + i + ".").join("\n\n");
    expect(replyParts(long)).toEqual([long]);
  });
  it("splits text still being written the same way, an open code block included", () => {
    expect(replyParts("I’ll check.\n\nFound it.\n\n```ts\nconst a = 1;\n\n")).toEqual([
      "I’ll check.",
      "Found it.\n\n```ts\nconst a = 1;",
    ]);
    expect(replyParts("  \n")).toEqual([]);
  });
});
