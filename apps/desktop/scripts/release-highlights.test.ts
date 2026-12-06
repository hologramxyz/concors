import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  parseHighlight,
  rankHighlights,
  releaseHighlights,
  writeHighlights,
} from "./release-highlights.ts";

const pr = (number: number, kind: string, title: string) => ({
  number,
  body: `## Summary
Change description

## Release highlight
<!-- Optional release copy -->
- Type: ${kind}
- Title: ${title}
- Summary: A short explanation.
- Demo: split-panes

## Test plan
- Summary: Should not replace the release copy.`,
});

describe("release highlights", () => {
  it("parses release copy only from the labelled section", () => {
    expect(parseHighlight(pr(42, "capability", "Split panes"))).toEqual({
      number: 42,
      kind: "capability",
      highlight: {
        title: "Split panes",
        body: "A short explanation.",
        demo: "split-panes",
      },
    });
    expect(
      parseHighlight({
        number: 43,
        body: "## Release highlight\r\nType: fix\r\nTitle: Faster startup\r\nSummary: Open the app faster.",
      })?.highlight,
    ).toEqual({ title: "Faster startup", body: "Open the app faster." });
    expect(parseHighlight(pr(42, "internal", "Refactor"))).toBeNull();
    expect(parseHighlight(pr(42, "fix", ""))).toBeNull();
    expect(parseHighlight({ number: 42, body: "Title: No release highlight section" })).toBeNull();
  });

  it.each(["- Summary: Open a chat", "- Summary:\n  Open a chat"])(
    "joins wrapped release copy after %s without taking other fields or comments",
    (summary) => {
      expect(
        parseHighlight({
          number: 44,
          body: `## Release highlight
- Type: capability
- Title: Split panes
${summary}
  <!-- instructions
  not part of the copy -->
  alongside a terminal.
- Extra: not part of the summary
  Still not part of the summary.
- Demo: split-panes
## Test plan
Also not part of the summary.`,
        })?.highlight,
      ).toEqual({
        title: "Split panes",
        body: "Open a chat alongside a terminal.",
        demo: "split-panes",
      });
    },
  );

  it("stops the summary at a blank line even when the PR omits the demo", () => {
    expect(
      parseHighlight({
        number: 44,
        body: `## Release highlight
- Type: capability
- Title: Split panes
- Summary: Open a chat
  alongside a terminal.

This unrelated paragraph is not release copy.

## Test plan
- Summary: Neither is the test plan.`,
      })?.highlight,
    ).toEqual({ title: "Split panes", body: "Open a chat alongside a terminal." });
  });

  it.each(["###", "##"])("ends the highlight section at the next %s heading", (heading) => {
    expect(
      parseHighlight({
        number: 45,
        body: `### Release highlight
- Type: improvement
- Title: Split panes
- Summary: Open a chat alongside a terminal.

${heading} Test results
Summary: This must not overwrite the release copy.`,
      })?.highlight,
    ).toEqual({ title: "Split panes", body: "Open a chat alongside a terminal." });
  });

  it("ranks by type, breaks ties by PR number, deduplicates and caps at three", () => {
    const candidates = [
      pr(11, "capability", "Split panes"),
      pr(14, "capability", "Supervisor"),
      pr(18, "improvement", "Quiet steps"),
      pr(24, "fix", "Faster startup"),
      pr(25, "improvement", "quiet steps"),
    ].flatMap((source) => parseHighlight(source) ?? []);
    expect(rankHighlights(candidates).map(({ title }) => title)).toEqual([
      "Supervisor",
      "Split panes",
      "quiet steps",
    ]);
    expect(rankHighlights(candidates, [24, 11, 14, 18, 25]).map(({ title }) => title)).toEqual([
      "Split panes",
      "Supervisor",
      "Quiet steps",
    ]);
  });

  it("validates and writes the versioned bundle, preserving history and honoring overrides", async () => {
    const previous = { title: "Earlier", body: "Already shipped." };
    const automatic = { title: "Automatic", body: "Selected by rules." };
    const manual = { title: "Manual", body: "Selected for this release." };
    const history = { "0.20.9": [previous] };
    expect(releaseHighlights(history, "0.20.10", [automatic], " ")).toEqual({
      ...history,
      "0.20.10": [automatic],
    });
    expect(releaseHighlights(history, "0.20.10", [automatic], "[]")).toEqual({
      ...history,
      "0.20.10": [],
    });
    expect(() => releaseHighlights(history, "0.20.10", [], "[{}]")).toThrow();
    expect(() =>
      releaseHighlights(history, "0.20.10", [], JSON.stringify(Array(4).fill(manual))),
    ).toThrow("at most three");
    const directory = await mkdtemp(join(tmpdir(), "concors-release-highlights-"));
    try {
      const path = join(directory, "highlights.json");
      const bundle = releaseHighlights(history, "0.20.10", [automatic], JSON.stringify([manual]));
      await writeHighlights(path, bundle);
      expect(JSON.parse(await readFile(path, "utf8"))).toEqual({
        ...history,
        "0.20.10": [manual],
      });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
