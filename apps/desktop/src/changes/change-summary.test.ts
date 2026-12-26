import { describe, expect, it } from "vitest";
import type { GitReviewFile } from "@concors/protocol";
import { changeSize, describeChange } from "./change-summary";

const file = (
  path: string,
  additions: number,
  deletions: number,
  binary = false,
): GitReviewFile => ({
  path,
  change: "modified",
  additions,
  deletions,
  binary,
});

describe("changeSize", () => {
  it("adds up the lines of every file", () => {
    expect(changeSize([file("a.ts", 3, 1), file("b.ts", 10, 0)])).toEqual({
      files: 2,
      additions: 13,
      deletions: 1,
    });
  });

  it("counts a binary file without lines", () => {
    expect(changeSize([file("logo.png", 0, 0, true)])).toEqual({
      files: 1,
      additions: 0,
      deletions: 0,
    });
  });

  it("is empty for no changes", () => {
    expect(changeSize([])).toEqual({ files: 0, additions: 0, deletions: 0 });
  });
});

describe("describeChange", () => {
  const summary = { branch: "main", files: 2, additions: 13, deletions: 1, truncated: false };

  it("says the files and lines", () => {
    expect(describeChange(summary)).toBe("2 files changed, 13 added, 1 removed");
  });

  it("claims no total when the list was cut short", () => {
    expect(describeChange({ ...summary, files: 2000, truncated: true })).toBe(
      "More than 2000 files changed",
    );
  });
});
