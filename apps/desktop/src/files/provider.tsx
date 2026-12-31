import {
  useCallback,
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
  PageTabContext,
  fileScope,
  knownWorkspace,
  useFiles,
  type OpenFile,
  type OpenPage,
  type PageToOpen,
  type BrowserPage,
} from "./context";
import { useFilePrompts } from "./prompts";
import { CompactLayoutContext } from "@/components/compact-layout";
import { DirectoryCache } from "./directory-cache";
import { isWithin, movedPath } from "./paths";
import { TreeStore } from "./tree-store";

const MAX_RECENT = 8;
const MAX_PAGES = 16;
const fileId = (scope: string, directory: string, path: string) =>
  JSON.stringify([scope, directory, path]);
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
  const [pages, setPages] = useState<OpenPage[]>([]);
  const [recent, setRecent] = useState<Record<string, readonly string[]>>({});
  const trees = useRef(new Map<string, TreeStore>());
  const tree = useCallback((scope: string, directory: string) => {
    const key = JSON.stringify([scope, directory]);
    const store = trees.current.get(key) ?? new TreeStore();
    trees.current.set(key, store);
    return store;
  }, []);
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
    const id = fileId(scope, project.directory, location.path);
    if (!files.some((file) => file.id === id) && files.length >= 32) {
      prompts.notify("Close a file tab before opening more files (32 maximum).");
      return;
    }
    commitOpen(() => {
      setRecent((current) => ({
        ...current,
        [scope]: [
          location.path,
          ...(current[scope] ?? []).filter((path) => path !== location.path),
        ].slice(0, MAX_RECENT),
      }));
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
  // Counted per project, whose tabs are the ones a person can see and close.
  const samePage = (a: Pick<OpenPage, "scope" | "id">, b: Pick<OpenPage, "scope" | "id">) =>
    a.scope === b.scope && a.id === b.id;
  const openPage = (scope: string, page: PageToOpen | BrowserPage) => {
    const inScope = pages.filter((open) => open.scope === scope);
    if (!inScope.some((open) => open.id === page.id) && inScope.length >= MAX_PAGES) {
      prompts.notify(`Close a page tab before opening more pages (${MAX_PAGES} maximum).`);
      return;
    }
    setPages((current) =>
      current.some((open) => samePage(open, { scope, id: page.id }))
        ? current
        : [...current, { ...page, scope }],
    );
    select(scope, page.id);
  };
  const closePage = (page: OpenPage) => {
    setPages((current) => current.filter((open) => !samePage(open, page)));
    setActive((current) => ({
      ...current,
      [page.scope]: current[page.scope] === page.id ? null : (current[page.scope] ?? null),
    }));
  };
  const openBelow = (scope: string, directory: string, paths: readonly string[]) =>
    currentFiles.current.filter(
      (file) =>
        file.scope === scope &&
        file.directory === directory &&
        paths.some((path) => isWithin(path, file.path)),
    );
  const mayRemove = async (scope: string, directory: string, paths: readonly string[]) => {
    const below = openBelow(scope, directory, paths);
    if (below.some((file) => file.document.getSnapshot().busy)) {
      prompts.notify("Wait for the file to finish saving, then try again.");
      return false;
    }
    const dirty = below.filter((file) => file.document.dirty);
    return (
      !dirty.length ||
      prompts.confirm(
        dirty.length === 1 && dirty[0]
          ? `${dirty[0].path} has unsaved changes, which will be lost. Delete it anyway?`
          : `${dirty.length} of these files have unsaved changes, which will be lost. Delete them anyway?`,
      )
    );
  };
  const moved = (scope: string, directory: string, from: string, to: string) => {
    const ids = new Map<string, string>();
    for (const file of openBelow(scope, directory, [from])) {
      const path = movedPath(file.path, from, to);
      if (path === null) continue;
      ids.set(file.id, fileId(scope, directory, path));
      file.document.retarget(path);
    }
    setFiles((current) =>
      current
        // A tab left over from a file that once had this name would answer to the same id.
        .filter((file) => ids.has(file.id) || ![...ids.values()].includes(file.id))
        .map((file) => {
          const id = ids.get(file.id);
          return id ? { ...file, id, path: file.document.target.path } : file;
        }),
    );
    setActive((current) => {
      const id = current[scope];
      return id && ids.has(id) ? { ...current, [scope]: ids.get(id) ?? null } : current;
    });
    setRecent((current) => ({
      ...current,
      [scope]: (current[scope] ?? []).map((path) => movedPath(path, from, to) ?? path),
    }));
  };
  const removed = (scope: string, directory: string, paths: readonly string[]) => {
    const gone = new Set(openBelow(scope, directory, paths).map((file) => file.id));
    setFiles((current) => current.filter((file) => !gone.has(file.id)));
    setActive((current) => {
      const id = current[scope];
      return id && gone.has(id) ? { ...current, [scope]: null } : current;
    });
    setRecent((current) => ({
      ...current,
      [scope]: (current[scope] ?? []).filter(
        (path) => !paths.some((removed) => isWithin(removed, path)),
      ),
    }));
  };
  return (
    <FilesContext
      value={{
        files,
        pages,
        openPage,
        closePage,
        active,
        open,
        select,
        close,
        sidebar,
        directories,
        recent,
        tree,
        mayRemove,
        moved,
        removed,
      }}
    >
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
  const files = useFiles();
  const workspace = knownWorkspace(useContext(TerminalConnectionContext));
  // A page an agent attached in this project's chats opens among its tabs.
  const openPage = workspace
    ? (page: PageToOpen) =>
        files.openPage(fileScope(workspace.machineId, workspace.epoch, project.id), page)
    : null;
  return (
    <FileLinks
      roots={[project.directory]}
      resolve={(href, sourcePath) => {
        const location = resolveFileLink(href, project.directory, sourcePath);
        return location && { project, location };
      }}
    >
      <PageTabContext value={openPage}>{children}</PageTabContext>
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
