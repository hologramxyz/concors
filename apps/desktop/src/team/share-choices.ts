import type { Sharing } from "./share-types";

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
