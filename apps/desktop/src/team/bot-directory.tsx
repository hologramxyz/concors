import { useState, useSyncExternalStore, type ReactNode } from "react";
import { Lock, Pencil, Plus, Star, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { cn } from "cn";
import { useTeam } from "./state";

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
  indexed: boolean;
  enter: () => Promise<string | undefined>;
  expand: (room?: string) => void;
  chat: () => ReactNode;
}

export function NewBot({
  personal,
  team,
  busy,
  close,
}: {
  personal: boolean;
  team: boolean;
  busy: boolean;
  close: () => void;
}) {
  const { go, goSolo } = useTeam();
  if (!personal && !team) return null;
  function create(privateBot: boolean) {
    close();
    if (privateBot) goSolo("bot");
    else go("bot");
  }
  const choose = personal && team;
  const trigger = (
    <Button
      variant="ghost"
      size="md"
      disabled={busy}
      onClick={choose ? undefined : () => create(personal)}
    >
      <Plus />
      New bot
    </Button>
  );
  if (!choose) return trigger;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-max">
        <DropdownMenuItem
          className="whitespace-nowrap"
          aria-label="Personal bot"
          onSelect={() => create(true)}
        >
          <Lock /> Personal
        </DropdownMenuItem>
        <DropdownMenuItem
          className="whitespace-nowrap"
          aria-label="Team bot"
          onSelect={() => create(false)}
        >
          <Users /> Team
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function BotDot({ needsYou, floating }: { needsYou: boolean; floating?: boolean }) {
  return (
    <span
      aria-hidden="true"
      title={needsYou ? "Needs you" : "Unread"}
      className={cn(
        "size-ds-2 shrink-0 rounded-full",
        needsYou ? "bg-attention-mark" : "bg-fg-primary",
        floating && "absolute top-0 right-0 ring-2 ring-surface",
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

export function BotDirectory({
  entries,
  busy,
  error,
  openChat,
  scopeOf,
}: {
  entries: BotEntry[];
  busy: boolean;
  error: string;
  openChat: (entry: BotEntry) => void;
  scopeOf: (entry: BotEntry) => string;
}) {
  const [query, search] = useState("");
  const term = query.trim().toLowerCase();
  const matching = entries.filter((entry) => entry.name.toLowerCase().includes(term));
  return (
    <>
      {(entries.length > 3 || query) && (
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
          <EmptyState compact title={entries.length ? "No matching bots" : "No bots yet"} />
        )}
        {matching.map((entry) => (
          <button
            type="button"
            key={entry.key}
            disabled={busy}
            aria-description={entry.needsYou ? "Needs you" : entry.unread ? "Unread" : undefined}
            onClick={() => openChat(entry)}
            className="flex min-h-(--ds-size-touch) w-full items-center gap-ds-3 rounded-ds-sm px-ds-2 py-ds-1 text-left text-ui outline-none hover:bg-fill-hover focus-visible:ring-1 focus-visible:ring-focus"
          >
            {entry.avatar}
            <span className="flex-1 truncate font-medium">{entry.name}</span>
            {scopeOf(entry) && (
              <span className="max-w-[45%] truncate text-xs text-fg-secondary">
                {scopeOf(entry)}
              </span>
            )}
            {entry.draft && <DraftMark {...entry.draft} />}
            {entry.starred && <Star className="size-ds-icon-xs fill-current" />}
            {(entry.needsYou || entry.unread) && <BotDot needsYou={entry.needsYou} />}
          </button>
        ))}
      </div>
    </>
  );
}
