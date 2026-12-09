import { describe, expect, it } from "vitest";

import { VideoCache } from "./video-cache";

const MB = 1024 * 1024;

function cache(budget = 100 * MB) {
  const revoked: string[] = [];
  return {
    cache: new VideoCache(
      () => budget,
      (url) => revoked.push(url),
    ),
    revoked,
  };
}

describe("video cache", () => {
  it("keeps a video after its tab lets go, for the next tab to show", () => {
    const { cache: videos, revoked } = cache();
    videos.put("a", "blob:a", { size: 10 * MB, modified: 5 });
    videos.release("blob:a");
    expect(videos.take("a")).toEqual({ url: "blob:a", size: 10 * MB, modified: 5 });
    expect(revoked).toEqual([]);
  });

  it("drops the least recently shown past the budget, never one a tab shows", () => {
    const { cache: videos, revoked } = cache(100 * MB);
    videos.put("a", "blob:a", { size: 40 * MB, modified: 1 });
    videos.release("blob:a");
    videos.put("b", "blob:b", { size: 40 * MB, modified: 1 });
    videos.release("blob:b");
    // Showing a again makes b the oldest.
    videos.take("a");
    videos.put("c", "blob:c", { size: 40 * MB, modified: 1 });
    expect(revoked).toEqual(["blob:b"]);
    // Over budget, but a and c are shown, so both stay until released.
    videos.put("d", "blob:d", { size: 40 * MB, modified: 1 });
    expect(revoked).toEqual(["blob:b"]);
    videos.release("blob:a");
    expect(revoked).toEqual(["blob:b", "blob:a"]);
    expect(videos.take("a")).toBeUndefined();
  });

  it("revokes a replaced copy only once the tab showing it lets go", () => {
    const { cache: videos, revoked } = cache();
    videos.put("a", "blob:old", { size: MB, modified: 1 });
    videos.drop("a");
    expect(revoked).toEqual([]);
    videos.put("a", "blob:new", { size: MB, modified: 2 });
    videos.release("blob:old");
    expect(revoked).toEqual(["blob:old"]);
    videos.release("blob:new");
    expect(videos.take("a")).toMatchObject({ url: "blob:new", modified: 2 });
    expect(revoked).toEqual(["blob:old"]);
  });

  it("revokes a dropped copy no tab shows right away", () => {
    const { cache: videos, revoked } = cache();
    videos.put("a", "blob:a", { size: MB, modified: 1 });
    videos.release("blob:a");
    videos.drop("a");
    expect(revoked).toEqual(["blob:a"]);
  });
});
