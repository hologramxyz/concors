import { useEffect, useMemo, type ReactNode } from "react";
import type { Organization } from "@concors/api-client";
import { api } from "@/auth/api";
import { DmStore } from "./store";
import { DmContext, dmTeam, type DmContextValue } from "./use-direct-messages";
import { useDmAlerts } from "./use-dm-alerts";

/** Polls the team's direct messages for the signed-in person, while they are in a team. */
export function DirectMessagesProvider({
  account,
  machineId,
  selectedId,
  onSelect,
  onOpenCard,
  openedCard = null,
  alerts = true,
  children,
}: {
  account: {
    user: { id: string; name: string };
    organizations: readonly Organization[];
    activeOrganizationId: string | null | undefined;
  } | null;
  /**
   * Sounds and desktop notifications for new messages. The phone gets a push instead (and
   * nothing while it is open, as with agent alerts), so its shell turns these off.
   */
  alerts?: boolean;
} & Omit<DmContextValue, "store" | "team" | "me"> & { children: ReactNode }) {
  const team = account ? dmTeam(account.organizations, account.activeOrganizationId) : null;
  const userId = account?.user.id;
  const store = useMemo(
    () => (team && userId ? new DmStore(api, team.id) : null),
    // A new store per person and team; nothing of one leaks into the other.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [team?.id, userId],
  );
  useEffect(() => {
    if (!store) return;
    store.start();
    return () => store.stop();
  }, [store]);
  useDmAlerts({ store, userId, selectedId, onSelect, enabled: alerts });
  const value = useMemo(
    () =>
      store && team && account
        ? {
            store,
            team,
            me: { id: account.user.id, name: account.user.name },
            machineId,
            selectedId,
            onSelect,
            onOpenCard,
            openedCard,
          }
        : null,
    [store, team, account, machineId, selectedId, onSelect, onOpenCard, openedCard],
  );
  return <DmContext value={value}>{children}</DmContext>;
}
