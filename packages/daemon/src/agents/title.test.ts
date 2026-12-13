import { describe, expect, it } from "vitest";
import { fullMessageTitle, parseTitle, titleFallback, titlePrompt } from "./title.ts";

describe("titleFallback", () => {
  it("is the first five words with an ellipsis, never the whole message", () => {
    expect(titleFallback("Please add a notes file to the project root and link it")).toBe(
      "Please add a notes file…",
    );
    expect(titleFallback("Run the whole test suite, then tell me what failed.")).toBe(
      "Run the whole test suite…",
    );
  });
  it("keeps a short message as it is, without trailing punctuation", () => {
    expect(titleFallback("Fix the cart total.")).toBe("Fix the cart total");
    expect(titleFallback("I have a question?")).toBe("I have a question");
    expect(titleFallback("Please approve the test command")).toBe(
      "Please approve the test command",
    );
  });
  it("reads the first line that says something, and cuts one very long word", () => {
    expect(titleFallback("\n\n  Update the README\nwith the new install steps")).toBe(
      "Update the README",
    );
    expect(titleFallback("x".repeat(90))).toBe(`${"x".repeat(60)}…`);
  });
  it("trims punctuation before the ellipsis", () => {
    expect(titleFallback("Hello there, could you, please, look at this")).toBe(
      "Hello there, could you, please…",
    );
  });
});

describe("parseTitle", () => {
  it("takes the model's TITLE line, two to five words, without quotes or end punctuation", () => {
    expect(parseTitle("TITLE: Notes file")).toBe("Notes file");
    expect(parseTitle('Sure.\nTITLE: "Test run."')).toBe("Test run");
    expect(parseTitle("title: Fix cart total!")).toBe("Fix cart total");
    expect(parseTitle("TITLE: **Release notes draft**")).toBe("Release notes draft");
  });
  it("gives nothing that does not fit", () => {
    expect(parseTitle("Notes file")).toBeNull();
    expect(parseTitle("TITLE: Notes")).toBeNull();
    expect(parseTitle("TITLE: Add a notes file to the project root")).toBeNull();
    expect(parseTitle("TITLE:")).toBeNull();
    expect(parseTitle("")).toBeNull();
  });
});

describe("fullMessageTitle", () => {
  it("is a name made of the whole first line, longer than a title", () => {
    const message = "Please add a notes file to the project root and link it\nThanks";
    expect(
      fullMessageTitle("Please add a notes file to the project root and link it", message),
    ).toBe(true);
    expect(fullMessageTitle("Notes file", message)).toBe(false);
    // A short first line was already a short title.
    expect(fullMessageTitle("Fix the cart", "Fix the cart")).toBe(false);
  });
});

describe("titlePrompt", () => {
  it("asks for a short title on one line, with the first message", () => {
    const prompt = titlePrompt("Run the tests");
    expect(prompt).toContain("2 to 5 plain words");
    expect(prompt).toContain("TITLE: <the title>");
    expect(prompt.endsWith("First message:\nRun the tests")).toBe(true);
  });
});
