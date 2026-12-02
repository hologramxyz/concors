import { createContext, useContext, useSyncExternalStore } from "react";
import type { DmCard, Organization } from "@concors/api-client";
import type { DmSnapshot, DmStore } from "./store";

/*
 * Direct messages for the signed-in person in their team. A solo person (no team) gets null, and
 * the app shows nothing of direct messages: single-player is unchanged.
 */

export interface DmContextValue {
  store: DmStore;
  team: Organization;
  me: { id: string; name: string };
  /** The cloud machine this window is connected to, whose chats can be posted as cards. */
  machineId: string | null;
  /** The conversation on screen, if any. */
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** Opens a card's chat: beside the conversation on a desktop, over it on a phone. */
  onOpenCard: (card: Extract<DmCard, { access: "open" }>) => void;
  /** The chat open beside the conversation (`cardKey`), whose cards show it is open. */
  openedCard?: string | null;
}

export const DmContext = createContext<DmContextValue | null>(null);

export function useDirectMessages(): DmContextValue | null {
  return useContext(DmContext);
}

const EMPTY: DmSnapshot = { loaded: false, conversations: [], threads: new Map(), error: null };
const noop = () => () => undefined;

export function useDmSnapshot(): DmSnapshot {
  const context = useDirectMessages();
  return useSyncExternalStore(
    context?.store.subscribe ?? noop,
    context?.store.getSnapshot ?? (() => EMPTY),
  );
}

/** The team direct messages are in: the active organization when it is a team, else the first. */
export function dmTeam(
  organizations: readonly Organization[],
  activeOrganizationId: string | null | undefined,
): Organization | null {
  const active = organizations.find((org) => org.id === activeOrganizationId);
  if (active && !active.isPersonal) return active;
  return organizations.find((org) => !org.isPersonal) ?? null;
}
