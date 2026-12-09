import { discoveredPreviews } from "./discovered-previews";
import { useProcesses } from "./use-processes";

/** How many previews this machine is serving, for a count beside Artifacts. */
export function useRunningPreviewCount() {
  const { connection, snapshot } = useProcesses();
  if (!connection) return 0;
  const projects = new Set(connection.workspace?.projects.map((p) => p.id));
  // Only what this person's workspaces are serving; the rest of the machine is not counted.
  return discoveredPreviews(snapshot?.processes ?? [], connection).filter(
    (preview) => !!preview.process.projectId && projects.has(preview.process.projectId),
  ).length;
}
