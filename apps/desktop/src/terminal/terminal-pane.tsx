import { useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  terminalProfileCli,
  type WorkspaceProject,
  type WorkspaceTab,
  type LayoutNode,
} from "@concors/protocol";
import { LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PaneVisibilityContext } from "@/components/compact-layout";
import { useViewedAgent } from "@/notifications/context";
import { useTabVisible } from "@/workspace/tab-visibility";
import { TerminalCliInstall } from "./cli-install";
import { BackgroundTerminalsContext } from "./background-terminals";
import { TerminalConnectionContext } from "./connection-context";
import { TerminalSurface } from "./terminal-surface";
import { useTerminalSessions } from "./use-terminal-sessions";

export function TerminalPane({
  project,
  tab,
  node,
  canEdit,
}: {
  project: WorkspaceProject;
  tab: WorkspaceTab;
  node: Extract<LayoutNode, { kind: "pane" }>;
  canEdit: boolean;
}) {
  const connection = useContext(TerminalConnectionContext);
  const background = useContext(BackgroundTerminalsContext);
  const session = useTerminalSessions().find((item) => item.id === node.sessionId);
  const recovering = session?.status === "interrupted";
  // A phone hears about its terminals before its projects, and starting one needs both.
  const loaded = useSyncExternalStore(
    useCallback(
      (listener: () => void) => connection?.subscribeWorkspace(listener) ?? (() => undefined),
      [connection],
    ),
    () => !!connection?.workspace,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const attempted = useRef<string | null>(null);
  // Lets the finished-turn sound stay quiet for the terminal being watched, as for chats.
  const tabVisible = useTabVisible();
  const paneVisible = useContext(PaneVisibilityContext);
  const visible = tabVisible && paneVisible;
  useViewedAgent(node.sessionId ?? "", visible && !!node.sessionId);
  const start = useCallback(
    async (recover = false) => {
      if (!connection?.workspace || busy) return;
      if (
        recover &&
        (connection.state.status !== "ready" ||
          !connection.state.daemon.capabilities?.includes("terminal-recovery"))
      ) {
        setError("Update this machine to reconnect this session.");
        return;
      }
      setBusy(true);
      setError(null);
      try {
        const result = await connection.requestTerminal(
          {
            kind: "start",
            ...(recover ? { recover: true } : {}),
            epoch: connection.workspace.epoch,
            projectId: project.id,
            tabId: tab.id,
            paneId: node.id,
            expectedVersion:
              connection.workspace.projects.find((item) => item.id === project.id)?.version ??
              project.version,
            expectedSessionId: node.sessionId,
            cols: 80,
            rows: 24,
          },
          crypto.randomUUID(),
        );
        if (result.outcome.status === "error") throw new Error(result.outcome.message);
      } catch (cause) {
        if (connection.state.status === "ready")
          setError(cause instanceof Error ? cause.message : "Could not start terminal");
      } finally {
        setBusy(false);
      }
    },
    [connection, busy, project.id, project.version, tab.id, node.id, node.sessionId],
  );
  useEffect(() => {
    const key = node.sessionId ?? "new";
    if (connection?.state.status !== "ready") attempted.current = null;
    if (
      busy ||
      (node.sessionId && !recovering) ||
      !canEdit ||
      connection?.state.status !== "ready" ||
      !loaded ||
      attempted.current === key
    )
      return;
    attempted.current = key;
    void start(recovering);
  }, [node.sessionId, recovering, canEdit, busy, loaded, connection?.state.status, start]);
  if (node.sessionId)
    return (
      <TerminalSurface
        key={node.sessionId}
        sessionId={node.sessionId}
        canEdit={canEdit}
        recovering={recovering}
        onRestart={() => {
          void start(recovering);
        }}
        restartBusy={busy}
        launchError={error}
      />
    );
  const cliId = node.terminalProfile
    ? terminalProfileCli(node.terminalProfile.command)
    : node.profile === "chat" || node.profile === "shell"
      ? undefined
      : node.profile;
  return (
    <div
      className="flex min-h-0 flex-1 items-center justify-center bg-[var(--terminal-background)]"
      aria-busy={!error}
    >
      {error ? (
        <div className="flex max-w-sm flex-col items-center gap-3 p-5 text-center">
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
          {cliId &&
            connection?.state.status === "ready" &&
            connection.state.daemon.capabilities?.includes("provider-settings") && (
              <TerminalCliInstall
                connection={connection}
                cliId={cliId}
                canEdit={canEdit}
                onInstalled={() => void start()}
              />
            )}
          <Button
            size="md"
            variant={cliId ? "outline" : "default"}
            disabled={!canEdit || busy}
            onClick={() => void start()}
          >
            {busy ? "Starting…" : "Retry terminal"}
          </Button>
          {/^Maximum of \d+ running terminals/.test(error) && background && (
            <Button size="md" variant="outline" onClick={background.manage}>
              Manage terminals
            </Button>
          )}
        </div>
      ) : (
        <span role="status" className="text-muted-foreground">
          <LoaderCircle className="size-ds-icon-sm animate-spin" aria-hidden="true" />
          <span className="sr-only">
            {canEdit ? "Starting terminal…" : "Waiting for terminal…"}
          </span>
        </span>
      )}
    </div>
  );
}
