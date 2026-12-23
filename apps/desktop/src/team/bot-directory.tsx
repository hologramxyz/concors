import { useState, useSyncExternalStore, type ReactNode } from "react";
import { Lock, Pencil, Plus, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { cn } from "cn";
import { useTeam, useTeamDraft } from "./state";
import type { DaemonConnection } from "@concors/daemon-client";
import { useCachedMessage } from "@/agents/conversation";
import { useApiResource } from "@/data/api-resource";
import { api } from "@/auth/api";
import { shortAge } from "@/lib/format-date";
import { stripMarkdown } from "@/personal/brief";
import { useMinuteClock } from "@/workspace/sidebar-rows";

export interface BotEntry {
  key: string;
  name: string;
  scope: string;
  avatar: ReactNode;
  needsYou: boolean;
  unread: boolean;
  starred: boolean;
  draft: { team: string; room: string } | undefined;
  lastActive: number;
  local?: { connection: DaemonConnection | null; session: string };
  privateBot?: boolean;
  indexed: boolean;
  enter: () => Promise<string | undefined>;
  expand: (room?: string) => void;
  chat: () => ReactNode;
}

export function NewBot({ busy, onCreate }: { busy: boolean; onCreate: () => void }) {
  return (
    <Button
      variant="ghost"
      size="icon-lg"
      aria-label="New bot"
      title="New bot"
      disabled={busy}
      onClick={onCreate}
    >
      <Plus />
    </Button>
  );
}

export function BotDot({ needsYou, place }: { needsYou: boolean; place?: string }) {
  return (
    <span
      aria-hidden="true"
      title={needsYou ? "Needs you" : "Unread"}
      className={cn(
        // The design system's marks: attention for needs you, ink for something new. On a
        // launcher it is IconBadge's 6px dot; in a row, beside the name, the larger one.
        place ? "size-[6px]" : "size-ds-2",
        "shrink-0 rounded-full",
        needsYou ? "bg-attention-mark" : "bg-primary",
        // No ring on a launcher: the dot touches nothing but the launcher's own glass, which shows
        // up to it in every state (hover, pressed, dark), where a painted ring of see-through glass
        // would double it into a halo. Where it sits is the launcher's to say.
        place && cn("absolute", place),
      )}
    />
  );
}

function DraftMark({ team, room }: { team: string; room: string }) {
  const { drafts } = useTeam();
  const draft = useSyncExternalStore(drafts.subscribe, () => drafts.hasDraft(team, room));
  return draft ? (
    <span title="Unsent draft">
      <Pencil className="size-ds-icon-xs" />
    </span>
  ) : null;
}

function preview(text: string) {
  return stripMarkdown(text.slice(0, 200).trim().split("\n")[0] ?? "");
}

function LocalLine({ local }: { local: NonNullable<BotEntry["local"]> }) {
  const message = useCachedMessage(local.connection, local.session);
  return message && preview(message.text);
}

function RoomLine({ team, room, lastActive }: { team: string; room: string; lastActive: number }) {
  // Subscribe to the existing conversation cache only. Never request every DM for this list.
  const { data } = useApiResource(
    "team-room:" + team + ":" + room,
    () => api.teamRoom(team, room),
    { enabled: false },
  );
  const last = data?.messages.at(-1);
  return last && Date.parse(last.createdAt) >= lastActive ? preview(last.text) : null;
}

function Preview({ entry, draft }: { entry: BotEntry; draft: NonNullable<BotEntry["draft"]> }) {
  const [message] = useTeamDraft(draft.team, draft.room, null);
  return (
    <span aria-hidden="true" className="block truncate text-xs text-fg-secondary empty:hidden">
      {message ? (
        "Draft — " + message.text.slice(0, 200)
      ) : entry.local ? (
        !entry.unread && <LocalLine local={entry.local} />
      ) : (
        <RoomLine {...draft} lastActive={entry.lastActive} />
      )}
    </span>
  );
}

// `total`: how many bots the person has, listed or not (a bot whose chat is open is not).
export function BotDirectory({
  entries,
  total = entries.length,
  busy,
  error,
  openChat,
  scopeOf,
}: {
  entries: BotEntry[];
  total?: number;
  busy: boolean;
  error: string;
  openChat: (entry: BotEntry) => void;
  scopeOf: (entry: BotEntry) => string;
}) {
  const now = useMinuteClock();
  const [query, search] = useState("");
  const term = query.trim().toLowerCase();
  const matching = entries.filter((entry) => entry.name.toLowerCase().includes(term));
  return (
    <>
      {/* By how many bots there are, not how many are left in the list, so the panel keeps its
          shape as their chats open. */}
      {(total > 1 || query) && (
        <div className="px-ds-3 pb-ds-2">
          <Input
            type="search"
            size="lg"
            aria-label="Search bots"
            placeholder="Search bots"
            value={query}
            onChange={(event) => search(event.target.value)}
          />
        </div>
      )}
      <div className="min-h-0 space-y-px overflow-auto px-ds-2 pb-ds-2">
        {error && (
          <p role="alert" className="px-ds-2 py-ds-2 text-xs text-status-danger">
            {error}
          </p>
        )}
        {!matching.length && (
          <EmptyState
            compact
            title={
              entries.length ? "No matching bots" : total ? "All bots are open" : "No bots yet"
            }
          />
        )}
        {matching.map((entry) => (
          <button
            type="button"
            key={entry.key}
            disabled={busy}
            aria-description={
              [
                entry.needsYou ? "Needs you" : entry.unread ? "Unread" : "",
                entry.privateBot ? "Private bot. Only you can use it." : "",
              ]
                .filter(Boolean)
                .join(". ") || undefined
            }
            onClick={() => openChat(entry)}
            className="flex min-h-(--ds-size-touch) w-full items-center gap-ds-3 rounded-ds-sm px-ds-2 py-ds-1 text-left text-ui outline-none hover:bg-fill-hover focus-visible:ring-1 focus-visible:ring-focus"
          >
            {entry.avatar}
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{entry.name}</span>
              {entry.draft && <Preview entry={entry} draft={entry.draft} />}
            </span>
            {scopeOf(entry) && (
              <span className="max-w-[45%] truncate text-xs text-fg-secondary">
                {scopeOf(entry)}
              </span>
            )}
            {entry.privateBot && (
              <span
                title="Only you can use this bot. It can’t join team channels."
                aria-hidden="true"
              >
                <Lock className="size-ds-icon-xs text-fg-secondary" />
              </span>
            )}
            {entry.draft && <DraftMark {...entry.draft} />}
            {entry.lastActive > 0 && (
              <span aria-hidden="true" className="text-xs text-fg-secondary tabular-nums">
                {shortAge(new Date(entry.lastActive).toISOString(), now)}
              </span>
            )}
            {entry.starred && <Star className="size-ds-icon-xs fill-current" />}
            {(entry.needsYou || entry.unread) && <BotDot needsYou={entry.needsYou} />}
          </button>
        ))}
      </div>
    </>
  );
}
