import { describe, expect, it } from "vitest";
import { ApiError } from "@concors/api-client";
import {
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
