import { describe, expect, it } from "vitest";
import { inReview } from "./commit-request";

const review = { scope: "uncommitted", sessionId: "session-1" } as const;

describe("inReview", () => {
  it("names the review chosen files came from", () => {
    expect(
      inReview({ kind: "commit", message: "Rename money", paths: ["cash.ts"] }, review),
    ).toEqual({
      kind: "commit",
      message: "Rename money",
      paths: ["cash.ts"],
      scope: "uncommitted",
      sessionId: "session-1",
    });
  });

  it("leaves a commit of everything and the other steps as they are", () => {
    const all = { kind: "commit", message: "All of it", branch: "checkout-copy" };
    expect(inReview(all, review)).toBe(all);
    const push = { kind: "push" };
    expect(inReview(push, review)).toBe(push);
  });
});
