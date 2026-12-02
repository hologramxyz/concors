import { createContext, useContext } from "react";
import type { ApiUser, Organization } from "@concors/api-client";

/**
 * What sharing needs from the app around it: the cloud machine this window is connected to (its
 * control-plane id) and the signed-in person with their organizations. Null on this computer and
 * while signed out, where there is nothing to share: a local daemon only takes this computer.
 */
export interface ShareContextValue {
  machineId: string;
  user: Pick<ApiUser, "id" | "name" | "email">;
  organizations: readonly Organization[];
  activeOrganizationId: string | null;
  createTeam(name: string): Promise<void>;
}

export const ShareContext = createContext<ShareContextValue | null>(null);

export function useShareContext(): ShareContextValue | null {
  return useContext(ShareContext);
}

/** The team shares are made in: the active organization when it is a team, else the first team. */
export function shareTeam(context: ShareContextValue): Organization | null {
  const active = context.organizations.find((org) => org.id === context.activeOrganizationId);
  if (active && !active.isPersonal) return active;
  return context.organizations.find((org) => !org.isPersonal) ?? null;
}
