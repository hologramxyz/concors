import {
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import type { WorkspaceProject } from "@concors/protocol";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { useFileSidebar } from "./sidebar-state";
import { FileDocument } from "./document";
import { locateFileTarget } from "./locate";
import { resolveFileLink, workspaceFileLink, type FileLocation } from "./links";
import {
  FilesContext,
  FileLinkContext,
  ProjectRootsContext,
  FileLinkTargetContext,
  fileScope,
  useFiles,
  type OpenFile,
} from "./context";
import { useFilePrompts } from "./prompts";
import { CompactLayoutContext } from "@/components/compact-layout";
import { DirectoryCache } from "./directory-cache";
export function FilesProvider({
  children,
  beforeLeaveRef,
  leaveLabel = "sign out",
  commitOpen = (open) => open(),
}: {
  children: ReactNode;
  beforeLeaveRef: RefObject<(() => boolean | Promise<boolean>) | null>;
  leaveLabel?: string;
  commitOpen?: (open: () => void) => void;
}) {
  const prompts = useFilePrompts();
  const compact = useContext(CompactLayoutContext);
  const sidebar = useFileSidebar();
  const connection = useContext(TerminalConnectionContext);
  // Never share listings between connections/accounts or persist filenames on disk.
  const directories = useMemo(
    () =>
      new DirectoryCache({
        requestFile: (...args) => {
          if (!connection || connection.state.status !== "ready")
            return Promise.reject(new Error("Reconnect to browse files."));
          return connection.requestFile(...args);
        },
      }),
    [connection],
  );
  useEffect(() => {
    const off = connection?.subscribe((state) => {
      if (state.status !== "ready") directories.invalidate();
    });
    return () => {
      off?.();
      directories.invalidate();
    };
  }, [connection, directories]);
  const [files, setFiles] = useState<OpenFile[]>([]);
  const [active, setActive] = useState<Record<string, string | null>>({});
  const currentFiles = useRef(files);
  useEffect(() => {
    currentFiles.current = files;
  }, [files]);
  useEffect(() => {
    beforeLeaveRef.current = () => {
      if (currentFiles.current.some((file) => file.document.getSnapshot().busy)) {
        prompts.notify(`Wait for the file operation to finish before you ${leaveLabel}.`);
        return false;
      }
      return (
        !currentFiles.current.some((file) => file.document.dirty) ||
        prompts.confirm(`Discard unsaved file changes and ${leaveLabel}?`)
      );
    };
    const guard = (event: BeforeUnloadEvent) => {
      if (
        currentFiles.current.some((file) => file.document.dirty || file.document.getSnapshot().busy)
      ) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", guard);
    return () => {
      window.removeEventListener("beforeunload", guard);
      beforeLeaveRef.current = null;
    };
  }, [beforeLeaveRef, prompts, leaveLabel]);
  const select = (scope: string, id: string | null) =>
    setActive((current) => ({ ...current, [scope]: id }));
  const open = (project: WorkspaceProject, location: FileLocation) => {
    const workspace = connection?.workspace;
    if (!workspace) return;
    if (
      connection.state.status !== "ready" ||
      !connection.state.daemon.capabilities?.includes("project-files")
    ) {
      prompts.notify("Update or reconnect this machine to open project files.");
      return;
    }
    const scope = fileScope(workspace.machineId, workspace.epoch, project.id);
    const id = JSON.stringify([scope, project.directory, location.path]);
    if (!files.some((file) => file.id === id) && files.length >= 32) {
      prompts.notify("Close a file tab before opening more files (32 maximum).");
      return;
    }
    commitOpen(() => {
      setFiles((current) => {
        const existing = current.find((file) => file.id === id);
        if (existing)
          return current.map((file) =>
            file.id === id ? { ...file, location, navigation: file.navigation + 1 } : file,
          );
        if (current.length >= 32) return current;
        return [
          ...current,
          {
            id,
            scope,
            path: location.path,
            projectId: project.id,
            directory: project.directory,
            location,
            navigation: 0,
            document: new FileDocument({
              projectId: project.id,
              epoch: workspace.epoch,
              directory: project.directory,
              path: location.path,
            }),
          },
        ];
      });
      select(scope, id);
      if (compact) sidebar.setOpen(true);
    });
  };
  const close = async (file: OpenFile) => {
    if (file.document.getSnapshot().busy) return;
    if (file.document.dirty && !(await prompts.confirm(`Discard unsaved changes to ${file.path}?`)))
      return;
    if (file.document.getSnapshot().busy) return;
    setFiles((current) => current.filter((item) => item.id !== file.id));
    setActive((current) => ({
      ...current,
      [file.scope]: current[file.scope] === file.id ? null : (current[file.scope] ?? null),
    }));
  };
  return (
    <FilesContext value={{ files, active, open, select, close, sidebar, directories }}>
      {children}
    </FilesContext>
  );
}
export function ProjectFileLinks({
  project,
  children,
}: {
  project: WorkspaceProject;
  children: ReactNode;
}) {
  return (
    <FileLinks
      roots={[project.directory]}
      resolve={(href, sourcePath) => {
        const location = resolveFileLink(href, project.directory, sourcePath);
        return location && { project, location };
      }}
    >
      {children}
    </FileLinks>
  );
}

/**
 * File links in a chat that belongs to no workspace, the Supervisor's: a path inside an open
 * workspace opens there, as a link in that workspace's own chats does, after `onShowProject` has
 * brought the workspace up. What no open workspace holds stays as the agent wrote it.
 */
export function WorkspaceFileLinks({
  projects,
  onShowProject,
  children,
}: {
  projects: readonly WorkspaceProject[];
  onShowProject: (projectId: string) => void;
  children: ReactNode;
}) {
  return (
    <FileLinks
      roots={projects.map((project) => project.directory)}
      resolve={(href) => workspaceFileLink(href, projects)}
      onOpen={onShowProject}
    >
      {children}
    </FileLinks>
  );
}

function FileLinks({
  roots,
  resolve,
  onOpen,
  children,
}: {
  roots: readonly string[];
  resolve: (
    href: string,
    sourcePath?: string,
  ) => { project: WorkspaceProject; location: FileLocation } | null;
  onOpen?: (projectId: string) => void;
  children: ReactNode;
}) {
  const files = useFiles();
  const connection = useContext(TerminalConnectionContext);
  const epoch = connection?.workspace?.epoch;
  // Kept by value: a new list on every render would re-render each step row that shortens a path.
  const rootsKey = roots.join("\0");
  const projectRoots = useMemo(() => rootsKey.split("\0").filter(Boolean), [rootsKey]);
  return (
    <FileLinkContext
      value={(href, sourcePath) => {
        const found = resolve(href, sourcePath);
        if (!found) return null;
        const { project, location } = found;
        return () => {
          onOpen?.(project.id);
          // A path an agent wrote may be relative to wherever it had moved to, so it is looked for.
          void (async () => {
            const { path } =
              connection && epoch
                ? await locateFileTarget(connection, {
                    projectId: project.id,
                    epoch,
                    directory: project.directory,
                    path: location.path,
                  })
                : location;
            files.open(project, { ...location, path });
          })();
        };
      }}
    >
      <FileLinkTargetContext
        value={(href, sourcePath) => {
          const found = resolve(href, sourcePath);
          return found && epoch
            ? {
                projectId: found.project.id,
                epoch,
                directory: found.project.directory,
                path: found.location.path,
              }
            : null;
        }}
      >
        <ProjectRootsContext value={projectRoots}>{children}</ProjectRootsContext>
      </FileLinkTargetContext>
    </FileLinkContext>
  );
}
