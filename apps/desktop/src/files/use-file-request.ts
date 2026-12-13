import { useCallback, useContext } from "react";
import { LARGE_FILES_CAPABILITY, type FileOperation } from "@concors/protocol";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import type { OpenFile } from "./context";

/** Whether this machine still serves the file's project, and a request bound to it. */
export function useFileRequest(file: OpenFile) {
  const connection = useContext(TerminalConnectionContext);
  const available =
    connection?.state.status === "ready" &&
    connection.workspace?.epoch === file.document.target.epoch &&
    connection.workspace.projects.some(
      (project) =>
        project.id === file.projectId &&
        (project.directory === file.directory ||
          (connection.state.status === "ready" &&
            connection.state.daemon.capabilities?.includes("folder-workspaces"))),
    ) &&
    !!connection.state.daemon.capabilities?.includes("project-files");
  const capabilities =
    connection?.state.status === "ready" ? (connection.state.daemon.capabilities ?? []) : [];
  const large = capabilities.includes(LARGE_FILES_CAPABILITY);
  const request = useCallback(
    async (operation: FileOperation) => {
      if (!connection || !available)
        throw new Error("Reconnect to this machine before saving. Your draft is kept.");
      // An older machine knows neither: it keeps its 1 MB limit and sends the file every time.
      let sent = operation;
      if (operation.kind === "read") {
        const { known, large: _, ...read } = operation;
        sent = large ? { ...read, large: true, ...(known ? { known } : {}) } : read;
      }
      return (await connection.requestFile(sent, crypto.randomUUID())).outcome;
    },
    [connection, available, large],
  );
  return { available, request, capabilities };
}
