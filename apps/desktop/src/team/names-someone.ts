import type { TeamView } from "@concors/api-client";

/**
 * Whether a message has an @ for anyone who can read it, as the server decides it. In a task's
 * thread, one that names nobody goes to the task's bot. Quoted text and an @ for no one don't count.
 */
export function namesSomeone(
  text: string,
  room: Pick<TeamView["rooms"][number], "visibility" | "people" | "bots">,
  view: {
    bots: Pick<TeamView["bots"][number], "id" | "name">[];
    members: Pick<TeamView["members"][number], "id" | "name">[];
  },
) {
  const handles = new Set(
    [
      ...text.replace(/^[ \t]*>.*$/gm, "").matchAll(/(?:^|\s)@((?:bot:)?[\p{L}\p{M}\p{N}_'-]+)/giu),
    ].map((m) => m[1]?.toLowerCase()),
  );
  if (!handles.size) return false;
  return (
    view.bots.some(
      (b) => room.bots.includes(b.id) && (handles.has(b.name) || handles.has("bot:" + b.name)),
    ) ||
    view.members.some(
      (m) =>
        (room.visibility === "public" || room.people.includes(m.id)) &&
        handles.has(m.name.trim().split(/\s+/)[0]?.toLowerCase()),
    )
  );
}
