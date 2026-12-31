import { expect, it } from "vitest";
import {
  KEPT_DRAFTS,
  KEPT_DRAFT_CHARS,
  keepDraft,
  RESTARTS_BEFORE_STOPPED,
  RESTART_WINDOW_MS,
  afterRendererFailure,
} from "./renderer-recovery";

it("starts a page that ended again without asking", () => {
  expect(afterRendererFailure([], 1_000)).toEqual({ restart: true, restarts: [1_000] });
});

it("stops restarting a page that keeps ending, and says so", () => {
  let restarts: number[] = [];
  for (let attempt = 0; attempt < RESTARTS_BEFORE_STOPPED; attempt++) {
    const next = afterRendererFailure(restarts, attempt);
    expect(next.restart).toBe(true);
    restarts = next.restarts;
  }
  expect(afterRendererFailure(restarts, RESTARTS_BEFORE_STOPPED).restart).toBe(false);
});

it("forgets failures from an earlier visit to the app", () => {
  const earlier = Array.from({ length: RESTARTS_BEFORE_STOPPED }, (_, index) => index);
  const later = RESTART_WINDOW_MS + RESTARTS_BEFORE_STOPPED;
  expect(afterRendererFailure(earlier, later)).toEqual({ restart: true, restarts: [later] });
});

it("keeps a draft until the page clears it", () => {
  const drafts = new Map<string, string>();
  keepDraft(drafts, "chat", "unsent");
  expect(Object.fromEntries(drafts)).toEqual({ chat: "unsent" });
  keepDraft(drafts, "chat", null);
  expect(drafts.size).toBe(0);
});

it("lets the oldest draft go past the limit, and counts an edit as new", () => {
  const drafts = new Map<string, string>();
  for (let index = 0; index < KEPT_DRAFTS; index++) keepDraft(drafts, String(index), "text");
  keepDraft(drafts, "0", "edited");
  keepDraft(drafts, "one more", "text");
  expect(drafts.size).toBe(KEPT_DRAFTS);
  expect(drafts.get("0")).toBe("edited");
  expect(drafts.has("1")).toBe(false);
});

it("keeps a draft with a file inline, and lets older ones go to make room for it", () => {
  const drafts = new Map<string, string>();
  keepDraft(drafts, "older", "x".repeat(KEPT_DRAFT_CHARS / 2));
  keepDraft(drafts, "with file", "x".repeat(KEPT_DRAFT_CHARS));
  expect([...drafts.keys()]).toEqual(["with file"]);
});
