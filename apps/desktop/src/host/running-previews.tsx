import { useRef, useState } from "react";
import { Check, Globe, Link, Pencil, Share2, Square, TriangleAlert } from "lucide-react";
import { newRequestId } from "@concors/client-core";
import {
  PREVIEW_NAME_MAX,
  PREVIEW_NAMES_CAPABILITY,
  RESOURCES_CAPABILITY,
  type MachineProcess,
} from "@concors/protocol";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { Button } from "@/components/ui/button";
import { openPreview } from "@/tauri/open-external";
import { discoveredPreviews, previewUsage, type DiscoveredPreview } from "./discovered-previews";
import { StopProcessDialog } from "./stop-process-dialog";
import { useProcesses } from "./use-processes";

/**
 * What your chats are serving on this machine, among the artifacts: open one, copy its link,
 * share a deployed link, give it a name, or stop it.
 */
export function RunningPreviews({ onShare }: { onShare?: ((name: string) => void) | undefined }) {
  const { connection, snapshot, loading, refresh } = useProcesses();
  const [error, setError] = useState<string | null>(null);
  const [stopping, setStopping] = useState<MachineProcess | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [renaming, setRenamingState] = useState<{ id: string; value: string } | null>(null);
  // Mirrors `renaming` so the blur that follows Enter or Escape cannot commit a second time.
  const renamingRef = useRef(renaming);
  const setRenaming = (next: typeof renaming) => {
    renamingRef.current = next;
    setRenamingState(next);
  };
  const capabilities =
    connection?.state.status === "ready" ? connection.state.daemon.capabilities : [];
  const supported = !!capabilities?.includes(RESOURCES_CAPABILITY);
  const renamable = !!capabilities?.includes(PREVIEW_NAMES_CAPABILITY);
  const all = connection ? discoveredPreviews(snapshot?.processes ?? [], connection) : [];
  // What your workspaces started comes first; anything else listening on the machine waits
  // behind a line, as a shared server can be running plenty that is not yours.
  const projects = connection?.workspace?.projects ?? [];
  const projectOf = (preview: DiscoveredPreview) =>
    projects.find((p) => p.id === preview.process.projectId);
  const mine = all.filter((preview) => projectOf(preview));
  const [showAll, setShowAll] = useState(false);
  const items = showAll ? all : mine;
  const open = (preview: DiscoveredPreview) => {
    setError(null);
    void openPreview(preview.preview, preview.url).catch((cause: unknown) => {
      setError(cause instanceof Error ? cause.message : "Could not open preview.");
    });
  };
  const commitRename = (preview: DiscoveredPreview) => {
    const current = renamingRef.current;
    if (!current || current.id !== preview.id) return;
    setRenaming(null);
    const name = current.value.trim();
    if (!connection || name === preview.name) return;
    setError(null);
    // A blank name returns the preview to the agent's name, or the process's.
    void connection
      .requestResource(
        { kind: "rename-preview", id: preview.process.id, port: preview.port, name },
        newRequestId(),
      )
      .then((result) => {
        if (result.outcome.status === "error") throw new Error(result.outcome.message);
        return refresh();
      })
      .catch((cause: unknown) => {
        setError(cause instanceof Error ? cause.message : "Could not rename preview.");
      });
  };
  return (
    <section aria-label="Previews">
      <StopProcessDialog
        connection={connection}
        process={stopping}
        supported={supported}
        onClose={() => setStopping(null)}
        onStopped={() => setStopping(null)}
      />
      {items.length > 0 ? (
        <ul className="@container divide-y overflow-hidden rounded-xl border">
          {items.map((preview) => {
            const usage = previewUsage(preview.process);
            return (
              <li
                key={preview.id}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3"
              >
                <Globe className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                {renaming?.id === preview.id ? (
                  <input
                    aria-label="Preview name"
                    autoFocus
                    value={renaming.value}
                    maxLength={PREVIEW_NAME_MAX}
                    placeholder="Automatic name"
                    onFocus={(event) => event.currentTarget.select()}
                    onChange={(event) => setRenaming({ id: preview.id, value: event.target.value })}
                    onBlur={() => commitRename(preview)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        commitRename(preview);
                      } else if (event.key === "Escape") {
                        event.preventDefault();
                        setRenaming(null);
                      }
                    }}
                    className="min-w-0 flex-1 rounded bg-background px-2 py-1 ring-1 ring-ring outline-none"
                  />
                ) : (
                  <SidebarTooltip
                    content={
                      <>
                        <p className="flex gap-2 font-medium">
                          <span>{preview.name}</span>
                          <span className="opacity-75">:{preview.port}</span>
                        </p>
                        {usage.details.map((detail) => (
                          <p key={detail} className="opacity-75">
                            {detail}
                          </p>
                        ))}
                      </>
                    }
                  >
                    <button
                      type="button"
                      aria-label={`Open preview: ${preview.name}`}
                      onClick={() => open(preview)}
                      className="min-w-0 flex-1 basis-2/3 text-left @min-[360px]:basis-0"
                    >
                      <span className="block truncate font-medium">{preview.name}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {projectOf(preview) && (
                          <span className="font-sans">{projectOf(preview)?.name} · </span>
                        )}
                        <span className="font-mono">{preview.url}</span>
                      </span>
                    </button>
                  </SidebarTooltip>
                )}
                {usage.warning && (
                  <SidebarTooltip content={usage.warning}>
                    <span
                      role="img"
                      tabIndex={0}
                      aria-label={usage.warning}
                      data-preview-warning
                      className="flex shrink-0 rounded p-1 text-amber-500 outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <TriangleAlert className="size-3.5" aria-hidden="true" />
                    </span>
                  </SidebarTooltip>
                )}
                <span className="flex max-w-full flex-wrap items-center gap-1">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={async () => {
                      await navigator.clipboard.writeText(preview.url);
                      setCopied(preview.id);
                      setTimeout(() => setCopied(null), 1500);
                    }}
                  >
                    {copied === preview.id ? <Check /> : <Link />}
                    <span className="sr-only @min-[480px]:not-sr-only">
                      {copied === preview.id ? "Copied" : "Copy link"}
                    </span>
                  </Button>
                  {onShare && projectOf(preview) && (
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      title="Share with team"
                      aria-label={`Share ${preview.name} with team`}
                      onClick={() => onShare(preview.name)}
                    >
                      <Share2 />
                    </Button>
                  )}
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={`Rename ${preview.name}`}
                    title="Rename"
                    disabled={!renamable}
                    onClick={() => {
                      setError(null);
                      setRenaming({ id: preview.id, value: preview.name });
                    }}
                  >
                    <Pencil />
                  </Button>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={`Stop ${preview.name}`}
                    title="Stop"
                    disabled={!supported || !!preview.process.stopBlocked}
                    onClick={() => {
                      setError(null);
                      setStopping(preview.process);
                    }}
                  >
                    <Square />
                  </Button>
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="rounded-xl border px-4 py-3 text-ui text-muted-foreground">
          {loading
            ? "Discovering previews…"
            : "Nothing your workspaces started is serving a page right now."}
        </p>
      )}
      {all.length > mine.length && (
        <button
          type="button"
          aria-expanded={showAll}
          onClick={() => setShowAll(!showAll)}
          className="mt-2 text-xs text-muted-foreground hover:text-foreground"
        >
          {showAll
            ? "Show only your workspaces’ previews"
            : "Show " +
              (all.length - mine.length) +
              " more running on this machine outside your workspaces"}
        </button>
      )}
      {error && (
        <p role="alert" className="mt-2 text-ui text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
