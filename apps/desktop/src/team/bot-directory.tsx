import { useState, useSyncExternalStore, type ReactNode } from "react";
import { Lock, Pencil, Pin, Plus, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { cn } from "cn";
import { useTeam, useTeamDraft } from "./state";
import { shortAge } from "@/lib/format-date";
import { useMinuteClock } from "@/workspace/sidebar-rows";
import { BotTrio } from "./avatars";
import { usePreview, type PreviewSource } from "./bot-previews";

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
  preview: PreviewSource;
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

function Preview({ entry, draft }: { entry: BotEntry; draft: NonNullable<BotEntry["draft"]> }) {
  const [message] = useTeamDraft(draft.team, draft.room, null);
  const last = usePreview(entry.preview);
  const text = message ? "Draft — " + message.text.slice(0, 200) : last;
  // Only a line that was not there yet fades in; one that was, or that changes, is just there.
  const [late] = useState(text === "");
  if (text === null) return null;
  return (
    <span
      aria-hidden="true"
      data-bot-preview={text ? "" : "loading"}
      className="block truncate text-xs text-fg-secondary group-hover/bot-row:text-fg-primary"
    >
      {text ? (
        <span
          className={cn(
            late &&
              "animate-in duration-(--ds-motion-duration-base) ease-ds-out fade-in-0 motion-reduce:duration-(--ds-motion-duration-fast)",
          )}
        >
          {text}
        </span>
      ) : (
        // Its line is kept while the text is on its way, so nothing moves when it is there.
        "\u00a0"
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
  onCreate,
  connects,
  pins,
  locked,
  footer,
}: {
  entries: BotEntry[];
  total?: number;
  busy: boolean;
  error: string;
  openChat: (entry: BotEntry) => void;
  scopeOf: (entry: BotEntry) => string;
  /** With no bot yet, the panel's middle offers the first one. */
  onCreate?: (() => void) | undefined;
  /** New bot can connect Devin or Grok Bot here, so the offer may say so. */
  connects?: boolean;
  /** Along the top right, a bot is pinned to the bar from its row. `full`: no room for another. */
  pins?: { pinned: string[]; full: boolean; toggle: (key: string) => void } | undefined;
  /** Why a row cannot be picked just now (a bot with no settings, while managing), if it cannot. */
  locked?: ((entry: BotEntry) => string | undefined) | undefined;
  /** The list's own actions, after its bots. */
  footer?: ReactNode;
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
      <div
        className={cn(
          "min-h-0 space-y-px overflow-auto px-ds-2 pb-ds-2",
          // The first bot's offer sits in the middle of whatever room the panel has.
          !total && onCreate && "flex flex-1 flex-col",
        )}
      >
        {error && (
          <p role="alert" className="px-ds-2 py-ds-2 text-xs text-status-danger">
            {error}
          </p>
        )}
        {!matching.length &&
          (!total && onCreate ? (
            <EmptyState
              raised
              className="py-ds-8"
              graphic={<BotTrio />}
              title="No bots yet"
              description={
                connects ? "Create a bot, or connect Devin or Grok Bot." : "Create your first bot."
              }
              action={
                <Button size="xl" disabled={busy} onClick={onCreate}>
                  <Plus />
                  New bot
                </Button>
              }
            />
          ) : (
            <EmptyState
              compact
              title={
                entries.length ? "No matching bots" : total ? "All bots are open" : "No bots yet"
              }
            />
          ))}
        {matching.map((entry) => {
          const pinned = !!pins?.pinned.includes(entry.key);
          const row = (
            <button
              type="button"
              key={entry.key}
              disabled={busy || !!locked?.(entry)}
              title={locked?.(entry)}
              aria-description={
                [
                  entry.needsYou ? "Needs you" : entry.unread ? "Unread" : "",
                  entry.privateBot ? "Private bot. Only you can use it." : "",
                ]
                  .filter(Boolean)
                  .join(". ") || undefined
              }
              onClick={() => openChat(entry)}
              className="group/bot-row flex min-h-(--ds-size-touch) w-full min-w-0 flex-1 items-center gap-ds-3 rounded-ds-sm px-ds-2 py-ds-1 text-left text-ui outline-none hover:bg-fill-hover focus-visible:ring-1 focus-visible:ring-focus"
            >
              {entry.avatar}
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{entry.name}</span>
                {entry.draft && <Preview entry={entry} draft={entry.draft} />}
              </span>
              {scopeOf(entry) && (
                <span className="max-w-[45%] truncate text-xs text-fg-secondary group-hover/bot-row:text-fg-primary">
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
                <span
                  aria-hidden="true"
                  className="text-xs text-fg-secondary tabular-nums group-hover/bot-row:text-fg-primary"
                >
                  {shortAge(new Date(entry.lastActive).toISOString(), now)}
                </span>
              )}
              {entry.starred && <Star className="size-ds-icon-xs fill-current" />}
              {(entry.needsYou || entry.unread) && <BotDot needsYou={entry.needsYou} />}
            </button>
          );
          if (!pins) return row;
          const label = pinned ? "Unpin " + entry.name : "Pin " + entry.name;
          return (
            <div key={entry.key} className="flex items-center gap-ds-1">
              {row}
              <Button
                variant="ghost"
                size="icon"
                aria-label={label}
                aria-pressed={pinned}
                title={!pinned && pins.full ? "Unpin a bot first" : label}
                disabled={!pinned && pins.full}
                className={cn(!pinned && "text-fg-secondary")}
                onClick={() => pins.toggle(entry.key)}
              >
                <Pin className={cn(pinned && "fill-current")} />
              </Button>
            </div>
          );
        })}
        {footer}
      </div>
    </>
  );
}
