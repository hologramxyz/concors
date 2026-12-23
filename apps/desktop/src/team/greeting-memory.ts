// Fallback for machine bots, external connections and older servers without DM introductions.
// Only store an identifier. Never copy a bot's instructions or transcript into browser storage.
function key(id: string) {
  return "concors:bot-intro:" + id;
}
export function rememberGreeting(id: string) {
  try {
    localStorage.setItem(key(id), "1");
  } catch {
    /* A restricted webview can still show the intro. */
  }
}
export function createdHere(id: string) {
  try {
    return localStorage.getItem(key(id)) === "1";
  } catch {
    return false;
  }
}
