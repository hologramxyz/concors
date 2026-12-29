import { expect, it } from "vitest";
import { diffLineKinds } from "./diff-lines";

it("marks added and removed lines, and not the file names above them", () => {
  expect(
    diffLineKinds(["--- a/x.sql", "+++ b/x.sql", "@@ -1,2 +1,2 @@", " same", "-old", "+new", ""]),
  ).toEqual([null, null, null, null, "removed", "added", null]);
});

it("marks a removed line that itself starts with dashes", () => {
  expect(diffLineKinds(["--- a comment", " same"])).toEqual(["removed", null]);
});
