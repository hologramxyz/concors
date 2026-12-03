import { createContext } from "react";
import type { Machine, SharedMachine, WatchLinkAccess } from "@concors/api-client";
import { sessionRole, watchLinkId } from "@concors/protocol";
import type { OpenDmCard } from "@/direct-messages/open-card";

/*
 * Watch links opened inside the app (docs/watch-links.md). A link's address is the web one
 * (`https://concors.dev/watch/<id>`), but there is no web page behind it yet, so the app catches
 * the link wherever it shows one (a direct message, a chat's text, a paste into search) and opens
 * the chat itself, read only. Only links on concors.dev or on the app's own address are caught; a
 * link of the same shape on any other site is that site's, and opens in the browser as before.
 * Pure, so finding links and choosing where they open is tested without a window.
 */

/**
 * Opens a watch link by its id inside the app. Absent where the app cannot (the phone, the
 * standalone watch page); a link there opens in the browser as any other.
 */
export const WatchLinkOpenerContext = createContext<((id: string) => void) | null>(null);

/** Where watch links live: the web address the control plane gives them, and the app's own. */
const WATCH_LINK_ORIGINS = ["https://concors.dev", "https://www.concors.dev"];

/**
 * The link id of an address the app should open itself: a watch link on concors.dev or on
 * `appOrigin` (the window's own origin, which a relative `/watch/<id>` is on too); else null.
 */
export function caughtWatchLink(href: string, appOrigin: string): string | null {
  let origin: string;
  try {
    origin = new URL(href, appOrigin || undefined).origin;
  } catch {
    return null;
  }
  if (!WATCH_LINK_ORIGINS.includes(origin) && origin !== appOrigin) return null;
  return watchLinkId(href);
}

export type TextPart = { kind: "text"; text: string } | { kind: "watch"; url: string; id: string };

// An address in plain text ends at a space or a character that cannot be part of one.
const ADDRESS = /https?:\/\/[^\s<>"'`]+/gi;
// What closes a sentence around an address is not part of it ("see https://…/watch/abc.").
const TRAILING = /[.,;:!?)\]}]+$/;

/** Plain text split around the watch links in it; every other address stays text. */
export function splitWatchLinks(text: string, appOrigin: string): TextPart[] {
  const parts: TextPart[] = [];
  let rest = 0;
  for (const match of text.matchAll(ADDRESS)) {
    const url = match[0].replace(TRAILING, "");
    const id = caughtWatchLink(url, appOrigin);
    if (!id) continue;
    const start = match.index;
    if (start > rest) parts.push({ kind: "text", text: text.slice(rest, start) });
    parts.push({ kind: "watch", url, id });
    rest = start + url.length;
  }
  if (rest < text.length) parts.push({ kind: "text", text: text.slice(rest) });
  return parts;
}

/** A search query that is a watch link and nothing else, as a paste leaves it; its id or null. */
export function pastedWatchLink(query: string, appOrigin: string): string | null {
  const value = query.trim();
  // A paste is a whole address; a bare `/watch/<id>` is not one.
  if (!value || /\s/.test(value) || !/^https?:\/\//i.test(value)) return null;
  return caughtWatchLink(value, appOrigin);
}

/**
 * Where a watch link opens: beside the conversation it was clicked in, as a chat card's chat
 * does; anywhere else, on a page of its own in the window, with Close back to where it was.
 */
export type WatchLinkPlace = { kind: "conversation"; conversationId: string } | { kind: "page" };
export function watchLinkPlace(view: string, conversationId: string | null): WatchLinkPlace {
  return view === "messages" && conversationId
    ? { kind: "conversation", conversationId }
    : { kind: "page" };
}

/**
 * How to open the chat a link points at, once the link says which chat it is: with this person's
 * own access when they already have it (one of their machines, or the chat shared with them at
 * Watch or more), so they see it as they always do; through the link, read only, otherwise;
 * or wait while the lists of their machines and what is shared with them still load.
 */
export type WatchLinkWay = "normal" | "link" | "wait";
export function watchLinkWay(
  chat: { machineId: string; projectId: string; sessionId: string },
  shared: readonly Pick<SharedMachine, "machine" | "grants">[] | undefined,
  mine: readonly Pick<Machine, "id">[] | undefined,
): WatchLinkWay {
  if (mine?.some((machine) => machine.id === chat.machineId)) return "normal";
  const entry = shared?.find((item) => item.machine.id === chat.machineId);
  if (entry && sessionRole(entry.grants, chat.projectId, chat.sessionId)) return "normal";
  return shared === undefined || mine === undefined ? "wait" : "link";
}

/**
 * The chat a link points at, as a chat card in a message would be, so it opens the way a card's
 * does. The link does not carry its name; an empty name is filled in from the machine once shown.
 */
export function watchLinkCard(id: string, access: WatchLinkAccess): OpenDmCard {
  return {
    id: `watch:${id}`,
    access: "open",
    machineId: access.machine.id,
    projectId: access.link.projectId,
    sessionId: access.link.sessionId,
    name: "",
    status: "done",
    filesChanged: 0,
    updatedAt: new Date(0).toISOString(),
  };
}
