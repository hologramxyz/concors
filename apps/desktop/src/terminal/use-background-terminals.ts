import { DisconnectedError } from "@concors/daemon-client";
import { useCallback, useState } from "react";
import {
  nextWorkspaceTabName,
  TERMINAL_BIND_NEW_TAB_CAPABILITY,
  type TerminalInfo,
  type WorkspaceOperation,
} from "@concors/protocol";
import type { DaemonConnectionHandle } from "@/daemon/use-daemon-connection";
import {
  closingNames,
  closingTerminals,
  isIdleShell,
  terminalActivity,
  type BackgroundTerminalActions,
} from "./background-terminals";
import { closedTerminalName, rememberClosedNames } from "./closed-names";

interface Closing {
  terminals: TerminalInfo[];
  names: Map<string, string>;
}

/**
 * Terminals keep running when their tab closes. This tells the user when that leaves something
 * running, stops a shell that was only waiting at a prompt, and brings a background terminal back
 * into a new tab of its workspace.
 */
export function useBackgroundTerminals(
  connection: Pick<DaemonConnectionHandle, "transport" | "workspace" | "execute">,
  {
    onReopen,
    onError,
  }: {
    /** Called before a terminal reopens, to show the workspace it reopens in. */
    onReopen: () => void;
    onError: (cause: unknown, fallback: string) => void;
  },
) {
  const [closed, setClosed] = useState<TerminalInfo | null>(null);
  const [managing, setManaging] = useState(false);
  // Stable, so the notice's timer is not restarted on every render.
  const dismissClosed = useCallback(() => setClosed(null), []);
  const transport = connection.transport;
  const request = async (
    operation: Parameters<NonNullable<typeof transport>["requestTerminal"]>[0],
  ) => {
    if (!transport) throw new DisconnectedError("Not connected");
    const result = await transport.requestTerminal(operation, crypto.randomUUID());
    if (result.outcome.status === "error") throw new Error(result.outcome.message);
  };
  const fail = (fallback: string) => (cause: unknown) => onError(cause, fallback);
  const stop = (terminal: TerminalInfo) => {
    setClosed((current) => (current?.id === terminal.id ? null : current));
    void request({ kind: "stop", sessionId: terminal.id }).catch(fail("Could not stop terminal"));
  };
  const reopen = (terminal: TerminalInfo) => {
    setClosed((current) => (current?.id === terminal.id ? null : current));
    const project = connection.workspace?.projects.find((item) => item.id === terminal.projectId);
    if (!project) return;
    onReopen();
    const tabId = crypto.randomUUID();
    const paneId = crypto.randomUUID();
    // It comes back under the name its tab had when it closed.
    const name = closedTerminalName(terminal.id) ?? nextWorkspaceTabName(project.tabs);
    void (async () => {
      if (
        transport?.state.status === "ready" &&
        transport.state.daemon.capabilities?.includes(TERMINAL_BIND_NEW_TAB_CAPABILITY)
      ) {
        await request({
          kind: "bind",
          projectId: project.id,
          tabId,
          paneId,
          expectedVersion: project.version,
          sessionId: terminal.id,
          newTab: { name },
        });
        return;
      }
      // Older daemons bind into an existing empty pane. A chat pane waits for a choice instead of
      // starting a session of its own, so it is still free when the terminal is bound into it.
      await connection.execute({
        kind: "tab.create",
        projectId: project.id,
        expectedVersion: project.version,
        tabId,
        paneId,
        name,
        profile: "chat",
      });
      const version = transport?.workspace?.projects.find(
        (item) => item.id === project.id,
      )?.version;
      try {
        await request({
          kind: "bind",
          projectId: project.id,
          tabId,
          paneId,
          expectedVersion: version ?? project.version + 1,
          sessionId: terminal.id,
        });
      } catch (cause) {
        const current = transport?.workspace?.projects.find((item) => item.id === project.id);
        if (current)
          await connection.execute({
            kind: "tab.close",
            projectId: project.id,
            expectedVersion: current.version,
            tabId,
          });
        throw cause;
      }
    })().catch(fail("Could not reopen terminal"));
  };
  const actions: BackgroundTerminalActions = { reopen, stop, manage: () => setManaging(true) };
  return {
    actions,
    /** The terminal the last close left running, for its notice. */
    closed,
    dismissClosed,
    managing,
    setManaging,
    /** The running terminals an operation is about to close, and their names, read before it runs. */
    closing: (operation: WorkspaceOperation): Closing => {
      if (operation.kind !== "tab.close" && operation.kind !== "pane.close")
        return { terminals: [], names: new Map() };
      const tab = connection.workspace?.projects
        .find((project) => project.id === operation.projectId)
        ?.tabs.find((item) => item.id === operation.tabId);
      const paneId = operation.kind === "pane.close" ? operation.paneId : undefined;
      return {
        terminals: closingTerminals(tab, transport?.terminals ?? [], paneId),
        names: closingNames(tab, paneId),
      };
    },
    /**
     * After the close: idle shells stop, anything still running keeps its name and gets a notice.
     */
    afterClose: ({ terminals, names }: Closing) => {
      rememberClosedNames(
        new Map([...names].filter(([id]) => terminals.some((terminal) => terminal.id === id))),
      );
      for (const terminal of terminals)
        if (terminalActivity(terminal)) setClosed(terminal);
        else if (isIdleShell(terminal)) stop(terminal);
    },
  };
}
