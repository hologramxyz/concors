import { useState } from "react";
import type { TeamView } from "@concors/api-client";
import { ChevronRight, Hash, Lock, Plus } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { api } from "@/auth/api";
import { describeAuthError } from "@/auth/auth-state";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useTeam } from "./state";
import { BotSharing } from "./who-has-access";

export function BotAccess({ bot, view }: { bot: TeamView["bots"][number]; view: TeamView }) {
  const { user, team, data, go } = useTeam();
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");
  const owner = bot.owner === user;
  const channels = view.rooms.filter((room) => room.kind === "channel");
  const joined = channels.filter((room) => room.bots.includes(bot.id));
  const available = channels.filter((room) => !room.bots.includes(bot.id));

  async function add(roomId: string) {
    if (!team || !owner || adding) return;
    setAdding(true);
    setError("");
    try {
      await api.teamCommand(team.id, { kind: "add", roomId, bots: [bot.id], people: [] });
      await data.refresh();
    } catch (err) {
      setError(describeAuthError(err));
    } finally {
      setAdding(false);
    }
  }

  return (
    <div className="space-y-6">
      <BotSharing bot={bot} />
      <section className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-medium">Channels</h3>
          {owner && available.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="md" variant="outline" disabled={adding}>
                  <Plus /> {adding ? "Adding…" : "Add to channel"}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64">
                {available.map((channel) => (
                  <DropdownMenuItem key={channel.id} onSelect={() => void add(channel.id)}>
                    {channel.visibility === "private" ? <Lock /> : <Hash />}
                    <span className="truncate">{channel.name}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
        {joined.length > 0 ? (
          <div className="space-y-px">
            {joined.map((channel) => (
              <button
                key={channel.id}
                type="button"
                onClick={() => go("room", channel.id)}
                className="flex min-h-(--ds-size-row) w-full items-center gap-ds-2 rounded-ds-md px-ds-3 text-left transition-colors duration-(--ds-motion-duration-fast) outline-none hover:bg-fill-hover focus-visible:ring-1 focus-visible:ring-focus"
              >
                {channel.visibility === "private" ? (
                  <Lock
                    aria-label="Private"
                    className="size-ds-icon-sm shrink-0 text-fg-secondary"
                  />
                ) : (
                  <Hash className="size-ds-icon-sm shrink-0 text-fg-secondary" />
                )}
                <span className="min-w-0 flex-1 truncate">{channel.name}</span>
                <ChevronRight className="size-ds-icon-sm text-fg-secondary" />
              </button>
            ))}
          </div>
        ) : (
          <EmptyState compact title="No channels yet" />
        )}
        {error && (
          <p role="alert" className="text-status-danger">
            {error}
          </p>
        )}
      </section>
    </div>
  );
}
