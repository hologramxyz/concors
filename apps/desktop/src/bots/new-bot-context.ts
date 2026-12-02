import { createContext, useContext } from "react";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { isMachineOwner, useTeamAccess } from "@/team/access";
import { botsSupported } from "./use-bots";

/** Opens New bot for a workspace; null outside the shell that holds the dialog. */
export const NewBotContext = createContext<((projectId: string) => void) | null>(null);

/**
 * The opener for a workspace's New bot, for its "+" menus; undefined when the machine cannot make
 * bots, or this person is not the machine's owner (bots run on the owner's login), so those menus
 * leave the item out rather than offer something that fails.
 */
export function useNewBot(): (projectId: string) => (() => void) | undefined {
  const open = useContext(NewBotContext);
  const connection = useContext(TerminalConnectionContext);
  const owner = isMachineOwner(useTeamAccess());
  const supported = botsSupported(connection) && owner;
  return (projectId) => (open && supported ? () => open(projectId) : undefined);
}
