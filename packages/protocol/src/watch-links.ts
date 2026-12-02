/*
 * Watch links (docs/watch-links.md): a read-only link to one chat, off until its owner or a
 * workspace Admin turns it on in the Share dialog. The control plane keeps the links; whoever
 * opens one must be signed in and in the chat's team. It mints them a machine token with a
 * Watch grant on that chat and `link: <id>`, and the machine then lets that connection read the
 * chat and nothing else: no files, terminal, previews, changes or composer.
 */

/** The daemon understands `link` tokens: a connection that may only read one chat. */
export const WATCH_LINKS_CAPABILITY = "watch-links-v1";

/** Link ids: long and random, so a link names one chat and cannot be guessed. */
export const WATCH_LINK_ID = /^[A-Za-z0-9_-]{16,64}$/;

/** The link id in a watch link (`https://…/watch/<id>`, or `?watch=<id>`), or null. */
export function watchLinkId(href: string): string | null {
  // No URL class here: the protocol package runs without DOM or Node types.
  const query = /[?&]watch=([^&#]+)/.exec(href)?.[1];
  if (query && WATCH_LINK_ID.test(query)) return query;
  const path = /^(?:[a-z][a-z0-9+.-]*:\/\/[^/?#]*)?(\/[^?#]*)/i.exec(href)?.[1] ?? "";
  const match = /^\/watch\/([^/]+)\/?$/.exec(path);
  return match?.[1] && WATCH_LINK_ID.test(match[1]) ? match[1] : null;
}
