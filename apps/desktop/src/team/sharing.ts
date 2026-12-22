import { createContext, useContext } from "react";
import type { Sharing } from "./share-types";

export const SharingContext = createContext<Sharing | null>(null);
export const useSharing = () => useContext(SharingContext);

import type { HostShare } from "@concors/api-client";
export const HostSharesContext = createContext<{
  shares: HostShare[] | null | undefined;
  stop: (share: HostShare) => Promise<void>;
} | null>(null);

export function useAudience(machine: string | undefined, session: string | undefined) {
  const host = useContext(HostSharesContext);
  const sharing = useSharing();
  if (host && !host.shares) return host.shares;
  if (host)
    return host
      .shares!.filter((s) => s.machineId === machine && s.sessionId === session)
      .map((s) => ({
        id: s.id,
        label: (s.teamId === sharing?.teamId ? "" : s.teamName + " / ") + "#" + s.channelName,
        stop: () => host.stop(s),
      }));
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
        label: "#" + (sharing.channels.find((c) => c.id === s.roomId)?.name ?? "channel"),
        stop: () => sharing.stop(s),
      })) ?? []
  );
}
