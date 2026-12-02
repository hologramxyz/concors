import { Lock, MessageSquare } from "lucide-react";
import type { DmCard } from "@concors/api-client";
import { changedFilesLabel, dmCardStatusLabel } from "@concors/protocol";
import { AgentLoadingIcon } from "@/agents/activity";
import { SidebarDot } from "@/workspace/sidebar-tabs";
import { cardKey } from "./chat-panel-state";

/**
 * A chat shown live in a message: its name, how far it got (Working, Needs you, Done) and the files
 * it changed, kept current by the machine it runs on. Opening it needs access to that chat; a
 * reader without it sees only that it is private, never its name.
 */
export function SessionCard({
  card,
  open = false,
  onOpen,
}: {
  card: DmCard;
  /** Its chat is open beside the conversation; clicking again closes it. */
  open?: boolean;
  onOpen: (card: Extract<DmCard, { access: "open" }>) => void;
}) {
  if (card.access === "private")
    return (
      <div
        data-session-card="private"
        className="flex w-full max-w-md items-center gap-3 rounded-lg border bg-background px-3 py-2.5"
      >
        <Lock className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">Private chat</p>
          <p className="text-xs text-muted-foreground">It is not shared with you.</p>
        </div>
      </div>
    );
  const status = dmCardStatusLabel(card.status);
  return (
    <button
      type="button"
      data-session-card={card.status}
      data-chat-key={cardKey(card)}
      onClick={() => onOpen(card)}
      aria-label={`${card.name}, ${status}. ${open ? "Close chat" : "Open chat"}`}
      aria-expanded={open}
      className={`flex w-full max-w-md items-center gap-3 rounded-lg border px-3 py-2.5 text-left hover:bg-accent/40 ${open ? "bg-accent/40" : "bg-background"}`}
    >
      <MessageSquare className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{card.name}</p>
        <p className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
          <span>{status}</span>
          {card.filesChanged > 0 && <span>{changedFilesLabel(card.filesChanged)}</span>}
        </p>
      </div>
      <span className="flex size-4 shrink-0 items-center justify-center" aria-hidden="true">
        {card.status === "working" ? (
          <AgentLoadingIcon className="size-3.5" />
        ) : (
          <SidebarDot dot={card.status === "needs_you" ? "attention" : "done"} />
        )}
      </span>
    </button>
  );
}
