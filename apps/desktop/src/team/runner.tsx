import { useContext, useEffect } from "react";
import type { WorkspaceSnapshot } from "@concors/protocol";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { needsConfirmation, resumeActions, runOnce, runsHere } from "./actions";
import { api } from "@/auth/api";
import { useTeam } from "./state";

/**
 * Picks up what this person's bots asked of this machine, wherever they are in the app, as long
 * as it is open and connected. Mounted once beside the team state.
 */
export function TeamActionRunner({
  machine,
  workspace,
}: {
  machine: string;
  workspace: WorkspaceSnapshot | null;
}) {
  const { data, user, team, soloData } = useTeam();
  const connection = useContext(TerminalConnectionContext);
  const id = team?.id;
  useEffect(() => {
    if (user) return resumeActions(user);
  }, [user]);
  useEffect(() => {
    if (user && id && connection)
      return connection.useTeamBoard(user, id, (input) => api.teamKanban(id, input));
  }, [user, id, connection]);
  usePendingActions(data, machine, workspace);
  usePendingActions(soloData, machine, workspace);
}

function usePendingActions(
  data: ReturnType<typeof useTeam>["data"],
  machine: string,
  workspace: WorkspaceSnapshot | null,
) {
  const connection = useContext(TerminalConnectionContext);
  const actions = data.data?.actions;
  useEffect(() => {
    for (const action of actions ?? [])
      if (!needsConfirmation(action) && runsHere(action, machine, workspace, connection))
        runOnce(action, machine, connection, () => data.refresh());
  }, [actions, machine, workspace, connection, data]);
  return null;
}
