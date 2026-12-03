import { useEffect, useState } from "react";
import { Check, Hash, Plus } from "lucide-react";
import type { BrowseChannel } from "@concors/api-client";
import { api } from "@/auth/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NewChannelDialog } from "./dialogs";
import { useChannels } from "./use-channels";

/**
 * Browse channels: the team's public channels with their topic and size, to open, read and join.
 * Private channels are never listed here; the server leaves them out for anyone not in them.
 */
export function BrowseChannels() {
  const context = useChannels();
  const [channels, setChannels] = useState<BrowseChannel[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const [joining, setJoining] = useState<string | null>(null);
  const teamId = context?.team.id;
  useEffect(() => {
    if (!teamId) return;
    let current = true;
    void api
      .browseChannels(teamId)
      .then((list) => current && setChannels(list))
      .catch((cause: unknown) => {
        if (current) setError(cause instanceof Error ? cause.message : "Could not load channels");
      });
    return () => {
      current = false;
    };
  }, [teamId]);
  if (!context) return null;
  const needle = query.trim().toLowerCase();
  const shown = (channels ?? []).filter(
    (c) => !needle || c.name.includes(needle) || (c.topic ?? "").toLowerCase().includes(needle),
  );
  const join = async (id: string) => {
    setJoining(id);
    setError(null);
    try {
      await context.store.join(id);
      setChannels((list) => list?.map((c) => (c.id === id ? { ...c, joined: true } : c)) ?? null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not join");
    } finally {
      setJoining(null);
    }
  };
  return (
    <div className="mx-auto flex min-h-full w-full max-w-5xl flex-col px-4 py-6 sm:px-8 sm:py-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 data-page-title className="text-xl font-semibold">
            Browse channels
          </h2>
          <p className="mt-1 text-ui text-muted-foreground">
            Join a channel to post and get alerts. Private channels only show to their members.
          </p>
        </div>
        <Button onClick={() => setCreating(true)}>
          <Plus />
          New channel
        </Button>
      </div>
      <div className="mt-6 space-y-3">
        <Input
          aria-label="Find a channel"
          placeholder="Find a channel"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        {error && (
          <p role="alert" className="text-ui text-destructive">
            {error}
          </p>
        )}
        {!(channels === null && error) && (
          <article className="overflow-hidden rounded-lg border bg-background text-ui shadow-xs">
            {channels === null ? (
              <p className="px-4 py-3 text-muted-foreground">Loading channels…</p>
            ) : shown.length ? (
              <ul aria-label="Public channels" className="divide-y">
                {shown.map((channel) => (
                  <li key={channel.id} className="flex items-center gap-2 pr-3 hover:bg-muted/70">
                    <button
                      type="button"
                      onClick={() => context.onSelect(channel.id)}
                      className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-4 text-left"
                    >
                      <Hash className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{channel.name}</span>
                        <span className="flex min-w-0 gap-x-3 text-xs text-muted-foreground">
                          {channel.topic && (
                            <span className="min-w-0 truncate">{channel.topic}</span>
                          )}
                          <span className="shrink-0">
                            {channel.memberCount} {channel.memberCount === 1 ? "member" : "members"}
                          </span>
                        </span>
                      </span>
                    </button>
                    {channel.joined ? (
                      <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
                        <Check className="size-3.5" aria-hidden="true" />
                        Joined
                      </span>
                    ) : (
                      <Button
                        variant="outline"
                        aria-label={`Join ${channel.name}`}
                        disabled={joining === channel.id}
                        onClick={() => void join(channel.id)}
                      >
                        Join
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-4 py-3 text-muted-foreground">
                {needle ? "No channel matches." : "No public channels yet. Make the first one."}
              </p>
            )}
          </article>
        )}
      </div>
      {creating && <NewChannelDialog onClose={() => setCreating(false)} />}
    </div>
  );
}
