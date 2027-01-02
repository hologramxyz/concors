import { useFleet } from "@/machines/fleet-context";
import { useAudience, useSharing, type Audience } from "./sharing";

export function audienceSummary(shared: readonly Audience[]) {
  const first = shared[0];
  if (!first) return "Only you";
  if (shared.length > 1) return "Shared with " + shared.length;
  return (first.to && first.to.kind !== "channel" ? "Shared with " : "Shared in ") + first.label;
}

/** What a chat's access control shows, and whether it has anything to open. */
export function useChatAccess(sessionId: string | undefined, machine: string | undefined) {
  const sharing = useSharing();
  const focused = useFleet()?.focused;
  const machineId = machine ?? focused;
  const shared = useAudience(machineId, sessionId);
  const chat = sharing?.chats.find((c) => c.machineId === machineId && c.sessionId === sessionId);
  const canShare =
    !!chat &&
    !!sharing &&
    (chat.roomOnly
      ? sharing.channels.some((c) => c.id === chat.roomId)
      : sharing.channels.length > 0 || !!sharing.recipients?.length);
  return { sharing, machineId, shared, chat, canShare, first: shared?.[0] };
}

/**
 * The row a menu shows for a chat's access where the header has no room for its button, or nothing
 * where the chat has none to open. The row opens a `ChatVisibility` given `surface`.
 */
export function useChatAccessRow(
  sessionId: string | undefined,
): { label: string; shared: boolean } | undefined {
  const { machineId, shared, canShare, first } = useChatAccess(sessionId, undefined);
  if (!machineId || !shared || !(first || canShare)) return undefined;
  return first
    ? { label: audienceSummary(shared), shared: true }
    : { label: "Share", shared: false };
}
