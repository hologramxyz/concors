import { describe, expect, it } from "vitest";
import { cardPath, shortenPaths } from "./card-path";

const roots = ["/Users/me/sandbox"];

describe("cardPath", () => {
  it("writes a path inside a workspace from the workspace down", () => {
    expect(cardPath("/Users/me/sandbox/docs/CHECKS.md", roots)).toBe("docs/CHECKS.md");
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
    ).toBe("Create STYLE-CHECKS.md from painter/notes.md.");
  });
  it("finds a workspace whose folder has spaces in it", () => {
    const spaced = ["/Users/me/Holo Work/sandbox"];
    expect(
      shortenPaths("Create STYLE.md in /Users/me/Holo Work/sandbox/docs/STYLE.md now", spaced),
    ).toBe("Create STYLE.md in docs/STYLE.md now");
    expect(shortenPaths("Create CHECKS.md at /Users/me/Holo Work/sandbox.", spaced)).toBe(
      "Create CHECKS.md at sandbox.",
    );
  });
  it("leaves words with slashes alone", () => {
    expect(shortenPaths("Check and/or fix it", roots)).toBe("Check and/or fix it");
    expect(shortenPaths("Read (`/Users/me/x/y/z.ts`)", roots)).toBe("Read (`y/z.ts`)");
  });
});
