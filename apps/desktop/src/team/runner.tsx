import { useContext, useEffect } from "react";
import type { WorkspaceSnapshot } from "@concors/protocol";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { runOnce, runsHere } from "./actions";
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
  const { data } = useTeam();
  const connection = useContext(TerminalConnectionContext);
  const actions = data.data?.actions;
  useEffect(() => {
    for (const action of actions ?? [])
      if (runsHere(action, machine, workspace, connection))
        runOnce(action, machine, connection, () => data.refresh());
  }, [actions, machine, workspace, connection, data]);
  return null;
}
