import { expect, it } from "vitest";
import { briefLine, reviewParagraphs } from "./brief";

it("summarizes replies by their opening sentence, without Markdown or code", () => {
  expect(
    briefLine(
      "I added one line to `math.js`, directly below `add`:\n\n```js\nexport function sub(a, b) { return a - b; }\n```\n\nIt uses the same style.",
    ),
  ).toBe("I added one line to math.js, directly below add");
  expect(
    briefLine(
      "Both chats finished, and I checked the files on disk in each workspace.\n- **ws-alpha**: added a line",
    ),
  ).toBe("Both chats finished, and I checked the files on disk in each workspace.");
  expect(briefLine("The fixture test suite finished. All checks passed.")).toBe(
    "The fixture test suite finished. All checks passed.",
  );
  const long = `${"The rail clips at narrow widths because the grid has no minimum. ".repeat(4)}`;
  expect(briefLine(long)).toBe("The rail clips at narrow widths because the grid has no minimum.");
  expect(briefLine("## Summary\n\n- Added `sub` to [math.js](src/math.js)\n- Ran 43 tests")).toBe(
    "1 of 2: Added sub to math.js",
  );
  expect(
    briefLine(
      "1. **S1: `DELETE /orders` with no header.** This returns 204 today because nothing checks the token, so anyone can delete. It matters most because it is destructive and unguarded, and the test should assert 401.\n\n2. **S3: `admin`.** A backdoor.\n\n3. **S2: prefix.** Too lax.",
    ),
  ).toBe("1 of 3: S1: DELETE /orders with no header.");
  // A title names the reply; the prose after it says what it found.
  expect(
    briefLine("**Subtraction: The Arithmetic of Difference**\n\nSubtraction is often introduced."),
  ).toBe("Subtraction is often introduced.");
  expect(briefLine("# Test plan for routes.js\n\nIt covers auth, deletes and 404s.")).toBe(
    "It covers auth, deletes and 404s.",
  );
  expect(briefLine("# Only a title")).toBe("Only a title");
});

it("prefers a line the agent marked as its TL;DR or summary", () => {
  expect(
    briefLine("Long investigation first.\n\n**TL;DR:** The flaky test needs a fixed seed."),
  ).toBe("The flaky test needs a fixed seed.");
  expect(briefLine("Details...\nSummary: 3 files changed, all tests pass.")).toBe(
    "3 files changed, all tests pass.",
  );
});

it("keeps short or empty replies and bounds long ones", () => {
  expect(briefLine("")).toBe("");
  expect(briefLine("```\nonly code\n```")).toBe("");
  expect(briefLine("Done.")).toBe("Done.");
  expect(briefLine("x".repeat(400))).toHaveLength(300);
});

it("condenses nested lists into context and questions without copying examples or links", () => {
  const report = [
    "The request is unverified. Nothing has been sent.",
    "**Needs input**",
    "- **1. Should I draft the new scripts?**",
    "  - Where they go: https://example.test/private",
    "  - **Is this a nested example?**",
    "- **2. Should I revise the earlier draft?**",
  ].join("\n");
  expect(reviewParagraphs(report)).toEqual([
    "The request is unverified. Nothing has been sent.",
    "Should I draft the new scripts? Should I revise the earlier draft?",
  ]);
});

it("keeps short Markdown intact and leaves code out of long excerpts", () => {
  expect(reviewParagraphs("**Summary**\n- One\n- Two")).toBeNull();
  expect(reviewParagraphs("```\n- One\n- Two\n- Three\n```")).toBeNull();
  const long = "First sentence. " + "More words. ".repeat(45);
  expect(reviewParagraphs(long)?.[0]?.length).toBeLessThanOrEqual(240);
});
