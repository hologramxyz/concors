import type { HostShare, ShareAccess, ShareTo } from "@concors/api-client";
import { createContext, useContext } from "react";
import { channelLabel } from "./channel-label";
import type { ShareRecipient, Sharing } from "./share-types";

export const SharingContext = createContext<Sharing | null>(null);
export const useSharing = () => useContext(SharingContext);

export const HostSharesContext = createContext<{
  shares: HostShare[] | null | undefined;
  /** Absent where sharing cannot be managed, as on the phone: the audience is shown, not changed. */
  stop?: (share: HostShare) => Promise<void>;
  setAccess?: (share: HostShare, access: ShareAccess) => Promise<void>;
} | null>(null);

export interface Audience {
  id: string;
  label: string;
  access: ShareAccess;
  /** Absent for a channel in another team, which is only known by its label. */
  to?: ShareTo | undefined;
  recipient?: ShareRecipient | undefined;
  /** Absent where sharing cannot be managed, as on the phone. */
  stop?: (() => Promise<void>) | undefined;
  setAccess?: ((access: ShareAccess) => Promise<void>) | undefined;
}

function named(sharing: Sharing | null, to: ShareTo | undefined) {
  return to && to.kind !== "channel"
    ? sharing?.recipients?.find((r) => r.kind === to.kind && r.id === to.id)
    : undefined;
}

/** Everyone one of this person's chats is shared with: channels, people and bots alike. */
export function useAudience(
  machine: string | undefined,
  session: string | undefined,
): Audience[] | null | undefined {
  const host = useContext(HostSharesContext);
  const sharing = useSharing();
  if (host) {
    if (!host.shares) return host.shares;
    return host.shares
      .filter((s) => s.machineId === machine && s.sessionId === session)
      .map((s) => {
        const here = s.teamId === sharing?.teamId;
        // A private bot's share lives in the owner's Personal space, whatever team is open.
        const recipient = named(sharing, s.to);
        const change = host.setAccess;
        return {
          id: s.id,
          to: s.to,
          recipient,
          access: s.access ?? "read",
          label: recipient
            ? recipient.name
            : here
              ? channelLabel(
                  sharing.channels.find((c) => c.id === s.roomId) ?? { name: s.channelName },
                )
              : s.teamName + " / " + s.channelName,
          stop: host.stop && (() => host.stop?.(s) ?? Promise.resolve()),
          ...(change &&
            s.to &&
            s.to.kind !== "channel" && {
              setAccess: (access: ShareAccess) => change(s, access),
            }),
        };
      });
  }
  return (
    sharing?.shares
      .filter(
        (s) =>
          !s.revoked &&
          s.hostId === sharing.user &&
          s.machineId === machine &&
          s.sessionId === session,
      )
      .map((s) => {
        const recipient = named(sharing, s.to);
        const change = sharing.setAccess;
        return {
          id: s.id,
          to: s.to,
          recipient,
          access: s.access ?? "read",
          label:
            recipient?.name ??
            channelLabel(sharing.channels.find((c) => c.id === s.roomId) ?? { name: "channel" }),
          stop: () => sharing.stop(s),
          ...(change &&
            s.to &&
            s.to.kind !== "channel" && {
              setAccess: (access: ShareAccess) => change(s, access),
            }),
        };
      }) ?? []
  );
}
