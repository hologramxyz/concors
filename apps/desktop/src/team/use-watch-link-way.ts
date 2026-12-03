import type { WatchLinkAccess } from "@concors/api-client";
import { useMachineList, useSharedMachines } from "@/machines/use-machines";
import { watchLinkWay, type WatchLinkWay } from "./open-watch-link";

/*
 * A watch link opened inside the app, for someone who may already see that chat: their machines
 * and what is shared with them decide (`watchLinkWay`), as the lists arrive.
 */

/** Asks, for the chat a link points at, whether this person sees it with their own access. */
export function useWatchLinkWay(
  organizationId: string | undefined,
): (access: WatchLinkAccess) => WatchLinkWay {
  const shared = useSharedMachines(true);
  const mine = useMachineList(organizationId, true);
  // A list that failed to load counts as empty: the link still opens, read only.
  const sharedList = shared.data ?? (shared.error ? [] : undefined);
  const mineList = mine.data ?? (mine.error ? [] : undefined);
  return (access) =>
    watchLinkWay(
      {
        machineId: access.machine.id,
        projectId: access.link.projectId,
        sessionId: access.link.sessionId,
      },
      sharedList,
      mineList,
    );
}
