import { expect, it, vi } from "vitest";
import { revokedWatchLinks, WatchLinkRevocations } from "./watch-links.ts";

const LINK = "wl8fQ2xYbN4kLm7Pq3Rs";

it("reads the links turned off from a heartbeat answer, and nothing else", () => {
  expect(revokedWatchLinks(JSON.stringify({ revokedWatchLinks: [LINK] }))).toEqual([LINK]);
  expect(revokedWatchLinks("{}")).toEqual([]);
  expect(revokedWatchLinks("")).toEqual([]);
  expect(revokedWatchLinks(JSON.stringify({ revokedWatchLinks: ["../x"] }))).toEqual([]);
});

it("tells open sockets once, and refuses the link for a while after", () => {
  let now = 0;
  const revocations = new WatchLinkRevocations(() => now);
  const listener = vi.fn();
  revocations.subscribe(listener);
  revocations.revoke([LINK]);
  revocations.revoke([LINK]);
  expect(listener).toHaveBeenCalledTimes(1);
  expect(revocations.revoked(LINK)).toBe(true);
  expect(revocations.revoked(undefined)).toBe(false);
  now += 21 * 60_000;
  revocations.revoke([]);
  expect(revocations.revoked(LINK)).toBe(false);
});
