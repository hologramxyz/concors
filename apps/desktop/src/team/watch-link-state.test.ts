import { describe, expect, it } from "vitest";
import { ApiError } from "@concors/api-client";
import {
  WATCH_LINKS_FAILED,
  watchLinkLoadAfter,
  watchLinkSectionShown,
  watchLinksNotYours,
  watchLinksUnavailable,
} from "./watch-link-state";

describe("the Watch link section in the Share dialog", () => {
  it("hides while the control plane has no watch links, and shows once it answers", () => {
    expect(watchLinkSectionShown({ kind: "unavailable" }, false)).toBe(false);
    expect(watchLinkSectionShown({ kind: "ready", link: null }, false)).toBe(true);
  });

  it("keeps its place while asking only when the last answer had watch links", () => {
    expect(watchLinkSectionShown({ kind: "loading" }, null)).toBe(false);
    expect(watchLinkSectionShown({ kind: "loading" }, false)).toBe(false);
    expect(watchLinkSectionShown({ kind: "loading" }, true)).toBe(true);
  });

  it("counts only a 404 as no watch links; other failures still show the section's error", () => {
    expect(watchLinksUnavailable(new ApiError(404, "Not found"))).toBe(true);
    expect(watchLinksUnavailable(new ApiError(503, "Down"))).toBe(false);
    expect(watchLinksUnavailable(new Error("offline"))).toBe(false);
  });

  it("leaves the section out for someone who may not manage the chat's link (403)", () => {
    expect(watchLinksNotYours(new ApiError(403, "Forbidden"))).toBe(true);
    expect(watchLinksNotYours(new ApiError(404, "Not found"))).toBe(false);
    expect(watchLinkSectionShown({ kind: "unavailable" }, true)).toBe(false);
  });
});

describe("a watch link list that could not be read", () => {
  it("says so plainly for any failure but 404 and 403, and keeps the section", () => {
    for (const cause of [
      new ApiError(500, "Request failed with HTTP 500"),
      new ApiError(503, "Down"),
      new Error("Unexpected response from GET /api/v1/machines/m/watch-links?sessionId=s"),
      new Error("Could not reach the Concors API at http://localhost:3000"),
      "offline",
    ])
      expect(watchLinkLoadAfter(cause)).toEqual({ kind: "failed" });
    expect(watchLinkSectionShown({ kind: "failed" }, null)).toBe(true);
    expect(WATCH_LINKS_FAILED).toBe("Watch links aren't available right now.");
  });

  it("still leaves the section out for 404 and 403", () => {
    expect(watchLinkLoadAfter(new ApiError(404, "Not found"))).toEqual({ kind: "unavailable" });
    expect(watchLinkLoadAfter(new ApiError(403, "Forbidden"))).toEqual({ kind: "unavailable" });
  });
});
