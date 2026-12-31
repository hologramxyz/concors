import { useState, useSyncExternalStore, type ReactNode } from "react";
import { Lock, Pencil, Plus, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { cn } from "cn";
import { useTeam, useTeamDraft } from "./state";
import { shortAge } from "@/lib/format-date";
import { useMinuteClock } from "@/workspace/sidebar-rows";
import { BotTrio } from "./avatars";
import { matchBots } from "./bot-connect";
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
      className="block truncate text-xs text-fg-secondary"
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

export function BotSearch({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <Input
      type="search"
      size="lg"
      aria-label="Search bots"
      placeholder="Search bots"
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

/** Beside a bot only this person can use. */
export function PrivateMark() {
  return (
    <span title="Only you can use this bot. It can’t join team channels." aria-hidden="true">
      <Lock className="size-ds-icon-xs text-fg-secondary" />
    </span>
  );
}

/** One bot of the Bots panel's list. */
function BotRow({
  entry,
  scope,
  busy,
  onOpen,
}: {
  entry: BotEntry;
  /** Which machine or team it is on, where its name alone does not say. */
  scope: string;
  busy: boolean;
  onOpen: () => void;
}) {
  const now = useMinuteClock();
  return (
    <button
      type="button"
      disabled={busy}
      aria-description={
        [
          entry.needsYou ? "Needs you" : entry.unread ? "Unread" : "",
          entry.privateBot ? "Private bot. Only you can use it." : "",
        ]
          .filter(Boolean)
          .join(". ") || undefined
      }
      onClick={onOpen}
      className="flex min-h-(--ds-size-touch) w-full items-center gap-ds-3 rounded-ds-sm px-ds-2 py-ds-1 text-left text-ui outline-none hover:bg-fill-hover focus-visible:ring-1 focus-visible:ring-focus"
    >
      {entry.avatar}
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{entry.name}</span>
        {entry.draft && <Preview entry={entry} draft={entry.draft} />}
      </span>
      {scope && <span className="max-w-[45%] truncate text-xs text-fg-secondary">{scope}</span>}
      {entry.privateBot && <PrivateMark />}
      {entry.draft && <DraftMark {...entry.draft} />}
      {entry.lastActive > 0 && (
        <span aria-hidden="true" className="text-xs text-fg-primary tabular-nums">
          {shortAge(new Date(entry.lastActive).toISOString(), now)}
        </span>
      )}
      {entry.starred && <Star className="size-ds-icon-xs fill-current" />}
      {(entry.needsYou || entry.unread) && <BotDot needsYou={entry.needsYou} />}
    </button>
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
}) {
  const [query, search] = useState("");
  const matching = matchBots(entries, query);
  return (
    <>
      {/* By how many bots there are, not how many are left in the list, so the panel keeps its
          shape as their chats open. */}
      {(total > 1 || query) && (
        <div className="px-ds-3 pb-ds-2">
          <BotSearch value={query} onChange={search} />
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
        {matching.map((entry) => (
          <BotRow
            key={entry.key}
            entry={entry}
            scope={scopeOf(entry)}
            busy={busy}
            onOpen={() => openChat(entry)}
          />
        ))}
      </div>
    </>
  );
}
