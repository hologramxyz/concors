import { useContext } from "react";
import { knownWorkspace } from "@/files/context";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { canSteerWorkspace, useTeamAccess } from "@/team/access";

/**
 * The workspaces this person may start a chat in, on the machine this window is connected to: the
 * ones they can steer. The machine refuses anything else anyway; this only hides what it would.
 */
export function useStartPlaces() {
  const connection = useContext(TerminalConnectionContext);
  const access = useTeamAccess();
  const projects = knownWorkspace(connection)?.projects ?? [];
  return projects.filter((p) => canSteerWorkspace(access, p.id));
}
