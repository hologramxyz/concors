import type { ChatShare, TeamView } from "@concors/api-client";
import type { ShareRecipient, Sharing } from "./share-types";

export function stateLabel(status: string) {
  return status === "needs_input"
    ? "Needs input"
    : status.charAt(0).toUpperCase() + status.slice(1);
}

export function isLive(status: string) {
  return status === "working" || status === "starting" || status === "needs_input";
}

export function channelChoices(sharing: Sharing, roomId: string) {
  const visible = sharing.shares.filter(
    (s) => s.roomId === roomId && s.hostId === sharing.user && !s.revoked,
  );
  return sharing.chats
    .filter(
      (c) =>
        // The channel that asked a bot for the chat already holds it, on the bot's request.
        !c.roomOnly &&
        !(c.actionId && c.roomId === roomId) &&
        !visible.some((s) => s.machineId === c.machineId && s.sessionId === c.sessionId),
    )
    .sort((a, b) => Number(isLive(b.status)) - Number(isLive(a.status)));
}

/** Chats other people gave this person, with read or steer access. A chat posted to a
 * channel stays in that channel: only a chat given to the person by name belongs here. */
export function sharedWithMe(shares: readonly ChatShare[], user: string) {
  return shares.filter(
    (s) => !s.revoked && s.hostId !== user && s.to?.kind === "person" && s.to.id === user,
  );
}

/** The coding agent sees who is speaking, since the chat's owner is no longer the only voice. */
export function steerText(name: string | undefined, text: string) {
  return (name ?? "A teammate") + " (shared chat): " + text;
}

/** Who a chat can be given to: teammates, the team's bots, then the person's own private bots.
 * A private bot carries its Personal space, so the chat and its access never leave it. */
export function shareRecipients(
  view: Pick<TeamView, "members" | "bots"> | null | undefined,
  personal: { id: string; bots: TeamView["bots"] } | null | undefined | "",
  user: string,
): ShareRecipient[] {
  const bot = (b: TeamView["bots"][number]) => ({
    kind: "bot" as const,
    id: b.id,
    name: b.name,
    appearance: b.appearance,
    // Devin and Grok read a chat through their own service, which cannot follow one yet.
    ...(b.externalProvider && { unavailable: "Not available yet" }),
  });
  const team = (view?.bots ?? []).filter((b) => b.canDm);
  return [
    ...(view?.members ?? [])
      .filter((m) => m.id !== user)
      .map((m) => ({ kind: "person" as const, id: m.id, name: m.name, image: m.image })),
    ...team.map(bot),
    ...(personal
      ? personal.bots
          .filter((b) => b.canDm && !team.some((x) => x.id === b.id))
          .map((b) => ({ ...bot(b), team: personal.id }))
      : []),
  ];
}
