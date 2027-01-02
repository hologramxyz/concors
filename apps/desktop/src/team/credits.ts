import type { TeamView } from "@concors/api-client";

// Keep sub-cent charges visible and never round an insufficient balance up to the minimum.
const dollars = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 6,
});
export const money = (micros: number) => dollars.format(micros / 1_000_000);

// Keep the preview and submission in sync, including quoted text and names
// shared with a teammate. The server still enforces the actual reservation.
export function addressedBots(
  text: string,
  room: Pick<TeamView["rooms"][number], "kind" | "visibility" | "people" | "bots">,
  view: {
    bots: Pick<TeamView["bots"][number], "id" | "name" | "externalProvider">[];
    members: TeamView["members"];
  },
) {
  if (!room.bots.length) return 0;
  if (room.kind === "dm")
    return view.bots.find((b) => b.id === room.bots[0])?.externalProvider ? 0 : 1;
  if (!text.includes("@")) return 0;
  const handles = new Set(
    [
      ...text.replace(/^[ \t]*>.*$/gm, "").matchAll(/(?:^|\s)@((?:bot:)?[\p{L}\p{M}\p{N}_'-]+)/giu),
    ].map((m) => m[1]?.toLowerCase()),
  );
  return view.bots.filter(
    (b) =>
      room.bots.includes(b.id) &&
      // A connected bot answers on its owner's account at its provider: nothing to hold.
      !b.externalProvider &&
      (handles.has("bot:" + b.name) ||
        (handles.has(b.name) &&
          !view.members.some(
            (m) =>
              (room.visibility === "public" || room.people.includes(m.id)) &&
              m.name.trim().split(/\s+/)[0]?.toLowerCase() === b.name,
          ))),
  ).length;
}
