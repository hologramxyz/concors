import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type CSSProperties,
} from "react";
import { ArrowLeft, FolderOpen } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import type { WorkspaceProject, WorkspaceSnapshot } from "@concors/protocol";
import { FilesProvider, ProjectFileLinks } from "@/files/provider";
import { FilePromptsContext } from "@/files/prompts";
import { fileScope, useFiles } from "@/files/context";
import { FileTree } from "@/files/tree";
import { FileTab, FileTabLabel } from "@/files/file-tab";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { guardMobileLeave, hostAction } from "./bridge";
import { NativeHeaderButton } from "./native-header-button";

export function MobileFilesProvider({
  children,
  direct,
}: {
  children: ReactNode;
  direct: boolean;
}) {
  const beforeLeave = useRef<(() => boolean | Promise<boolean>) | null>(null);
  const pending = useRef<((answer: boolean) => void) | null>(null);
  const [prompt, setPrompt] = useState<{
    message: string;
    title: string | null;
  } | null>(null);
  const prompts = useMemo(() => {
    const ask = (message: string, title: string | null) =>
      new Promise<boolean>((resolve) => {
        if (pending.current) {
          resolve(false);
          return;
        }
        pending.current = resolve;
        setPrompt({ message, title });
      });
    return {
      confirm: (message: string, title = "Unsaved file changes") => ask(message, title),
      notify: (message: string) => {
        void ask(message, null);
      },
    };
  }, []);
  useEffect(() => guardMobileLeave(() => beforeLeave.current?.() ?? true), []);
  useEffect(
    () => () => {
      pending.current?.(false);
      pending.current = null;
    },
    [],
  );
  const answer = (value: boolean) => {
    pending.current?.(value);
    pending.current = null;
    setPrompt(null);
  };
  return (
    <FilePromptsContext value={prompts}>
      <FilesProvider
        beforeLeaveRef={beforeLeave}
        leaveLabel={direct ? "disconnect" : "leave this account"}
      >
        <FileDraftGuard />
        {children}
      </FilesProvider>
      <Dialog
        open={!!prompt}
        onOpenChange={(open) => {
          if (!open) answer(false);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{prompt?.title ?? "Project files"}</DialogTitle>
            <DialogDescription>{prompt?.message}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            {prompt?.title && (
              <Button variant="outline" onClick={() => answer(false)}>
                Cancel
              </Button>
            )}
            <Button
              variant={prompt?.title ? "destructive" : "default"}
              onClick={() => answer(true)}
            >
              {prompt?.title ? "Continue" : "OK"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </FilePromptsContext>
  );
}
function FileDraftGuard() {
  const { files } = useFiles();
  const subscribe = useCallback(
    (listener: () => void) => {
      const off = files.map((file) => file.document.subscribe(listener));
      return () => off.forEach((unsubscribe) => unsubscribe());
    },
    [files],
  );
  const snapshot = useCallback(
    () => files.some((file) => file.document.dirty || file.document.getSnapshot().busy),
    [files],
  );
  const active = useSyncExternalStore(subscribe, snapshot);
  useEffect(() => {
    void hostAction({ kind: "file-guard", active }).catch(() => undefined);
  }, [active]);
  return null;
}

/** Full-page mobile presentation; tree, documents, editor and conflict handling are desktop code. */
export function MobileFiles({
  project,
  workspace,
  available,
  connected,
  demo,
  offset,
  dragging,
  settle,
}: {
  project: WorkspaceProject | null;
  workspace: WorkspaceSnapshot | null;
  available: boolean;
  connected: boolean;
  demo: boolean;
  offset: number;
  dragging: boolean;
  /** The curve a swipe just let go of settles on. */
  settle: string | undefined;
}) {
  const files = useFiles();
  const open = files.sidebar.open;
  const scope =
    project && workspace ? fileScope(workspace.machineId, workspace.epoch, project.id) : "";
  const documents = files.files.filter((file) => file.scope === scope);
  const active = documents.find((file) => file.id === files.active[scope]);
  const navigation = active ? `${active.id}:${active.navigation}` : "directory";
  const [directoryFor, setDirectoryFor] = useState<string | null>(null);
  const browsing = !active || directoryFor === navigation;
  const [visited, setVisited] = useState(false);
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    if (open) {
      // Opening a file browser must not summon the phone keyboard.
      panel.current?.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setVisited(true);
    }
  }, [open]);
  // However it closes (its back button, Escape, a swipe), focus the closing panel held goes back
  // to the button that opened it rather than to nothing.
  const wasOpen = useRef(open);
  useEffect(() => {
    const closed = wasOpen.current && !open;
    wasOpen.current = open;
    if (!closed) return;
    const frame = requestAnimationFrame(() => {
      const held = document.activeElement;
      if (held && held !== document.body && !panel.current?.contains(held)) return;
      // Where "…" holds Files instead (under the clock on a closed Duo, in the header on an open
      // one held upright), there is no button of its own to go back to.
      const toggle = document.getElementById("mobile-files-toggle");
      const back = toggle?.checkVisibility()
        ? toggle
        : (document.querySelector<HTMLElement>(".mobile-strip-more") ??
          document.querySelector<HTMLElement>(".mobile-header [data-more-trigger]"));
      back?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [open]);
  const close = () => files.sidebar.setOpen(false);
  return (
    <section
      ref={panel}
      id="mobile-project-files"
      aria-label="Project files"
      aria-hidden={!open}
      inert={!open}
      className="mobile-files"
      data-content-panel=""
      data-open={open}
      style={
        {
          "--mobile-settle": settle,
          transform: `translateX(calc(100% - ${offset}px))`,
          transition: dragging ? "none" : undefined,
        } as CSSProperties
      }
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.defaultPrevented) {
          event.stopPropagation();
          close();
        }
      }}
    >
      <header className="mobile-files-header">
        <NativeHeaderButton
          icon="back"
          className="mobile-icon mobile-glass"
          aria-label="Back to chat"
          onClick={close}
        >
          <ArrowLeft />
        </NativeHeaderButton>
        <h1 className="mobile-files-location">
          <NativeHeaderButton
            icon="chevron"
            nativeTitle="Files"
            subtitle={project?.name ?? "Choose a project"}
            className="mobile-files-directory mobile-glass"
            aria-label="Browse project directory"
            aria-current={browsing ? "page" : undefined}
            onClick={() => setDirectoryFor(navigation)}
          >
            <span>Files</span>
            <span>{project?.name ?? "Choose a project"}</span>
          </NativeHeaderButton>
        </h1>
      </header>
      {documents.length > 0 && (
        <nav
          aria-label="Open files"
          className="mobile-file-tabs"
          onClick={() => setDirectoryFor(null)}
        >
          {documents.map((file) => (
            <FileTabLabel key={file.id} file={file} />
          ))}
        </nav>
      )}
      {project && workspace && (visited || open) ? (
        <ProjectFileLinks project={project}>
          <div className="mobile-files-content">
            <div hidden={!browsing} className="mobile-files-tree">
              {available ? (
                <FileTree
                  key={scope}
                  project={project}
                  scope={scope}
                  open={open && browsing}
                  onClose={close}
                />
              ) : (
                <div className="p-5 text-sm text-muted-foreground">
                  <EmptyState
                    role="status"
                    icon={<FolderOpen />}
                    title={
                      demo
                        ? "Connect a machine to browse files"
                        : connected
                          ? "File access needs a newer daemon"
                          : "Waiting for your machine"
                    }
                    description={
                      demo
                        ? "The demo has no filesystem."
                        : connected
                          ? "Update the desktop daemon to browse and edit files."
                          : "Browsing resumes when the desktop daemon reconnects."
                    }
                  />
                  {documents.length > 0 && <p>Your open files and unsaved drafts are kept.</p>}
                </div>
              )}
            </div>
            {active && (
              <div hidden={browsing} className="mobile-files-editor">
                <FileTab key={active.id} file={active} />
              </div>
            )}
          </div>
        </ProjectFileLinks>
      ) : (
        <EmptyState
          icon={<FolderOpen />}
          title="No project open"
          description="Open a project to browse its files."
        />
      )}
    </section>
  );
}
