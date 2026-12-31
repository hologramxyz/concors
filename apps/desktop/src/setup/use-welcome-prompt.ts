import type { DaemonConnection } from "@concors/daemon-client";
import type { WorkspaceSnapshot } from "@concors/protocol";
import { useMemo, useState } from "react";
import type { WelcomePrompt } from "@/agents/context";
import { mainPane } from "@/workspace/tab-title";
import { finishProjectWelcome } from "./store";

type Pending = Omit<WelcomePrompt, "sessionId" | "paneId"> & {
  transport: DaemonConnection;
  projectId: string;
  paneId?: string;
};

/** Project setup, the workspace snapshot and the agent can arrive in any order. */
export function useWelcomePrompt(
  transport: DaemonConnection | null,
  workspace: WorkspaceSnapshot | null,
) {
  const [pending, setPending] = useState<Pending | null>(null);
  const completeProject = (projectId: string, message: string, send = false) => {
    if (transport && message.trim()) {
      // Claim synchronously so a remount or Strict Mode replay cannot submit twice.
      let claimed = false;
      setPending({
        transport,
        projectId,
        message,
        send,
        claim: () => {
          if (claimed) return false;
          claimed = true;
          setPending(null);
          return true;
        },
      });
    }
    finishProjectWelcome();
  };

  const project =
    pending && pending.transport === transport
      ? workspace?.projects.find((item) => item.id === pending.projectId)
      : null;
  // Pin the destination before the agent starts. Never follow a tab switch or a replacement pane.
  const tab = project?.tabs[0];
  const pane = tab && mainPane(tab);
  if (pending && !pending.paneId && pane) setPending({ ...pending, paneId: pane.id });
  const paneId = pane?.profile === "chat" ? pane.id : null;
  const sessionId = pane?.sessionId ?? null;
  const welcomePrompt = useMemo(
    () =>
      pending && paneId && pending.paneId === paneId ? { ...pending, paneId, sessionId } : null,
    [pending, paneId, sessionId],
  );
  return { welcomePrompt, completeProject };
}
