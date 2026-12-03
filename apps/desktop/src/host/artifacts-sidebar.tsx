import { useRef, useState } from "react";
import { ExternalLink, Pencil, Pin, PinOff, Square, TriangleAlert } from "lucide-react";
import { newRequestId } from "@concors/client-core";
import {
  PREVIEW_NAME_MAX,
  PREVIEW_NAMES_CAPABILITY,
  RESOURCES_CAPABILITY,
  type MachineProcess,
} from "@concors/protocol";
import { SidebarEmpty, SidebarSection } from "@/components/sidebar-section";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { openPreview } from "@/tauri/open-external";
import {
  chatPreviews,
  discoveredPreviews,
  withChatNames,
  previewUsage,
  type DiscoveredPreview,
} from "./discovered-previews";
import { StopProcessDialog } from "./stop-process-dialog";
import { useProcesses } from "./use-processes";
import { FileTypeIcon } from "@/files/file-type-icon";
import { pinnedArtifacts, previewPin, useArtifactPins } from "./artifact-pins";
import { artifactOrigin } from "@concors/protocol";
import { useAgents } from "@/agents/context";
import { useFileActivity } from "@/files/page-activity";
import { isMachineOwner, useTeamAccess } from "@/team/access";

/** How many running previews nobody pinned show before "Show all". */
const RECENT_ARTIFACTS = 5;

/**
 * Artifacts: what agents and people made, at hand from the sidebar. Pinned items lead, files and
 * previews alike, from every open workspace; then the previews this workspace's chats run now
 * (recent work), a few at a time, never other servers on the computer (chatPreviews). A pinned file opens as a file tab of its workspace; a preview opens in the browser.
 * Pins live in the daemon's workspace metadata, so every device lists the same ones; a pinned
 * preview whose server has stopped stays listed, quieter, until it runs again or is unpinned.
 */
