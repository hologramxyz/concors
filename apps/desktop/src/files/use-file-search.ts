import { useContext, useEffect, useState } from "react";
import { FILE_SEARCH_CAPABILITY, type FileResult, type WorkspaceProject } from "@concors/protocol";
import { TerminalConnectionContext } from "@/terminal/connection-context";

type Found = Extract<FileResult["outcome"], { status: "found" }>;
const TYPING_PAUSE_MS = 60;

/** Files anywhere below `folder` whose name or path has these letters, from the machine. */
export function useFileSearch(
  project: WorkspaceProject,
  folder: string,
  query: string,
  hidden: boolean,
  generation: number,
) {
  const connection = useContext(TerminalConnectionContext);
  const epoch = connection?.workspace?.epoch;
  const available =
    connection?.state.status === "ready" &&
    !!connection.state.daemon.capabilities?.includes(FILE_SEARCH_CAPABILITY);
  const wanted = query.trim().slice(0, 256);
  const key = JSON.stringify([folder, wanted, hidden]);
  const [state, setState] = useState<{
    key: string;
    found: Found | null;
    error: string | null;
  } | null>(null);
  useEffect(() => {
    if (!wanted || !available || !connection || !epoch) return;
    let stopped = false;
    const settle = (found: Found | null, error: string | null) => {
      if (!stopped) setState({ key, found, error });
    };
    const timer = setTimeout(() => {
      connection
        .requestFile(
          {
            kind: "search",
            projectId: project.id,
            directory: project.directory,
            epoch,
            path: folder,
            query: wanted,
            hidden,
          },
          crypto.randomUUID(),
        )
        .then(
          ({ outcome }) =>
            outcome.status === "found"
              ? settle(outcome, null)
              : settle(null, "message" in outcome ? outcome.message : "Could not search."),
          (cause: unknown) =>
            settle(null, cause instanceof Error ? cause.message : "Could not search."),
        );
    }, TYPING_PAUSE_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [wanted, available, connection, epoch, project, folder, hidden, key, generation]);
  return {
    /** The last answer stays up while the next letter is looked for, so the list never blinks. */
    found: wanted ? (state?.found ?? null) : null,
    error: wanted && state?.key === key ? state.error : null,
    pending: !!wanted && state?.key !== key,
  };
}
