import { useRef, useState } from "react";
import { Check, Globe, Link, Pencil, Share2, Square, TriangleAlert } from "lucide-react";
import { newRequestId, type DiscoveredPreview } from "@concors/client-core";
import {
  PREVIEW_NAME_MAX,
  PREVIEW_NAMES_CAPABILITY,
  RESOURCES_CAPABILITY,
  type MachineProcess,
} from "@concors/protocol";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { Button } from "@/components/ui/button";
import { openPreview } from "@/tauri/open-external";
import { previewAddress, previewUsage } from "./discovered-previews";
import { StopProcessDialog } from "./stop-process-dialog";
import { useRunningPreviews } from "./use-running-previews";

/**
 * What your chats are serving on this machine, among the artifacts: open one, copy its link,
 * share a deployed link, give it a name, or stop it.
 */
export function RunningPreviews({
  onShare,
  machine,
}: {
  machine?: string | undefined;
  onShare?: ((name: string) => void) | undefined;
}) {
  const { connection, all, personal, refresh } = useRunningPreviews();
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
  const [showAll, setShowAll] = useState(false);
  const items = showAll ? all : personal;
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
  if (!all.length && !error && !stopping) return null;
  return (
    <section aria-label="Previews" data-artifact="">
      <StopProcessDialog
        connection={connection}
        process={stopping}
        supported={supported}
        onClose={() => setStopping(null)}
        onStopped={() => setStopping(null)}
      />
      {items.length > 0 && (
        <ul className="@container divide-y">
          {items.map((preview) => {
            const usage = previewUsage(preview.process);
            const address = previewAddress(preview.url);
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
                          <span>
                            {preview.name}
                            {machine && (
                              <span className="ml-2 text-xs text-muted-foreground">{machine}</span>
                            )}
                          </span>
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
                      <span className="block truncate font-medium">
                        {preview.name}
                        {machine && (
                          <span className="ml-2 text-xs font-normal text-muted-foreground">
                            {machine}
                          </span>
                        )}
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {preview.projectName && (
                          <span className="font-sans">{preview.projectName} · </span>
                        )}
                        <span className="font-mono">{address ?? "Port " + preview.port}</span>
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
                  {address && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={async () => {
                        await navigator.clipboard.writeText(address);
                        setCopied(preview.id);
                        setTimeout(() => setCopied(null), 1500);
                      }}
                    >
                      {copied === preview.id ? <Check /> : <Link />}
                      <span className="sr-only @min-[480px]:not-sr-only">
                        {copied === preview.id ? "Copied" : "Copy link"}
                      </span>
                    </Button>
                  )}
                  {onShare && preview.personal && (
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
      )}
      {all.length > personal.length && (
        <button
          type="button"
          aria-expanded={showAll}
          onClick={() => setShowAll(!showAll)}
          className="mt-2 text-xs text-muted-foreground hover:text-foreground"
        >
          {showAll
            ? "Show only personal previews"
            : `Show ${all.length - personal.length} more running on this machine`}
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
