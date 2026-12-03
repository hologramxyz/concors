import { ApiError, type WatchLink } from "@concors/api-client";

/**
 * What the Share dialog knows of a chat's watch link: still asking, no watch links on this
 * control plane yet (it answers 404), the link (null while off), or no answer it could use
 * (offline, a server error), which it may ask for again.
 */
export type WatchLinkLoad =
  | { kind: "loading" }
  | { kind: "unavailable" }
  | { kind: "ready"; link: WatchLink | null }
  | { kind: "failed" };

/** What the dialog says when watch links could not be read, whatever the cause. */
export const WATCH_LINKS_FAILED = "Watch links aren't available right now.";

/**
 * Where a failed list leaves the section: out of the dialog when the control plane has no watch
 * links (404) or this person may not manage the chat's (403); otherwise a plain note and Try
 * again, never the request's own technical words.
 */
export function watchLinkLoadAfter(cause: unknown): WatchLinkLoad {
  if (watchLinksUnavailable(cause) || watchLinksNotYours(cause)) return { kind: "unavailable" };
  return { kind: "failed" };
}

/** A control plane without watch links yet answers 404 to the list. */
export function watchLinksUnavailable(cause: unknown): boolean {
  return cause instanceof ApiError && cause.status === 404;
}

/** Someone who may not manage this chat's link (no Admin on it) is answered 403: no section. */
export function watchLinksNotYours(cause: unknown): boolean {
  return cause instanceof ApiError && cause.status === 403;
}

/**
 * Whether the dialog shows the Watch link section. Hidden while the control plane has no watch
 * links, so there is no switch that cannot work; it shows again by itself once the control plane
 * answers. While asking, it keeps the place only when the last answer had watch links, so the
 * dialog neither flashes a switch nor jumps.
 */
export function watchLinkSectionShown(load: WatchLinkLoad, lastAvailable: boolean | null): boolean {
  if (load.kind === "unavailable") return false;
  if (load.kind === "loading") return lastAvailable === true;
  return true;
}
