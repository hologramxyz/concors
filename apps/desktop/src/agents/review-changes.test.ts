import { describe, expect, it } from "vitest";
import {
  branchFromTitle,
  diffKeptForAdmins,
  firstLine,
  lineStat,
  pullRequestBranch,
} from "./review-changes";

describe("Review changes", () => {
  it("names a branch after the title", () => {
    expect(branchFromTitle("Fix the yearly price!")).toBe("fix-the-yearly-price");
    expect(branchFromTitle("Café menü: ünïcode")).toBe("cafe-menu-unicode");
    expect(branchFromTitle("???")).toBe("concors-changes");
    expect(branchFromTitle("a".repeat(80))).toHaveLength(48);
  });

  it("offers the current branch, or a new one when the folder is on the default branch", () => {
    expect(pullRequestBranch({ branch: "pricing-fix", defaultBranch: "main" }, "Fix")).toEqual({
      branch: "pricing-fix",
      isNew: false,
    });
    expect(pullRequestBranch({ branch: "main", defaultBranch: "main" }, "Fix prices")).toEqual({
      branch: "fix-prices",
      isNew: true,
    });
    // Unknown default: the usual default names still are not offered.
    expect(pullRequestBranch({ branch: "master", defaultBranch: null }, "Fix")).toMatchObject({
      isNew: true,
    });
    // Detached: there is no branch to add to.
    expect(pullRequestBranch({ branch: null, defaultBranch: "main" }, "Fix")).toMatchObject({
      isNew: true,
    });
  });

  it("offers the branch of a pull request the chat already sent files in", () => {
    const pullRequest = { number: 7, url: "https://github.com/a/b/pull/7", branch: "fix-prices" };
    expect(
      pullRequestBranch(
        { branch: "main", defaultBranch: "main", files: [{}, { pullRequest }] },
        "Something else",
      ),
    ).toEqual({ branch: "fix-prices", isNew: false });
  });

  it("counts lines as the chat's edit rows do", () => {
    expect(lineStat(4, 0)).toEqual({ added: "+4" });
    expect(lineStat(0, 2)).toEqual({ removed: "−2" });
    expect(lineStat(0, 0)).toEqual({});
  });

  it("titles the pull request with the commit's first line", () => {
    expect(firstLine("  Fix the header\n\nMore detail")).toBe("Fix the header");
  });
});

describe("secret files in Review changes", () => {
  const file = { path: ".env", diff: "", added: 1, removed: 1 };
  it("says the lines are kept for Admins only when a secret file comes without its diff", () => {
    expect(diffKeptForAdmins(file)).toBe(true);
    expect(diffKeptForAdmins({ ...file, diff: "+A=1" })).toBe(false);
    expect(diffKeptForAdmins({ ...file, path: "src/app.ts" })).toBe(false);
    expect(diffKeptForAdmins({ ...file, added: 0, removed: 0 })).toBe(false);
    expect(diffKeptForAdmins({ ...file, binary: true })).toBe(false);
  });
});
