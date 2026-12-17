import { useContext, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { FILE_CHANGES_CAPABILITY, type FileChange, type WorkspaceProject } from "@concors/protocol";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { changesByFolder } from "./paths";

const CHECK_EVERY_MS = 10_000;
interface Changes {
  key: string;
  repository: boolean;
  files: FileChange[];
  truncated: boolean;
}

/**
 * What git says changed, asked for while the panel is open. There is no watcher on the machine, so
 * this is also how the tree learns that an agent added or removed files: `onChanged` then reloads.
 */
export function useChanges(
  project: WorkspaceProject,
  open: boolean,
  generation: number,
  onChanged: () => void,
) {
  const connection = useContext(TerminalConnectionContext);
  const epoch = connection?.workspace?.epoch;
  const supported =
    connection?.state.status === "ready" &&
    !!connection.state.daemon.capabilities?.includes(FILE_CHANGES_CAPABILITY);
  const key = JSON.stringify([epoch, project.id, project.directory]);
  const [state, setState] = useState<Changes | null>(null);
  const latest = useRef<Changes | null>(null);
  const changed = useEffectEvent(onChanged);
  useEffect(() => {
    if (!open || !supported || !connection || !epoch) return;
    let stopped = false;
    let asking = false;
    const check = async () => {
      if (asking || document.hidden) return;
      asking = true;
      try {
        const { outcome } = await connection.requestFile(
          { kind: "changes", projectId: project.id, directory: project.directory, epoch, path: "" },
          crypto.randomUUID(),
        );
        if (stopped || outcome.status !== "changes") return;
        const next = {
          key,
          repository: outcome.repository,
          files: outcome.changes,
          truncated: outcome.truncated,
        };
        const previous = latest.current?.key === key ? latest.current : null;
        if (
          previous &&
          previous.repository === next.repository &&
          signature(previous.files) === signature(next.files)
        )
          return;
        latest.current = next;
        setState(next);
        // Only files coming or going change what the folders hold.
        if (previous && places(previous.files) !== places(next.files)) changed();
      } catch {
        /* The last answer stays; the workspace says when the machine is away. */
      } finally {
        asking = false;
      }
    };
    const run = () => void check();
    run();
    const timer = setInterval(run, CHECK_EVERY_MS);
    window.addEventListener("focus", run);
    return () => {
      stopped = true;
      clearInterval(timer);
      window.removeEventListener("focus", run);
    };
  }, [open, supported, connection, epoch, project.id, project.directory, key, generation]);

  const current = state?.key === key ? state : null;
  return useMemo(
    () => ({
      /** Null until the first answer, when there is going to be one. */
      repository: current ? current.repository : supported ? null : false,
      files: current?.files ?? [],
      truncated: current?.truncated ?? false,
      byPath: new Map(current?.files.map((file) => [file.path, file.change])),
      byFolder: changesByFolder(current?.files ?? []),
    }),
    [current, supported],
  );
}
export type ProjectChanges = ReturnType<typeof useChanges>;

const signature = (files: readonly FileChange[]) =>
  files.map((file) => `${file.change} ${file.path}`).join("\n");
const places = (files: readonly FileChange[]) =>
  files
    .filter((file) => file.change !== "modified")
    .map((file) => `${file.change} ${file.path}`)
    .sort()
    .join("\n");
