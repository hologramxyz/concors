import { EmptyState } from "@/components/ui/empty-state";
import { useContext, useEffect, useState } from "react";
import { Pin, X } from "lucide-react";
import {
  AGENT_SESSION_LIMIT,
  AGENT_SESSION_WARNING,
  type AgentInfo,
  type RetiredAgent,
  type WorkspaceSnapshot,
} from "@concors/protocol";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { Button } from "@/components/ui/button";
import { SidebarCard, SidebarCardPlace } from "@/components/ui/sidebar-card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { shownSessions } from "@/terminal/background-terminals";
import { shortAge } from "@/lib/format-date";
import { useMinuteClock } from "@/workspace/sidebar-rows";
import { chatName, type ChatActions } from "./chat-actions";
import { Checkbox } from "@/components/ui/choice";

const ACTIVE = ["starting", "working", "needs_input"];

const errorText = (cause: unknown, fallback: string) =>
  cause instanceof Error ? cause.message : fallback;

/** A chat's workspace by name, open or closed. */
const workspaceName = (
  workspace: Pick<WorkspaceSnapshot, "projects" | "closedProjects"> | null,
  id: string,
) =>
  [...(workspace?.projects ?? []), ...(workspace?.closedProjects ?? [])].find(
    (project) => project.id === id,
  )?.name ?? "Unavailable project";

/** The chat a delete was asked for: its ID, and its name as the menu showed it. */
export interface ChatToDelete {
  readonly id: string;
  readonly name: string;
}

/**
 * Confirms deleting `chat`, which `onConfirm` then deletes (with a moment to undo). Mount it keyed
 * by the chat's ID, so it can only ever confirm the chat it was opened for.
 */
