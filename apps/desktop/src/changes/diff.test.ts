import { describe, expect, it } from "vitest";
import { commentsMessage, parseDiff } from "./diff";

const PATCH = `diff --git a/lib/money.ts b/lib/money.ts
index 1..2 100644
--- a/lib/money.ts
+++ b/lib/money.ts
@@ -12,3 +12,4 @@ export function formatMoney(cents: number) {
   const amount = cents / 100;
-  return "$" + amount.toFixed(2);
+  const locale = navigator.language;
+  return format(locale);
 }
\\ No newline at end of file
`;

describe("parseDiff", () => {
  it("numbers each side and drops the file header", () => {
    expect(parseDiff(PATCH)).toEqual([
      { kind: "hunk", text: "@@ -12,3 +12,4 @@ export function formatMoney(cents: number) {" },
      { kind: "context", text: "  const amount = cents / 100;", before: 12, after: 12 },
      { kind: "removed", text: '  return "$" + amount.toFixed(2);', before: 13 },
      { kind: "added", text: "  const locale = navigator.language;", after: 13 },
      { kind: "added", text: "  return format(locale);", after: 14 },
      { kind: "context", text: "}", before: 14, after: 15 },
    ]);
  });
  it("marks conflict markers", () => {
    const lines = parseDiff(
      "@@ -1 +1,5 @@\n a\n+<<<<<<< checkout-copy\n+b\n+=======\n+>>>>>>> main\n",
    );
    expect(lines.map((line) => line.kind)).toEqual([
      "hunk",
      "context",
      "conflict",
      "added",
      "conflict",
      "conflict",
    ]);
  });
  it("is empty for an empty patch", () => {
    expect(parseDiff("")).toEqual([]);
  });
});

describe("commentsMessage", () => {
  it("names file and line for each comment, in line order per file", () => {
    expect(
      commentsMessage([
        { id: "2", path: "lib/money.ts", line: 20, quote: " b ", text: "Second" },
        { id: "3", path: "lib/tax.ts", line: 4, quote: "", text: "Third " },
        { id: "1", path: "lib/money.ts", line: 13, quote: "a", text: "First" },
      ]),
    ).toBe(
      "Comments on the changes:\n\nlib/money.ts line 13\n> a\nFirst\n\nlib/money.ts line 20\n> b\nSecond\n\nlib/tax.ts line 4\n> (empty line)\nThird",
    );
  });
});
