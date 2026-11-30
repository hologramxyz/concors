/**
 * A trace of every change to the selected bot, kept to find out why the page once moved from a bot
 * to the original Supervisor by itself. Nothing in the code is known to do that, so each entry
 * says what asked for the change and from where, and a mount is logged too: a reload or a remount
 * of the app also starts from the original Supervisor. The newest 50 entries stay in this
 * window's local storage, under the key below, so they survive a reload; read them from the
 * console with `JSON.parse(localStorage.getItem("concors-bots-selection-log"))`.
 */
const KEY = "concors-bots-selection-log";

export function logBotSelection(from: string | null, to: string | null, reason: string): void {
  const entry = {
    at: new Date().toISOString(),
    from: from ?? "original",
    to: to ?? "original",
    reason,
    stack: new Error().stack?.split("\n").slice(2, 8).join("\n") ?? "",
  };
  console.warn("[bots] selection", entry);
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    const list = Array.isArray(saved) ? saved : [];
    localStorage.setItem(KEY, JSON.stringify([...list, entry].slice(-50)));
  } catch {
    // Storage can be unavailable; the console line is still there.
  }
}
