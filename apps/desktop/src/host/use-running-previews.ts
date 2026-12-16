import { discoveredPreviews } from "./discovered-previews";
import { useProcesses } from "./use-processes";

/** The sidebar counts the same previews that Personal Artifacts shows before expanding the list. */
export function useRunningPreviews(enabled = true) {
  const { connection, snapshot, loading, refresh } = useProcesses(enabled);
  const all = connection
    ? discoveredPreviews(
        snapshot?.processes ?? [],
        connection,
        connection.workspace?.projects ?? [],
      )
    : [];
  return { connection, loading, refresh, all, personal: all.filter((preview) => preview.personal) };
}
