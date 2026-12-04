import { useContext, useEffect, useState } from "react";
import { SUPERVISOR_CAPABILITY, type AgentInfo, type WorkspaceSnapshot } from "@concors/protocol";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { useAgents } from "@/agents/context";
import { AgentDraftScopeContext, useAgentDraft } from "@/agents/draft";
import { askDraft } from "./ask-question";
import { supervisorPane } from "./pane";
import { supervisorAgentName } from "./reference-context";
import { MAX_SUPERVISOR_REFERENCES, referenceLabel } from "./reference-text";

/**
 * The Supervisor's one conversation: opened on the daemon once the machine is connected, and the
 * means to ask it about a chat from anywhere on the page, by filling its composer with a mention of
 * that chat. Nothing is sent: the person says the rest.
 */
export function useSupervisor(workspace: WorkspaceSnapshot | null, connected: boolean) {
  const connection = useContext(TerminalConnectionContext);
  const agents = useAgents();
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const supported =
    connection?.state.status === "ready" &&
    !!connection.state.daemon.capabilities?.includes(SUPERVISOR_CAPABILITY);
  useEffect(() => {
    if (!connection || !connected || !supported) return;
    let current = true;
    void connection
      .requestSupervisor({ kind: "open" }, crypto.randomUUID())
      .then((result) => {
        if (!current) return;
        if (result.outcome.status === "error") throw new Error(result.outcome.message);
        setError(null);
      })
      .catch((cause: unknown) => {
        if (current) setError(cause instanceof Error ? cause.message : "Could not open Supervisor");
      });
    return () => {
      current = false;
    };
  }, [connection, connected, supported, retry]);
  const pane = supervisorPane(workspace);
  const supervisorId = pane?.sessionId ?? null;
  const agent = agents.find((value) => value.id === supervisorId);
  const draft = useAgentDraft(
    useContext(AgentDraftScopeContext) ?? connection,
    supervisorId ?? "",
    workspace?.machineId,
  );
  const names = new Map(
    [...(workspace?.projects ?? []), ...(workspace?.closedProjects ?? [])].map((project) => [
      project.id,
      project.name,
    ]),
  );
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
  const focusComposer = () =>
    document
      .querySelector<HTMLTextAreaElement>(
        `[data-pane-id="${pane?.id}"] textarea[data-agent-composer]`,
      )
      ?.focus();
  return {
    error,
    retry: () => setRetry((n) => n + 1),
    supported,
    agent,
    supervisorId,
    paneId: pane?.id ?? null,
    working: agent?.status === "working" || agent?.status === "starting",
    canAsk: !!agent?.threadId && connected && !draft.busy && !draft.uncertain,
    ask,
    setDraft: draft.setDraft,
    focusComposer,
  };
}

export type SupervisorSession = ReturnType<typeof useSupervisor>;