export function DeleteChatDialog({
  chat,
  open,
  canDelete,
  onConfirm,
  onClose,
}: {
  chat: ChatToDelete | null;
  open: boolean;
  canDelete: boolean;
  onConfirm: (chat: ChatToDelete) => void;
  /** Called with the ID it was confirming, so it can never close another chat's dialog. */
  onClose: (id: string) => void;
}) {
  const close = () => {
    if (chat) onClose(chat.id);
  };
  return (
    <Dialog open={open && !!chat} onOpenChange={(next) => !next && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete “{chat?.name}”?</DialogTitle>
          <DialogDescription>You’ll have a few seconds to undo.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={close}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={!canDelete}
            onClick={() => {
              if (!chat) return;
              close();
              onConfirm(chat);
            }}
          >
            Delete
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function snoozedAt(key: string): number {
  try {
    return Number(localStorage.getItem(key)) || 0;
  } catch {
    return 0;
  }
}

/**
 * A card at the foot of the sidebar once the machine holds AGENT_SESSION_WARNING chats. Its × and
 * "Done" in the review hide it until the machine reaches capacity.
 */
export function ChatLimitBanner({
  scope,
  workspace,
  chats,
  actions,
}: {
  scope: string;
  workspace: Pick<WorkspaceSnapshot, "projects"> | null;
  chats: readonly AgentInfo[];
  actions: ChatActions | null;
}) {
  const [reviewing, setReviewing] = useState(false);
  const [reviews, setReviews] = useState(0);
  const key = "concors.chatLimitKeptAt:" + scope;
  const [keptAt, setKeptAt] = useState(() => snoozedAt(key));
  const threshold =
    chats.length >= AGENT_SESSION_LIMIT ? AGENT_SESSION_LIMIT : AGENT_SESSION_WARNING;
  const near = chats.length >= threshold && keptAt < threshold;
  if (!actions) return null;
  const dismiss = () => {
    try {
      localStorage.setItem(key, String(threshold));
    } catch {
      // Hidden for this window only.
    }
    setKeptAt(threshold);
  };
  return (
    <>
      <SidebarCardPlace show={near}>
        <SidebarCard
          role="status"
          title={`${chats.length} of ${AGENT_SESSION_LIMIT} chats saved`}
          description="At the limit, new chats can replace the oldest closed chats."
          action={
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setReviews((count) => count + 1);
                setReviewing(true);
              }}
            >
              Review chats
            </Button>
          }
          onDismiss={dismiss}
        />
      </SidebarCardPlace>
      <ReviewChatsDialog
        key={reviews}
        open={reviewing}
        onOpenChange={setReviewing}
        workspace={workspace}
        chats={chats}
        actions={actions}
        onDone={() => {
          dismiss();
          setReviewing(false);
        }}
      />
    </>
  );
}

/**
 * Closed, unpinned chats, oldest first. Pinning a chat protects it and removes it from the list.
 */
function ReviewChatsDialog({
  open,
  onOpenChange,
  workspace,
  chats,
  actions,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspace: Pick<WorkspaceSnapshot, "projects"> | null;
  chats: readonly AgentInfo[];
  actions: ChatActions;
  onDone: () => void;
}) {
  const shown = shownSessions(workspace);
  const closed = chats
    .filter(
      (chat) =>
        !shown.has(chat.id) &&
        !chat.pinned &&
        !chat.personalBot &&
        !chat.pending?.length &&
        !chat.queue?.length &&
        !ACTIVE.includes(chat.status),
    )
    .sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const now = useMinuteClock();
  const projectName = (id: string) => workspaceName(workspace, id);
  const chosen = closed.filter((chat) => selected.has(chat.id));
  const run = (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    work()
      .catch((cause: unknown) => setError(errorText(cause, "Could not change the chats.")))
      .finally(() => setBusy(false));
  };
  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Review chats</DialogTitle>
          <DialogDescription>
            This machine has {chats.length} of {AGENT_SESSION_LIMIT} chats.{" "}
            {closed.length
              ? "Pin chats to keep them, or select chats to delete."
              : "Close a chat or unpin one to make room."}
          </DialogDescription>
        </DialogHeader>
        {closed.length === 0 ? (
          <EmptyState compact title="No closed chats to review" inset="flush" />
        ) : (
          <ul aria-label="Closed chats" className="-mx-2 max-h-80 space-y-0.5 overflow-y-auto">
            {closed.map((chat) => (
              <li
                key={chat.id}
                data-agent-id={chat.id}
                className="flex items-center gap-2 rounded-md px-2 py-1 text-ui hover:bg-muted/70"
              >
                <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
                  <Checkbox
                    checked={selected.has(chat.id)}
                    disabled={busy}
                    onChange={(event) => {
                      const next = new Set(selected);
                      if (event.currentTarget.checked) next.add(chat.id);
                      else next.delete(chat.id);
                      setSelected(next);
                    }}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{chatName(chat)}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {projectName(chat.projectId)}
                    </span>
                  </span>
                </label>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                  {shortAge(chat.updatedAt, now)}
                </span>
                <SidebarTooltip place="menu" content="Pin to keep">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Pin ${chatName(chat)}`}
                    className="text-muted-foreground"
                    disabled={busy}
                    onClick={() => run(() => actions.pin(chat, true))}
                  >
                    <Pin />
                  </Button>
                </SidebarTooltip>
              </li>
            ))}
          </ul>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={onDone}>
            Done
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={busy || chosen.length === 0}
            onClick={() =>
              run(async () => {
                for (const chat of chosen) await actions.remove(chat.id);
                onOpenChange(false);
              })
            }
          >
            Delete selected{chosen.length ? ` (${chosen.length})` : ""}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * One line after the machine removed old chats to make room for a new one, with the list a click
 * away.
 */
export function RetiredChatsNotice({
  workspace,
}: {
  workspace: Pick<WorkspaceSnapshot, "projects"> | null;
}) {
  const connection = useContext(TerminalConnectionContext);
  const [retired, setRetired] = useState<readonly RetiredAgent[]>([]);
  const [listing, setListing] = useState(false);
  useEffect(
    () =>
      connection?.onAgent((event) => {
        if (event.type === "agent.list" && event.retired?.length) {
          setRetired(event.retired);
          setListing(false);
        }
      }),
    [connection],
  );
  useEffect(() => {
    if (!retired.length || listing) return;
    const timer = setTimeout(() => setRetired([]), 10_000);
    return () => clearTimeout(timer);
  }, [retired, listing]);
  if (!retired.length) return null;
  const projectName = (id: string) => workspaceName(workspace, id);
  const dismiss = () => {
    setRetired([]);
    setListing(false);
  };
  return (
    <>
      {!listing && (
        <div
          role="status"
          className="fixed top-14 left-1/2 z-50 flex max-w-[90vw] -translate-x-1/2 items-center gap-3 rounded-md ds-glass p-3 text-ui duration-200 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-top-2"
        >
          <span className="min-w-0 truncate">
            Removed {retired.length} old {retired.length === 1 ? "chat" : "chats"}
          </span>
          <Button type="button" variant="ghost" onClick={() => setListing(true)}>
            See which
          </Button>
          <SidebarTooltip place="above" content="Dismiss">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Dismiss"
              className="text-muted-foreground"
              onClick={dismiss}
            >
              <X />
            </Button>
          </SidebarTooltip>
        </div>
      )}
      <Dialog open={listing} onOpenChange={(open) => !open && dismiss()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Removed chats</DialogTitle>
            <DialogDescription>
              The oldest closed chats made room for a new one. Pin a chat to keep it.
            </DialogDescription>
          </DialogHeader>
          <ul className="max-h-80 space-y-1 overflow-y-auto">
            {retired.map((chat) => (
              <li key={chat.id} className="text-ui">
                <span className="block truncate">{chat.name}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {projectName(chat.projectId)}
                </span>
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>
    </>
  );
}
