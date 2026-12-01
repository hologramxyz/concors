import { describe, expect, it } from "vitest";
import { fromWorkspace, cardPath, insideOwn, shortenPaths } from "./card-path";
import { reviewTitle } from "./needs-you-rows";
import type { OverviewRow } from "./overview-model";

const roots = ["/Users/me/sandbox"];

describe("cardPath", () => {
  it("writes a path inside a workspace from the workspace down", () => {
    expect(cardPath("/Users/me/sandbox/docs/CHECKS.md", roots)).toBe("sandbox/docs/CHECKS.md");
  });
  it("keeps only the last two parts of any other path", () => {
    expect(cardPath("/Users/me/.concors-bots/checker/STYLE.md", roots)).toBe("checker/STYLE.md");
    expect(cardPath("~/notes/a/b.md", roots)).toBe("a/b.md");
    expect(cardPath("/tmp", roots)).toBe("/tmp");
  });
});

describe("shortenPaths", () => {
  it("shortens every path in a sentence and keeps its stop", () => {
    expect(
      shortenPaths(
        "Create /Users/me/sandbox/STYLE-CHECKS.md from /Users/me/.concors-bots/painter/notes.md.",
        roots,
      ),
    ).toBe("Create sandbox/STYLE-CHECKS.md from painter/notes.md.");
  });
  it("finds a workspace whose folder has spaces in it", () => {
    const spaced = ["/Users/me/Holo Work/sandbox"];
    expect(
      shortenPaths("Create STYLE.md in /Users/me/Holo Work/sandbox/docs/STYLE.md now", spaced),
    ).toBe("Create STYLE.md in sandbox/docs/STYLE.md now");
    expect(shortenPaths("Create CHECKS.md at /Users/me/Holo Work/sandbox.", spaced)).toBe(
      "Create CHECKS.md at sandbox.",
    );
  });
  it("never shortens a file to a bare name that repeats the sentence", () => {
    const sandbox = ["/Users/me/Holo Work/agent-sandbox-bots"];
    expect(
      shortenPaths("create REPEAT.md at /Users/me/Holo Work/agent-sandbox-bots/REPEAT.md", sandbox),
    ).toBe("create REPEAT.md at agent-sandbox-bots/REPEAT.md");
  });
  it("leaves words with slashes alone", () => {
    expect(shortenPaths("Check and/or fix it", roots)).toBe("Check and/or fix it");
    expect(shortenPaths("Read (`/Users/me/x/y/z.ts`)", roots)).toBe("Read (`y/z.ts`)");
  });
});

describe("fromWorkspace", () => {
  const roots = ["/Users/me/Documents/Holo Work/agent-sandbox-bots"];
  it("writes a path from the workspace's own name down, and the folder by its name", () => {
    expect(fromWorkspace(`${roots[0]}/REPEAT.md`, roots)).toBe("agent-sandbox-bots/REPEAT.md");
    expect(fromWorkspace(`${roots[0]}/src/app.ts`, roots)).toBe("agent-sandbox-bots/src/app.ts");
    expect(fromWorkspace(roots[0] ?? "", roots)).toBe("agent-sandbox-bots");
    expect(fromWorkspace("/tmp/elsewhere/notes.md", roots)).toBeNull();
  });
});

describe("reviewTitle", () => {
  const row = (needs: OverviewRow["needs"]) => ({ needs }) as OverviewRow;
  it("is the request's short form, never its full path or the row's label", () => {
    expect(
      reviewTitle(row({ action: "Approve", verb: "Write", text: "/a/b/REPEAT.md", path: true })),
    ).toBe("Write REPEAT.md");
    // Codex's reason is only the tool's name: not words of its own.
    expect(
      reviewTitle(
        row({
          action: "Approve",
          verb: "Write",
          text: "/a/b/haiku.txt",
          path: true,
          description: "Write",
        }),
      ),
    ).toBe("Write haiku.txt");
    expect(reviewTitle(row({ action: "Approve", text: "pnpm test", code: true }))).toBe(
      "Run pnpm test",
    );
    expect(
      reviewTitle(
        row({ action: "Approve", text: "pnpm test", code: true, description: "Run the tests" }),
      ),
    ).toBe("Run the tests");
    expect(reviewTitle(row({ action: "", text: "Which color?" }))).toBe("Which color?");
  });
});

describe("insideOwn", () => {
  it("writes a path in a bot's own folder from inside it, never the folder's ID name", () => {
    const own = "/Users/me/.concors-bots/profiles/1/supervisor-fdc8a414";
    expect(insideOwn(`Write ${own}/PLAIN7.md`, own)).toBe("Write PLAIN7.md");
    expect(insideOwn(`Write ${own}/PLAIN7.md`, null)).toBe(`Write ${own}/PLAIN7.md`);
  });
});
