/**
 * Which shared chat a private fork came from, for the "Forked from" link in its header. It is a
 * convenience kept on this device only. The phone's webview has no localStorage, so there the
 * link lasts until the app is reopened.
 */
const remembered = new Map<string, string>();

export function rememberForkOrigin(key: string, shareId: string) {
  remembered.set(key, shareId);
  try {
    localStorage.setItem(key, shareId);
  } catch {
    /* Kept in memory. */
  }
}

export function forkOrigin(key: string) {
  const known = remembered.get(key);
  if (known) return known;
  try {
    return localStorage.getItem(key) ?? undefined;
  } catch {
    return undefined;
  }
}
