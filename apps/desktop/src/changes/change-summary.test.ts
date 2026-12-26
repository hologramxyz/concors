import { describe, expect, it } from "vitest";
import type { GitReviewFile } from "@concors/protocol";
import { changeSize } from "./change-summary";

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
