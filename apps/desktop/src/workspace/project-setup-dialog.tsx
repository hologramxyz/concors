import { Field } from "@/components/ui/form-field";
import { ArrowLeft, ArrowRight, GitBranch, LoaderCircle, Link } from "lucide-react";
import { GitHubIcon } from "@/github/icon";
import { prepareClone } from "@/github/prepare-clone";
import { api } from "@/auth/api";
import { GitHubRepositoryPicker } from "@/github/repository-picker";
import { FolderPicker } from "./folder-picker";
import { CompactLayoutContext } from "@/components/compact-layout";
import { useContext, useEffect, useState, useSyncExternalStore } from "react";
import type { ProjectSetup } from "@concors/protocol";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { defaultCloneDirectory } from "./clone-directory";
import type { InAppStart } from "./open-folder";
import { startProject } from "./start-project";

export function ProjectSetupDialog({
  onClose,
  onAdded,
  open = true,
  mode,
  machineId = "local",
  machineName,
  githubEnabled = true,
  start,
}: {
  machineId?: string;
  /** The browsed machine's name, given when there is more than one to tell apart. */
  machineName?: string | undefined;
  githubEnabled?: boolean;
  /** Open folder only: a folder to start in, with the error opening it gave (see `openFolder`). */
  start?: InAppStart | null | undefined;
  mode: "open" | "clone";
  onClose: () => void;
  onAdded: (projectId: string) => void;
  open?: boolean;
}) {
  const connection = useContext(TerminalConnectionContext);
  const [step, setStep] = useState<"repository" | "destination">("repository");
  const [repository, setRepository] = useState("");
  const [source, setSource] = useState<"github" | "url">(githubEnabled ? "github" : "url");
  const [customDirectory, setCustomDirectory] = useState<string | null>(null);
  const defaultDirectory = mode === "open" ? "" : defaultCloneDirectory(repository);
  const [setups, setSetups] = useState<ProjectSetup[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(start?.error ?? null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const connected = useSyncExternalStore(
    (notify) => connection?.subscribe(notify) ?? (() => undefined),
    () => connection?.state.status === "ready",
  );
  useEffect(() => {
    if (!connection) return;
    const a = connection.subscribeProjectSetups(setSetups);
    return () => {
      a();
    };
  }, [connection]);
  const active = setups.find((s) => s.id === activeId);
  useEffect(() => {
    if (open && active?.status === "done") onAdded(active.projectId ?? active.id);
  }, [open, active, onAdded]);
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (!open) {
      setActiveId(null);
      setStep("repository");
      setSource(githubEnabled ? "github" : "url");
      setRepository("");
      setCustomDirectory(null);
      setError(null);
    }
  }
  const busy = pending || active?.status === "working";
  const choosing = mode === "clone" && step === "repository";
  // A frame of header, body and footer bar; a phone's sheet brings its own, so Open folder there
  // keeps the plain layout.
  const compact = useContext(CompactLayoutContext);
  const framed = mode === "clone" || !compact;
  // Only the folder and repository browsers need a fixed area to scroll their lists.
  const cloneForm = mode === "clone" && (!choosing || source === "url");
  const selectRepository = (value: string) => {
    if (value !== repository) setCustomDirectory(null);
    setRepository(value);
    setError(null);
  };
  const progress = active && (
    <section aria-label="Current project setup" className="space-y-2 rounded-xl border p-4 text-xs">
      <div className="flex items-center justify-between">
        <span>{active.status === "working" ? "Setting up your project…" : active.status}</span>
        {active.status === "working" && (
          <Button
            type="button"
            variant="ghost"
            size="md"
            disabled={!connected}
            onClick={() => {
              if (!connection) return;
              void connection
                .requestProject({ kind: "cancel", id: active.id }, crypto.randomUUID())
                .then((result) => {
                  if (result.outcome.status === "error") setError(result.outcome.message);
                })
                .catch((cause: unknown) =>
                  setError(cause instanceof Error ? cause.message : "Could not cancel"),
                );
            }}
          >
            Cancel setup
          </Button>
        )}
      </div>
      <pre
        className="max-h-32 overflow-auto break-all whitespace-pre-wrap"
        role={active.status === "failed" ? "alert" : undefined}
      >
        {active.progress}
      </pre>
    </section>
  );
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!value) onClose();
      }}
    >
      <DialogContent
        size={framed && !cloneForm ? "wide" : "default"}
        aria-describedby={undefined}
        className={
          cloneForm
            ? "gap-0 p-0"
            : framed
              ? "h-[min(680px,calc(100dvh-2rem))] max-w-4xl gap-0 overflow-hidden p-0"
              : undefined
        }
      >
        <DialogHeader
          className={
            cloneForm ? "px-6 pt-5 pr-14" : framed ? "border-b px-6 py-5 pr-14" : undefined
          }
        >
          <DialogTitle>
            {mode === "clone"
              ? "Clone repository"
              : machineName
                ? `Open folder on ${machineName}`
                : "Open folder"}
          </DialogTitle>
        </DialogHeader>
        <form
          className={
            cloneForm
              ? "flex shrink-0 flex-col"
              : framed
                ? "flex min-h-0 flex-1 flex-col"
                : "space-y-4"
          }
          onSubmit={(event) => {
            event.preventDefault();
            if (busy) return;
            if (choosing) {
              if (repository.trim()) {
                setStep("destination");
                setError(null);
              }
              return;
            }
            if (!connection?.workspace) return;
            const epoch = connection.workspace.epoch;
            const id = crypto.randomUUID();
            setPending(true);
            setError(null);
            setActiveId(id);
            void (async () => {
              const cloneUrl =
                mode === "clone" && githubEnabled
                  ? await prepareClone(api, machineId, repository)
                  : repository;
              return startProject(connection, {
                epoch,
                id,
                mode,
                directory: customDirectory ?? defaultDirectory,
                repository: cloneUrl,
              });
            })()
              .catch((cause: unknown) =>
                setError(cause instanceof Error ? cause.message : "Could not start project setup"),
              )
              .finally(() => setPending(false));
          }}
        >
          {mode === "open" && (
            <FolderPicker
              start={start?.directory}
              disabled={busy || !connected}
              local={machineId === "local"}
              onChange={setCustomDirectory}
            />
          )}
          {mode === "clone" && (
            <div className="flex min-h-0 flex-1 flex-col px-6 py-4">
              {/* Keep the picker mounted while choosing the destination so Back retains rows, search and scroll. */}
              <div className={choosing ? "flex min-h-0 flex-1 flex-col gap-3" : "hidden"}>
                {githubEnabled && (
                  <div
                    className="flex w-fit max-w-full shrink-0 gap-1 rounded-[calc(min(var(--radius-md),12px)+(0.25rem)*var(--concentric))] bg-muted/50 p-1"
                    aria-label="Repository source"
                  >
                    <Button
                      type="button"
                      size="md"
                      variant="ghost"
                      className={
                        source === "github" ? "bg-background shadow-xs" : "text-muted-foreground"
                      }
                      aria-pressed={source === "github"}
                      onClick={() => setSource("github")}
                    >
                      <GitHubIcon className="size-4" aria-hidden="true" />
                      GitHub repositories
                    </Button>
                    <Button
                      type="button"
                      size="md"
                      variant="ghost"
                      className={
                        source === "url" ? "bg-background shadow-xs" : "text-muted-foreground"
                      }
                      aria-pressed={source === "url"}
                      onClick={() => setSource("url")}
                    >
                      <Link className="size-ds-icon-sm" aria-hidden="true" />
                      Paste a URL
                    </Button>
                  </div>
                )}
                {githubEnabled && (
                  <div className={source === "github" ? "min-h-0 flex-1" : "hidden"}>
                    <GitHubRepositoryPicker
                      selected={repository}
                      onSelect={selectRepository}
                      disabled={busy || !choosing}
                    />
                  </div>
                )}
                {source === "url" && (
                  <Field label="Repository URL or local path">
                    <Input
                      name="repository"
                      size="lg"
                      autoFocus
                      spellCheck={false}
                      autoCapitalize="none"
                      value={repository}
                      onChange={(event) => selectRepository(event.target.value)}
                      maxLength={4096}
                      placeholder="https://github.com/owner/repository.git"
                      disabled={busy || !choosing}
                    />
                  </Field>
                )}
              </div>
              {!choosing && (
                <div className="space-y-4">
                  <div className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
                    <GitBranch className="size-ds-icon-sm shrink-0" aria-hidden="true" />
                    <span className="truncate">
                      {repository.replace(/^https?:\/\/github\.com\//, "").replace(/\.git$/, "")}
                    </span>
                  </div>
                  <Field label="Destination folder" help="Existing folders are never overwritten.">
                    <Input
                      name="directory"
                      size="lg"
                      spellCheck={false}
                      autoFocus
                      required
                      maxLength={4096}
                      value={customDirectory ?? defaultDirectory}
                      onChange={(event) => setCustomDirectory(event.target.value)}
                      placeholder="~/repos/owner/my-project"
                      disabled={busy}
                      className="font-mono"
                    />
                  </Field>
                  {machineId === "local" && (
                    <p className="text-xs text-muted-foreground">
                      {!compact || githubEnabled
                        ? "Cloning uses Git credentials on this computer."
                        : "Cloning uses Git credentials on the connected desktop."}
                    </p>
                  )}
                  {progress}
                </div>
              )}
            </div>
          )}
          <div
            className={
              cloneForm ? "px-6 pt-1 pb-5" : framed ? "shrink-0 border-t bg-muted/50 px-6 py-4" : ""
            }
          >
            {/* Open folder's setup progress, inside the footer bar rather than below the frame. */}
            {mode === "open" && progress && <div className="mb-3">{progress}</div>}
            {error && (
              <p role="alert" className="mb-3 text-sm text-destructive">
                {error}
              </p>
            )}
            <div className="flex min-w-0 items-center justify-between gap-2">
              <div>
                {mode === "clone" && !choosing && (
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => {
                      setStep("repository");
                      setError(null);
                    }}
                  >
                    <ArrowLeft className="size-ds-icon-sm" />
                    Back
                  </Button>
                )}
              </div>
              <div className="flex min-w-0 gap-2">
                <Button type="button" variant={cloneForm ? "ghost" : "outline"} onClick={onClose}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  className="min-w-0 shrink"
                  disabled={
                    busy ||
                    (choosing
                      ? !repository.trim()
                      : !connection || !connected || !(customDirectory ?? defaultDirectory))
                  }
                >
                  {busy && <LoaderCircle className="size-ds-icon-sm animate-spin" />}
                  {busy ? (
                    mode === "clone" ? (
                      "Cloning…"
                    ) : (
                      "Opening…"
                    )
                  ) : mode === "open" ? (
                    <span className="truncate">{openLabel(customDirectory)}</span>
                  ) : choosing ? (
                    "Continue"
                  ) : (
                    "Clone repository"
                  )}
                  {choosing && <ArrowRight className="size-ds-icon-sm" />}
                </Button>
              </div>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** "Open agent-sandbox": the folder the button opens, by name, once one is chosen. */
function openLabel(directory: string | null): string {
  const name = directory?.split(/[\\/]/).filter(Boolean).at(-1);
  return name ? `Open ${name}` : directory === "/" ? "Open /" : "Open folder";
}
