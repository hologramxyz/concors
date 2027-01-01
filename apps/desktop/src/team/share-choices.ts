import type { ChatShare } from "@concors/api-client";
import type { Sharing } from "./share-types";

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
        !c.actionId &&
        (!c.roomId || c.roomId === roomId) &&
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
