import { useState } from "react";
import type { TeamView } from "@concors/api-client";
import { cn } from "cn";
import { ChevronRight, Hash, Lock, Plus, Users } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { api } from "@/auth/api";
import { describeAuthError } from "@/auth/auth-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { settingsRow } from "@/views/settings-classes";
import { PageSection, SettingsCard } from "@/views/settings-primitives";
import { PersonAvatar } from "./avatars";
import { ShareBotDialog } from "./forms";
import { useTeam } from "./state";

export function BotAccess({ bot, view }: { bot: TeamView["bots"][number]; view: TeamView }) {
  const { user, team, data, go, place } = useTeam();
  const [sharing, setSharing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");
  const owner = bot.owner === user;
  const channels = view.rooms.filter((room) => room.kind === "channel");
  const joined = channels.filter((room) => room.bots.includes(bot.id));
  const available = channels.filter((room) => !room.bots.includes(bot.id));
  // Only the owner receives the full sharing list. A teammate can still see their own access.
  const people = new Set([bot.owner, ...bot.sharedWith, ...(bot.canDm && user ? [user] : [])]);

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
    <div>
      <PageSection
        narrow
        title="Channel access"
        description={
          place.solo
            ? "Only you can mention this bot in your personal channels."
            : `Anyone in these channels can mention @${bot.name}. Replies use the sender’s credits.`
        }
        action={
          owner &&
          available.length > 0 && (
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
          )
        }
      >
        <SettingsCard>
          {joined.map((channel) => (
            <button
              key={channel.id}
              type="button"
              onClick={() => go("room", channel.id)}
              className={cn(
                settingsRow,
                "w-full text-left transition-colors duration-(--ds-motion-duration-fast) outline-none hover:bg-fill-hover focus-visible:ring-1 focus-visible:ring-focus focus-visible:ring-inset",
              )}
            >
              {channel.visibility === "private" ? (
                <Lock aria-label="Private" className="size-ds-icon-sm shrink-0 text-fg-secondary" />
              ) : (
                <Hash className="size-ds-icon-sm shrink-0 text-fg-secondary" />
              )}
              <span className="min-w-0 flex-1 truncate">{channel.name}</span>
              <ChevronRight className="size-ds-icon-sm text-fg-secondary" />
            </button>
          ))}
          {!joined.length && <EmptyState compact inset="card" title="No channels yet" />}
        </SettingsCard>
        {error && (
          <p role="alert" className="mt-ds-3 text-status-danger">
            {error}
          </p>
        )}
      </PageSection>
      {!place.solo && (
        <PageSection
          title="Private chat access"
          action={
            owner && (
              <Button size="md" variant="outline" onClick={() => setSharing(true)}>
                <Users /> Manage access
              </Button>
            )
          }
        >
          <SettingsCard>
            <ul className="divide-y">
              {[...people].map((id) => {
                const member = view.members.find((person) => person.id === id);
                const name = member?.name ?? "Teammate";
                return (
                  <li key={id} className={settingsRow}>
                    <PersonAvatar id={id} name={name} image={member?.image} size={22} />
                    <span className="flex min-w-0 flex-1 items-center gap-ds-2">
                      <span className="truncate">{name}</span>
                      {id === user && <Badge variant="secondary">You</Badge>}
                    </span>
                    {id === bot.owner && <Badge variant="secondary">Owner</Badge>}
                  </li>
                );
              })}
            </ul>
          </SettingsCard>
        </PageSection>
      )}
      {sharing && <ShareBotDialog bot={bot} onClose={() => setSharing(false)} />}
    </div>
  );
}
