import { useContext, useEffect, useState } from "react";
import { Check, Folder, FolderOpen, GitBranch, Plus } from "lucide-react";
import {
  RECENT_AGENT_FOLDERS_CAPABILITY,
  agentProviderName,
  folderName,
  type ProjectSetup,
  type RecentAgentFolder,
} from "@concors/protocol";
import type { DaemonConnection } from "@concors/daemon-client";
import { Button } from "@/components/ui/button";
import { shortAge } from "@/lib/format-date";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { StepFrame, WaitingForMachine } from "./frame";
import { Checkbox } from "@/components/ui/choice";

/** Third step: the first project, from folders an agent was already used in, or opened, cloned or new. */
export function ProjectStep({
  banner,
  onOpenFolder,
  onClone,
  onNewWorkspace,
  newWorkspaceBusy,
  onBack,
  onNext,
  onSkip,
}: {
  banner?: React.ReactNode;
  onOpenFolder: () => void;
  onClone: () => void;
  onNewWorkspace: () => void;
  newWorkspaceBusy: boolean;
  onBack: () => void;
  onNext: () => void;
  onSkip: () => void;
}) {
  const connection = useContext(TerminalConnectionContext);
  const ready = connection?.state.status === "ready" ? connection : null;
  const projects = ready?.workspace?.projects ?? [];
  const added = new Set(projects.map((project) => project.directory));
  const suggestions = useRecentFolders(ready).filter((folder) => !added.has(folder.directory));
  const [ticked, setChecked] = useState<ReadonlySet<string>>(() => new Set());
  const chosen = suggestions.filter((folder) => ticked.has(folder.directory));
  const adding = useAddFolders();
  const [now] = useState(() => Date.now());
  const primary = chosen.length
    ? {
        label: `Add ${chosen.length} ${chosen.length === 1 ? "project" : "projects"}`,
        busy: adding.busy,
        onClick: () => void adding.add(chosen.map((folder) => folder.directory)),
      }
    : {
        label: "Continue",
        disabled: adding.busy,
        onClick: onNext,
      };
  return (
    <StepFrame
      step={2}
      title={projects.length ? "Your projects" : "Add your first project"}
      description={
        suggestions.length
          ? "Choose any folders you want to add, or continue and add them later."
          : "Open a folder, clone a repository, or start a project later."
      }
      banner={banner}
      primary={primary}
      onBack={onBack}
      onSkip={onSkip}
    >
      {!ready ? (
        <WaitingForMachine />
      ) : (
        <div className="space-y-4">
          {(projects.length > 0 || suggestions.length > 0) && (
            <ul aria-label="Projects" className="overflow-hidden rounded-ds-lg bg-fill-control">
              {projects.map((project) => (
                <li key={project.id} className="flex items-center gap-ds-3 px-ds-4 py-ds-3">
                  <Check
                    className="size-ds-icon-md shrink-0 text-status-success-mark"
                    aria-hidden="true"
                  />
                  <Folder
                    className="size-ds-icon-sm shrink-0 text-fg-secondary"
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{project.name}</span>
                    <span className="block truncate font-mono text-xs text-muted-foreground">
                      {project.directory}
                    </span>
                  </span>
                  <span className="text-xs text-fg-secondary">Added</span>
                </li>
              ))}
              {suggestions.map((folder) => {
                const on = ticked.has(folder.directory);
                return (
                  <li key={folder.directory}>
                    <label className="flex cursor-pointer items-center gap-ds-3 px-ds-4 py-ds-3 hover:bg-muted/40">
                      <Checkbox
                        checked={on}
                        disabled={adding.busy}
                        onChange={() => {
                          const next = new Set(ticked);
                          if (on) next.delete(folder.directory);
                          else next.add(folder.directory);
                          setChecked(next);
                        }}
                      />
                      <Folder
                        className="size-ds-icon-sm shrink-0 text-fg-secondary"
                        aria-hidden="true"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold">
                          {folderName(folder.directory)}
                        </span>
                        <span className="block truncate font-mono text-xs text-muted-foreground">
                          {folder.directory}
                        </span>
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {agentProviderName(folder.provider)}, {shortAge(folder.updatedAt, now)} ago
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
          {adding.error && (
            <p role="alert" className="text-sm text-destructive">
              {adding.error}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="md" onClick={onOpenFolder}>
              <FolderOpen aria-hidden="true" />
              Open a folder
            </Button>
            <Button variant="outline" size="md" onClick={onClone}>
              <GitBranch aria-hidden="true" />
              Clone a repository
            </Button>
            <Button
              variant="outline"
              size="md"
              disabled={newWorkspaceBusy}
              onClick={onNewWorkspace}
            >
              <Plus aria-hidden="true" />
              New empty project
            </Button>
          </div>
        </div>
      )}
    </StepFrame>
  );
}

/** Folders the machine's agent CLIs were used in, when its daemon can say. */
function useRecentFolders(connection: DaemonConnection | null) {
  const [recent, setRecent] = useState<{
    connection: DaemonConnection;
    folders: RecentAgentFolder[];
  }>();
  const supported =
    connection?.state.status === "ready" &&
    !!connection.state.daemon.capabilities?.includes(RECENT_AGENT_FOLDERS_CAPABILITY);
  useEffect(() => {
    if (!connection || !supported) return;
    let current = true;
    void connection
      .requestProvider({ kind: "recent-folders" }, crypto.randomUUID())
      .then((result) => {
        if (current && result.outcome.status === "ok")
          setRecent({ connection, folders: result.outcome.folders ?? [] });
      })
      // Suggestions are a convenience: without them the step still offers every other way in.
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [connection, supported]);
  return supported && recent?.connection === connection ? recent.folders : [];
}

/** Opens folders as workspaces the way Open folder does, waiting until each is set up. */
function useAddFolders() {
  const connection = useContext(TerminalConnectionContext);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const add = async (directories: readonly string[]) => {
    const workspace = connection?.workspace;
    if (!connection || !workspace) return;
    setBusy(true);
    setError(null);
    const requests = directories.map((directory) => ({ directory, id: crypto.randomUUID() }));
    const ids = new Set<string>(requests.map(({ id }) => id));
    let stop: () => void = () => undefined;
    const settled = new Promise<ProjectSetup[]>((resolve) => {
      stop = connection.subscribeProjectSetups((setups) => {
        const ours = setups.filter((setup) => ids.has(setup.id));
        if (ours.length === ids.size && ours.every((setup) => setup.status !== "working")) {
          stop();
          resolve(ours);
        }
      });
    });
    try {
      for (const { directory, id } of requests) {
        const result = await connection.requestProject(
          { kind: "start", epoch: workspace.epoch, id, mode: "open", directory, repository: "" },
          crypto.randomUUID(),
        );
        if (result.outcome.status === "error") throw new Error(result.outcome.message);
      }
      const failed = (await settled).filter((setup) => setup.status !== "done");
      if (failed.length)
        setError(
          `Could not open ${failed.map((setup) => folderName(setup.directory)).join(", ")}.`,
        );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not add the projects");
    } finally {
      stop();
      setBusy(false);
    }
  };
  return { add, busy, error };
}
