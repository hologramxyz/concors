import { useEffect, useMemo, useState } from "react";
import type { Channel, OrganizationMember } from "@concors/api-client";
import { api } from "@/auth/api";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useBots } from "@/bots/use-bots";
import { botLook, lookKey } from "@/bots/character";
import { useTeamAccess } from "@/team/access";
import { MemberAvatar } from "@/direct-messages/avatars";
import { PickList, PickRow } from "@/direct-messages/new-message";
import { useChannels } from "./use-channels";
import { channelName } from "./model";

/** New channel: a name, what it is for, and whether only the people added can find it. */
export function NewChannelDialog({ onClose }: { onClose: () => void }) {
  const context = useChannels();
  const [name, setName] = useState("");
  const [topic, setTopic] = useState("");
  const [locked, setLocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!context) return null;
  const kept = channelName(name);
  const create = async () => {
    if (!kept || busy) return;
    setBusy(true);
    setError(null);
    try {
      const channel = await context.store.create({
        name: kept,
        topic: topic.trim() || null,
        private: locked,
      });
      context.onSelect(channel.id);
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not make the channel");
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent aria-describedby="new-channel-description">
        <DialogHeader>
          <DialogTitle>New channel</DialogTitle>
          <DialogDescription id="new-channel-description">
            A place for one topic. Everyone you add can post and start chats from it.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <form
            className="flex flex-col gap-4 py-1 text-ui"
            onSubmit={(event) => {
              event.preventDefault();
              void create();
            }}
          >
            <label className="block space-y-1.5">
              <span className="block">Name</span>
              <Input
                autoFocus
                placeholder="like pricing-launch"
                value={name}
                maxLength={80}
                onChange={(event) => {
                  setName(event.target.value);
                  setError(null);
                }}
              />
              {kept && kept !== name.trim() && (
                <span className="block text-xs text-muted-foreground">It will be #{kept}</span>
              )}
            </label>
            <label className="block space-y-1.5">
              <span className="block">Topic</span>
              <Input
                placeholder="What it is for"
                value={topic}
                maxLength={250}
                onChange={(event) => setTopic(event.target.value)}
              />
            </label>
            <label className="flex items-start gap-3 border-t pt-3 text-sm">
              <span className="min-w-0 flex-1">
                <span className="block font-medium">Private</span>
                <span className="block text-muted-foreground">
                  Only people you add can find it and read it.
                </span>
              </span>
              <input
                type="checkbox"
                role="switch"
                aria-label="Private"
                checked={locked}
                onChange={(event) => setLocked(event.target.checked)}
                className="mobile-setting-toggle mt-1 size-4 shrink-0 accent-primary"
              />
            </label>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <button type="submit" hidden />
          </form>
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="button" onClick={() => void create()} disabled={!kept || busy}>
            Create channel
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Invite to a channel: people of the team, and your own bots on the machine this window is
 * connected to (only a bot's owner can bring it in). Those already in show as In channel.
 */
export function InviteDialog({ channel, onClose }: { channel: Channel; onClose: () => void }) {
  const context = useChannels();
  const access = useTeamAccess();
  const allBots = useBots();
  const [members, setMembers] = useState<OrganizationMember[] | null>(null);
  const [people, setPeople] = useState<string[]>([]);
  const [bots, setBots] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const teamId = context?.team.id;
  useEffect(() => {
    if (!teamId) return;
    let current = true;
    void api
      .listMembers(teamId)
      .then((list) => current && setMembers(list))
      .catch(() => current && setMembers([]));
    return () => {
      current = false;
    };
  }, [teamId]);
  const myBots = useMemo(
    () =>
      context?.machineId && (!access || access.owner)
        ? allBots.filter((bot) => !bot.supervisor)
        : [],
    [allBots, access, context?.machineId],
  );
  if (!context) return null;
  const inChannel = new Set(
    channel.members.map((m) => (m.kind === "person" ? m.userId : `bot:${m.botId}`)),
  );
  const count = people.length + bots.length;
  const toggle = (list: string[], set: (next: string[]) => void, id: string) =>
    set(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const add = async () => {
    if (!count || busy) return;
    setBusy(true);
    setError(null);
    try {
      await context.store.invite(channel.id, {
        people,
        bots: bots.flatMap((id) => {
          const bot = myBots.find((b) => b.id === id);
          return bot && context.machineId
            ? [
                {
                  machineId: context.machineId,
                  botId: bot.id,
                  name: bot.name,
                  color: lookKey(botLook(bot)),
                },
              ]
            : [];
        }),
      });
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not add them");
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent aria-describedby="invite-description">
        <DialogHeader>
          <DialogTitle>Invite to #{channel.name}</DialogTitle>
          <DialogDescription id="invite-description">
            They can read everything posted here, and chats shared with the channel.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="flex max-h-80 flex-col gap-3 overflow-y-auto py-1">
          <PickList label="People">
            {members === null ? (
              <p className="px-2 py-1.5 text-sm text-muted-foreground">Loading the team…</p>
            ) : (
              members
                .filter((m) => m.userId !== context.me.id)
                .map((member) => (
                  <PickRow
                    key={member.userId}
                    picked={people.includes(member.userId)}
                    onToggle={() => toggle(people, setPeople, member.userId)}
                    avatar={
                      <MemberAvatar member={{ kind: "person", name: member.name }} size={24} />
                    }
                    name={member.name}
                    note={inChannel.has(member.userId) ? "In channel" : undefined}
                  />
                ))
            )}
          </PickList>
          {myBots.length > 0 && (
            <PickList label="Your bots">
              {myBots.map((bot) => (
                <PickRow
                  key={bot.id}
                  picked={bots.includes(bot.id)}
                  onToggle={() => toggle(bots, setBots, bot.id)}
                  avatar={
                    <MemberAvatar
                      member={{ kind: "bot", name: bot.name, color: null, botId: bot.id }}
                      size={24}
                    />
                  }
                  name={bot.name}
                  note={inChannel.has(`bot:${bot.id}`) ? "In channel" : undefined}
                />
              ))}
            </PickList>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="button" onClick={() => void add()} disabled={!count || busy}>
            Add
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
