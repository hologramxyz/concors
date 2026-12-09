import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  parseHighlights,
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
    expect(parseHighlights(pr(42, "capability", "Split panes"))).toEqual([
      {
        number: 42,
        index: 0,
        kind: "capability",
        highlight: {
          title: "Split panes",
          body: "A short explanation.",
          demo: "split-panes",
        },
      },
    ]);
    expect(
      parseHighlights({
        number: 43,
        body: "## Release highlight\r\nType: fix\r\nTitle: Faster startup\r\nSummary: Open the app faster.",
      })[0]?.highlight,
    ).toEqual({ title: "Faster startup", body: "Open the app faster." });
    expect(parseHighlights(pr(42, "internal", "Refactor"))).toEqual([]);
    expect(parseHighlights(pr(42, "fix", ""))).toEqual([]);
    expect(parseHighlights({ number: 42, body: "Title: No release highlight section" })).toEqual(
      [],
    );
  });

  it.each(["- Summary: Open a chat", "- Summary:\n  Open a chat"])(
    "joins wrapped release copy after %s without taking other fields or comments",
    (summary) => {
      expect(
        parseHighlights({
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
        })[0]?.highlight,
      ).toEqual({
        title: "Split panes",
        body: "Open a chat alongside a terminal.",
        demo: "split-panes",
      });
    },
  );

  it("stops the summary at a blank line even when the PR omits the demo", () => {
    expect(
      parseHighlights({
        number: 44,
        body: `## Release highlight
- Type: capability
- Title: Split panes
- Summary: Open a chat
  alongside a terminal.

This unrelated paragraph is not release copy.

## Test plan
- Summary: Neither is the test plan.`,
      })[0]?.highlight,
    ).toEqual({ title: "Split panes", body: "Open a chat alongside a terminal." });
  });

  it.each(["###", "##"])("ends the highlight section at the next %s heading", (heading) => {
    expect(
      parseHighlights({
        number: 45,
        body: `### Release highlight
- Type: improvement
- Title: Split panes
- Summary: Open a chat alongside a terminal.

${heading} Test results
Summary: This must not overwrite the release copy.`,
      })[0]?.highlight,
    ).toEqual({ title: "Split panes", body: "Open a chat alongside a terminal." });
  });

  it("reads several cards from one batch PR, in their order, skipping blank ones", () => {
    const cards = parseHighlights({
      number: 50,
      body: `## Release highlight
- Type: fix
- Title: Screenshots in Antigravity
- Summary: Bypass permissions runs commands outside the sandbox.

- Type: capability
- Title: Google accounts
- Summary: Switch Antigravity between Google accounts.
- Demo:

- Type:
- Title:
- Summary:

- Type: improvement
- Title: Effort on every model
- Summary: Pick the effort for any Antigravity model.

## Test plan
- Type: fix`,
    });
    expect(cards.map(({ kind }) => kind)).toEqual(["fix", "capability", "improvement"]);
    expect(rankHighlights(cards).map(({ title }) => title)).toEqual([
      "Google accounts",
      "Effort on every model",
      "Screenshots in Antigravity",
    ]);
    const twoFixes = parseHighlights({
      number: 51,
      body: "## Release highlight\n- Type: fix\n- Title: B\n- Summary: b.\n- Type: fix\n- Title: A\n- Summary: a.",
    });
    expect(rankHighlights(twoFixes).map(({ title }) => title)).toEqual(["B", "A"]);
  });

  it("ranks by type, breaks ties by PR number, deduplicates and caps at three", () => {
    const candidates = [
      pr(11, "capability", "Split panes"),
      pr(14, "capability", "Supervisor"),
      pr(18, "improvement", "Quiet steps"),
      pr(24, "fix", "Faster startup"),
      pr(25, "improvement", "quiet steps"),
    ].flatMap(parseHighlights);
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
