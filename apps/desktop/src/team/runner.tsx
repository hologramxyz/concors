import { useContext, useEffect } from "react";
import type { WorkspaceSnapshot } from "@concors/protocol";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { needsConfirmation, resumeActions, runOnce, runsHere } from "./actions";
import { resumeSessionCompletions } from "./session-completions";
import { api } from "@/auth/api";
import { useTeam } from "./state";
import { watchControl } from "./devin-control";

/**
 * Picks up what this person's bots asked of this machine, wherever they are in the app, as long
 * as it is open and connected. Mounted once beside the team state.
 */
export function TeamActionRunner({
  machine,
  workspace,
  background = false,
}: {
  machine: string;
  workspace: WorkspaceSnapshot | null;
  /** A machine connected beside the one the person has open. */
  background?: boolean;
}) {
  const { data, user, team, solo, soloData, home } = useTeam();
  const connection = useContext(TerminalConnectionContext);
  const teamId = team?.id;
  const personalId = solo?.id;
  useEffect(() => {
    if (user) return resumeActions(user);
  }, [user]);
  useEffect(() => {
    if (user && connection) return resumeSessionCompletions(user, machine, connection);
  }, [user, machine, connection]);
  useEffect(() => {
    if (user && connection && (teamId || personalId))
      return connection.useTaskBoards(user, { teamId, personalId }, (id, input) =>
        api.teamKanban(id, input),
      );
  }, [user, teamId, personalId, connection]);
  const control = !!home.data?.devinControl;
  useEffect(() => {
    if (user && machine && connection && control)
      return watchControl(user, machine, connection, !background);
  }, [user, machine, connection, control, background]);
  usePendingActions(data, machine, workspace);
  usePendingActions(soloData, machine, workspace);
  return null;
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
}
