import { useContext } from "react";
import type { AgentInfo, AgentPending, WorkspaceSnapshot } from "@concors/protocol";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { AgentDraftScopeContext, useAgentDraft } from "@/agents/draft";
import { useAgents } from "@/agents/context";
import { useHomePath } from "@/workspace/home-path";
import { MAX_SUPERVISOR_REFERENCES, referenceLabel } from "./reference-text";
import { supervisorAgentName } from "./reference-context";
import { supervisorPane } from "./pane";
import { askQuestion } from "./ask-question";

/**
 * Asking Supervisor about a session's request: it drafts a question in Supervisor's message that
 * mentions the session, for the person to send. The answer is still given in the session's own
 * chat. Used beside the chat and on the Overview board, which then opens Supervisor to send it.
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
  const home = useHomePath();
  const ask = (worker: AgentInfo, pending: AgentPending) => {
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
    // The tool and its file in plain words ("Edit src/a.ts"), never the summary's separator.
    const workspaceRoot = projects.find((project) => project.id === worker.projectId)?.directory;
    const roots = workspaceRoot ? [worker.directory, workspaceRoot] : [worker.directory];
    const question = askQuestion(label, pending, roots, home);
    draft.setDraft((text) => (text.trim() ? `${text.trimEnd()}\n\n${question}` : question));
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
