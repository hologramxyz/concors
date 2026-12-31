import type { HostShare } from "@concors/api-client";
import { createContext, useContext } from "react";
import { channelLabel } from "./channel-label";
import type { Sharing } from "./share-types";

export const SharingContext = createContext<Sharing | null>(null);
export const useSharing = () => useContext(SharingContext);

export const HostSharesContext = createContext<{
  shares: HostShare[] | null | undefined;
  /** Absent where sharing cannot be managed, as on the phone: the audience is shown, not changed. */
  stop?: (share: HostShare) => Promise<void>;
} | null>(null);

export function useAudience(machine: string | undefined, session: string | undefined) {
  const host = useContext(HostSharesContext);
  const sharing = useSharing();
  if (host) {
    if (!host.shares) return host.shares;
    return host.shares
      .filter((s) => s.machineId === machine && s.sessionId === session)
      .map((s) => ({
        id: s.id,
        label:
          s.teamId === sharing?.teamId
            ? channelLabel(
                sharing.channels.find((c) => c.id === s.roomId) ?? { name: s.channelName },
              )
            : s.teamName + " / " + s.channelName,
        stop: host.stop && (() => host.stop?.(s) ?? Promise.resolve()),
      }));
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
      .map((s) => ({
        id: s.id,
        label: channelLabel(sharing.channels.find((c) => c.id === s.roomId) ?? { name: "channel" }),
        stop: () => sharing.stop(s),
      })) ?? []
  );
}
