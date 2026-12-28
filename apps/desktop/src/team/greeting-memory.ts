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

// A bot made here opens its own conversation once: the dialog marks its new DM, and the
// conversation starts the bot's first turn when it opens (see `kickoffTeamBot`). Only the room ID.
const kickoffKey = (room: string) => "concors:bot-kickoff:" + room;
export function awaitKickoff(room: string) {
  try {
    localStorage.setItem(kickoffKey(room), "1");
  } catch {
    /* Without storage the bot waits for the first message, as before. */
  }
}
/** Whether this room's bot should start now; true once. */
export function takeKickoff(room: string) {
  try {
    if (localStorage.getItem(kickoffKey(room)) !== "1") return false;
    localStorage.removeItem(kickoffKey(room));
    return true;
  } catch {
    return false;
  }
}
