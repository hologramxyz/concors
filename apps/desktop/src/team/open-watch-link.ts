import { createContext } from "react";
import { watchLinkId } from "@concors/protocol";

/*
 * Watch links opened inside the app (docs/watch-links.md). A link's address is the web one
 * (`https://concors.dev/watch/<id>`), but there is no web page behind it yet, so the app catches
 * the link wherever it shows one (a direct message, a chat's text, a paste into search) and opens
 * the chat itself, read only. Pure, so finding links and choosing where they open is tested
 * without a window.
 */

/**
 * Opens a watch link by its id inside the app. Absent where the app cannot (the phone, the
 * standalone watch page); a link there opens in the browser as any other.
 */
export const WatchLinkOpenerContext = createContext<((id: string) => void) | null>(null);

export type TextPart = { kind: "text"; text: string } | { kind: "watch"; url: string; id: string };

// An address in plain text ends at a space or a character that cannot be part of one.
const ADDRESS = /https?:\/\/[^\s<>"'`]+/gi;
// What closes a sentence around an address is not part of it ("see https://…/watch/abc.").
const TRAILING = /[.,;:!?)\]}]+$/;

/** Plain text split around the watch links in it; every other address stays text. */
export function splitWatchLinks(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let rest = 0;
  for (const match of text.matchAll(ADDRESS)) {
    const url = match[0].replace(TRAILING, "");
    const id = watchLinkId(url);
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
export function pastedWatchLink(query: string): string | null {
  const value = query.trim();
  if (!value || /\s/.test(value)) return null;
  return watchLinkId(value);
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
