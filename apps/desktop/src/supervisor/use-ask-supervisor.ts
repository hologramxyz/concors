import { useContext } from "react";
import type { AgentInfo, WorkspaceSnapshot } from "@concors/protocol";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { AgentDraftScopeContext, useAgentDraft } from "@/agents/draft";
import { useAgents } from "@/agents/context";
import { MAX_SUPERVISOR_REFERENCES, referenceLabel } from "./reference-text";
import { supervisorAgentName } from "./reference-context";
import { supervisorPane } from "./pane";
import { askDraft } from "./ask-question";

/**
 * Asking Supervisor about a session: its chat is mentioned in Supervisor's message, as an `@`
 * mention does, under whatever is drafted already, with the words quoted from it, if any, under
 * that. Nothing is sent: the person says the rest, and a request is still answered in the
 * session's own chat. Used beside the chat and on the Overview board, which then opens Supervisor.
 */
export function useAskSupervisor(workspace: WorkspaceSnapshot | null, connected: boolean) {
  const projects = [...(workspace?.projects ?? []), ...(workspace?.closedProjects ?? [])];
  const names = new Map(projects.map((project) => [project.id, project.name]));
  const agents = useAgents();
  const connection = useContext(TerminalConnectionContext);
  const pane = supervisorPane(workspace);
  const supervisorId = pane?.sessionId ?? null;
  const agent = agents.find((value) => value.id === supervisorId);
  const draft = useAgentDraft(
    useContext(AgentDraftScopeContext) ?? connection,
    supervisorId ?? "",
    workspace?.machineId,
  );
  const canAsk = !!agent?.threadId && connected && !draft.busy && !draft.uncertain;
  const ask = (worker: AgentInfo, quote?: string) => {
    const label = referenceLabel(supervisorAgentName(worker));
    const reference = {
      id: worker.id,
      kind: "Agent" as const,
      label,
      workspace: names.get(worker.projectId) ?? "",
    };
    draft.setReferences((refs) => [
      ...refs
        .filter((ref) => ref.kind !== reference.kind || ref.id !== reference.id)
        .slice(0, MAX_SUPERVISOR_REFERENCES - 1),
      reference,
    ]);
    draft.setDraft((text) => askDraft(text, label, quote));
  };
  // The phone app's native field has no textarea here; it is focused natively.
  const focusComposer = () => {
    const field = document.querySelector<HTMLTextAreaElement>(
      `[data-pane-id="${pane?.id}"] textarea[data-agent-composer]`,
    );
    field?.focus();
    return !!field;
  };
  return { ask, canAsk, focusComposer };
}