export function ArtifactsSidebar({
  compact = false,
  projectId,
  onOpenFile,
  onOpenBeside,
}: {
  compact?: boolean;
  /** Only this workspace's: its pins, and the previews its servers run (its workspace page). */
  projectId?: string;
  /** Opens a workspace's file as a file tab, as opening it from the Files tree does. */
  onOpenFile: (projectId: string, path: string) => void;
  /**
   * Opens a file beside the chat that wrote it (docs/artifacts.md). Without it, or when that chat
   * is unknown or not visible here, the file opens as a file tab.
   */
  onOpenBeside?: (sessionId: string, projectId: string, path: string) => void;
}) {
  const access = useTeamAccess();
  // Previews come from the machine's processes, which only its owner may list; teammates see the
  // pins of what is shared with them.
  const { connection, snapshot, loading, refresh } = useProcesses(isMachineOwner(access));
  const pins = useArtifactPins();
  const activity = useFileActivity();
  const agents = useAgents();
  /** The chat an artifact came from, when this person can see it. */
  const chatNamed = (sessionId: string | undefined) =>
    sessionId ? agents.find((agent) => agent.id === sessionId && !agent.supervisor) : undefined;
  const [allRecent, setAllRecent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stopping, setStopping] = useState<MachineProcess | null>(null);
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
  const items = withChatNames(
    connection ? discoveredPreviews(snapshot?.processes ?? [], connection) : [],
    agents,
  );
  const pinned = pinnedArtifacts(pins.workspace).filter(
    ({ project }) => !projectId || project.id === projectId,
  );
  const running = new Map(items.map((preview) => [preview.port, preview]));
  // Not pinned: only the previews this workspace's chats started.
  const recent = chatPreviews(items, agents, projectId).filter(
    (preview) => !previewPin(pins.workspace, preview.port),
  );
  const recentShown = allRecent ? recent : recent.slice(0, RECENT_ARTIFACTS);
  const pinAction = (action: Promise<void>, failure: string) => {
    setError(null);
    void action.catch((cause: unknown) => {
      setError(cause instanceof Error ? cause.message : failure);
    });
  };
  // A preview is kept with the workspace its server runs in, else the one open now.
  const previewOwner = (preview: DiscoveredPreview) => {
    const projects = pins.workspace?.projects ?? [];
    return (
      projects.find((project) => project.id === preview.process.projectId) ??
      projects.find((project) => project.id === pins.workspace?.selection?.projectId) ??
      projects[0]
    );
  };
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
    // A blank name returns the preview to its chat's name, or its process's.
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
  const actionClass =
    "mobile-tap-target flex items-center justify-center rounded p-1 text-muted-foreground opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 hover:text-sidebar-foreground disabled:hidden [@media(hover:none)]:opacity-100";
  const previewRow = (preview: DiscoveredPreview) => {
    const usage = previewUsage(preview.process);
    const pinnedAs = previewPin(pins.workspace, preview.port);
    const owner = previewOwner(preview);
    return (
      <li key={preview.id} className="group flex min-w-0 items-center">
        {!compact && renaming?.id === preview.id ? (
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
            className="mx-1 my-0.5 min-w-0 flex-1 rounded bg-background px-2 py-1 ring-1 ring-ring outline-none"
          />
        ) : (
          // How long it has run and what it holds show on hover, expanded or not.
          <SidebarTooltip
            content={
              <>
                <p className="flex gap-2 font-medium">
                  <span>{preview.name}</span>
                  <span className="opacity-75">:{preview.port}</span>
                </p>
                {chatNamed(preview.preview.sessionId) && (
                  <p>From {chatNamed(preview.preview.sessionId)?.name}</p>
                )}
                {usage.details.map((detail) => (
                  <p key={detail} className="opacity-75">
                    {detail}
                  </p>
                ))}
                {compact && usage.warning && <p>{usage.warning}</p>}
              </>
            }
          >
            <button
              type="button"
              aria-label={`Open preview: ${preview.name}`}
              onClick={() => open(preview)}
              className={
                compact
                  ? "sidebar-rail-control flex items-center justify-center rounded-md hover:bg-sidebar-accent"
                  : "flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-sidebar-accent"
              }
            >
              <span className="relative flex shrink-0">
                <ExternalLink className="size-4 text-muted-foreground" aria-hidden="true" />
                {compact && usage.warning && (
                  <span
                    aria-hidden="true"
                    className="absolute -top-0.5 -right-0.5 size-[5px] rounded-full bg-amber-500"
                  />
                )}
              </span>
              {!compact && <span className="min-w-0 flex-1 truncate">{preview.name}</span>}
            </button>
          </SidebarTooltip>
        )}
        {!compact && renaming?.id !== preview.id && usage.warning && (
          <SidebarTooltip content={usage.warning}>
            <span
              role="img"
              tabIndex={0}
              aria-label={usage.warning}
              data-preview-warning
              className="mr-0.5 flex shrink-0 rounded p-1 text-amber-500 outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <TriangleAlert className="size-3.5" aria-hidden="true" />
            </span>
          </SidebarTooltip>
        )}
        {!compact && renaming?.id !== preview.id && (
          <>
            <SidebarTooltip content="Rename">
              <button
                type="button"
                aria-label={`Rename ${preview.name}`}
                disabled={!renamable}
                onClick={() => {
                  setError(null);
                  setRenaming({ id: preview.id, value: preview.name });
                }}
                className={actionClass}
              >
                <Pencil className="size-3.5" aria-hidden="true" />
              </button>
            </SidebarTooltip>
            <SidebarTooltip content="Stop">
              <button
                type="button"
                aria-label={`Stop ${preview.name}`}
                disabled={!supported || !!preview.process.stopBlocked}
                onClick={() => {
                  setError(null);
                  setStopping(preview.process);
                }}
                className={actionClass}
              >
                <Square className="size-3.5" aria-hidden="true" />
              </button>
            </SidebarTooltip>
            <PinButton
              name={preview.name}
              pinned={!!pinnedAs}
              disabled={!pins.supported || (!pinnedAs && !owner)}
              className={actionClass}
              onClick={() =>
                pinAction(
                  pinnedAs
                    ? pins.unpin(pinnedAs.project.id, pinnedAs.pin.id)
                    : owner
                      ? pins.pinPreview(owner.id, preview.port, preview.name)
                      : Promise.resolve(),
                  "Could not change the pin.",
                )
              }
            />
          </>
        )}
      </li>
    );
  };
  const pinnedRows = pinned.flatMap(({ project, pin }) => {
    if (pin.kind === "preview") {
      const live = running.get(pin.port);
      if (live) return [previewRow(live)];
      if (compact) return [];
      // Its server has stopped: listed, quieter, so it can be found again or unpinned.
      return [
        <li key={pin.id} className="group flex min-w-0 items-center">
          <SidebarTooltip content={`Not running. Port ${pin.port}`}>
            <span
              aria-label={`${pin.name}, not running`}
              className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-muted-foreground"
            >
              <ExternalLink className="size-4 shrink-0" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate">{pin.name}</span>
            </span>
          </SidebarTooltip>
          <PinButton
            name={pin.name}
            pinned
            disabled={!pins.supported}
            className={actionClass}
            onClick={() => pinAction(pins.unpin(project.id, pin.id), "Could not unpin.")}
          />
        </li>,
      ];
    }
    if (compact) return [];
    const name = pin.path.split("/").pop() ?? pin.path;
    const origin = activity && artifactOrigin(activity.origins, project.id, pin.path);
    const chat = chatNamed(origin?.sessionId);
    return [
      <li key={pin.id} className="group flex min-w-0 items-center">
        <SidebarTooltip
          content={
            <>
              <p className="font-medium">{pin.path}</p>
              <p className="opacity-75">{project.name}</p>
              {chat && <p>From {chat.name}</p>}
            </>
          }
        >
          <button
            type="button"
            aria-label={`Open file: ${name}`}
            aria-description={chat ? `From ${chat.name}` : undefined}
            data-artifact-file={pin.path}
            data-artifact-chat={chat?.id}
            onClick={() =>
              chat && onOpenBeside
                ? onOpenBeside(chat.id, project.id, pin.path)
                : onOpenFile(project.id, pin.path)
            }
            className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-sidebar-accent"
          >
            <FileTypeIcon path={pin.path} className="size-4 shrink-0" />
            <span className="min-w-0 flex-1 truncate">{name}</span>
          </button>
        </SidebarTooltip>
        <PinButton
          name={name}
          pinned
          disabled={!pins.supported}
          className={actionClass}
          onClick={() => pinAction(pins.unpin(project.id, pin.id), "Could not unpin.")}
        />
      </li>,
    ];
  });
  const list = (
    <ul className="mt-1 space-y-0.5">
      {pinnedRows}
      {recentShown.map(previewRow)}
      {!compact && recent.length > RECENT_ARTIFACTS && (
        <li>
          {/* Quiet as Overview's "Show all", in the rows' text column. */}
          <button
            type="button"
            aria-expanded={allRecent}
            onClick={() => setAllRecent(!allRecent)}
            className="flex h-7 w-full items-center rounded-md pr-2 pl-8 text-left text-xs text-muted-foreground hover:bg-sidebar-accent/70 hover:text-sidebar-foreground"
          >
            {allRecent ? "Show fewer" : "Show all"}
          </button>
        </li>
      )}
    </ul>
  );
  const empty = !pinnedRows.length && !recent.length;
  const dialog = (
    <StopProcessDialog
      connection={connection}
      process={stopping}
      supported={supported}
      onClose={() => setStopping(null)}
      onStopped={() => {
        setStopping(null);
        void refresh();
      }}
    />
  );
  if (compact) return empty ? null : <section aria-label="Artifacts">{list}</section>;
  return (
    <SidebarSection title="Artifacts">
      {dialog}
      {empty ? null : list}
      {empty && (
        <SidebarEmpty>
          {loading ? "Discovering previews…" : "No previews from your chats, and nothing pinned."}
        </SidebarEmpty>
      )}
      {error && <SidebarEmpty tone="alert">{error}</SidebarEmpty>}
    </SidebarSection>
  );
}

/** Pins an artifact to the sidebar's Artifacts, or unpins it. */
export function PinButton({
  name,
  pinned,
  disabled,
  className,
  onClick,
}: {
  name: string;
  pinned: boolean;
  disabled: boolean;
  className: string;
  onClick: () => void;
}) {
  return (
    <SidebarTooltip content={pinned ? "Unpin" : "Pin to Artifacts"}>
      <button
        type="button"
        aria-label={`${pinned ? "Unpin" : "Pin"} ${name}`}
        aria-pressed={pinned}
        disabled={disabled}
        onClick={onClick}
        className={className}
      >
        {pinned ? (
          <PinOff className="size-3.5" aria-hidden="true" />
        ) : (
          <Pin className="size-3.5" aria-hidden="true" />
        )}
      </button>
    </SidebarTooltip>
  );
}
