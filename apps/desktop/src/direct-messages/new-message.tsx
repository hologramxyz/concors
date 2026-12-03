import { useEffect, useMemo, useState } from "react";
import { Check } from "lucide-react";
import type { OrganizationMember } from "@concors/api-client";
import type { Bot } from "@concors/protocol";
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
import { useTeamAccess } from "@/team/access";
import { MemberAvatar } from "./avatars";
import { botLook, lookKey } from "@/bots/character";
import { useDirectMessages } from "./use-direct-messages";

/**
 * New message: pick people of the team, and bots of yours on the machine this window is
 * connected to (only a bot's owner can bring it in). One person opens the conversation the two of
 * you already have; more make a group, which can have a name.
 */
export function NewMessageDialog({ onClose }: { onClose: () => void }) {
  const context = useDirectMessages();
  const access = useTeamAccess();
  const allBots = useBots();
  const [members, setMembers] = useState<OrganizationMember[] | null>(null);
  const [query, setQuery] = useState("");
  const [people, setPeople] = useState<string[]>([]);
  const [bots, setBots] = useState<string[]>([]);
  const [title, setTitle] = useState("");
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
  // Your own bots, on the cloud machine you are connected to as its owner.
  const myBots = useMemo(
    () =>
      context?.machineId && (!access || access.owner)
        ? allBots.filter((bot) => !bot.supervisor)
        : [],
    [allBots, access, context?.machineId],
  );
  if (!context) return null;
  const needle = query.trim().toLowerCase();
  const shownPeople = (members ?? []).filter(
    (m) => m.userId !== context.me.id && (!needle || m.name.toLowerCase().includes(needle)),
  );
  const shownBots = myBots.filter((bot) => !needle || bot.name.toLowerCase().includes(needle));
  const count = people.length + bots.length;
  const toggle = (list: string[], set: (next: string[]) => void, id: string) =>
    set(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  const start = async () => {
    if (!count) return;
    setBusy(true);
    setError(null);
    try {
      const conversation = await context.store.startConversation({
        organizationId: context.team.id,
        people,
        bots: bots.flatMap((id) => {
          const bot = myBots.find((b) => b.id === id);
          return bot && context.machineId
            ? [
                {
                  machineId: context.machineId,
                  botId: bot.id,
                  name: bot.name,
                  // Its character, so everyone in the conversation sees it as its owner does.
                  color: lookKey(botLook(bot)),
                },
              ]
            : [];
        }),
        ...(count > 1 && title.trim() ? { title: title.trim() } : {}),
      });
      context.onSelect(conversation.id);
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not start the conversation");
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent aria-describedby="new-message-description">
        <DialogHeader>
          <DialogTitle>New message</DialogTitle>
          <DialogDescription id="new-message-description">
            Only the people you pick can read it. Bots answer when someone tags them.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-3 py-1">
          <Input
            aria-label="Find people and bots"
            placeholder="Find people and bots"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            autoFocus
          />
          <div className="flex max-h-72 flex-col gap-3 overflow-y-auto">
            <PickList label="People">
              {members === null ? (
                <p className="px-2 py-1.5 text-sm text-muted-foreground">Loading the team…</p>
              ) : shownPeople.length ? (
                shownPeople.map((member) => (
                  <PickRow
                    key={member.userId}
                    picked={people.includes(member.userId)}
                    onToggle={() => toggle(people, setPeople, member.userId)}
                    avatar={<MemberAvatar member={{ kind: "person", name: member.name }} />}
                    name={member.name}
                  />
                ))
              ) : (
                <p className="px-2 py-1.5 text-sm text-muted-foreground">
                  {needle ? "Nobody by that name." : `Invite people to ${context.team.name} first.`}
                </p>
              )}
            </PickList>
            {myBots.length > 0 && (
              <PickList label="Your bots">
                {shownBots.map((bot: Bot) => (
                  <PickRow
                    key={bot.id}
                    picked={bots.includes(bot.id)}
                    onToggle={() => toggle(bots, setBots, bot.id)}
                    avatar={
                      <MemberAvatar
                        member={{ kind: "bot", name: bot.name, color: null, botId: bot.id }}
                      />
                    }
                    name={bot.name}
                  />
                ))}
              </PickList>
            )}
          </div>
          {count > 1 && (
            <Input
              aria-label="Group name"
              placeholder="Group name (optional)"
              value={title}
              maxLength={80}
              onChange={(event) => setTitle(event.target.value)}
            />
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
          <Button type="button" onClick={() => void start()} disabled={!count || busy}>
            {count > 1 ? "Start group" : "Message"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function PickList({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <section aria-label={label} className="flex flex-col gap-0.5">
      <h3 className="px-2 text-xs font-medium text-muted-foreground">{label}</h3>
      {children}
    </section>
  );
}

export function PickRow({
  picked,
  onToggle,
  avatar,
  name,
  note,
}: {
  picked: boolean;
  onToggle: () => void;
  avatar: React.ReactNode;
  name: string;
  /** Already in (a channel's member): shown, and not picked again. */
  note?: string | undefined;
}) {
  return (
    <button
      type="button"
      aria-pressed={picked}
      disabled={!!note}
      onClick={onToggle}
      className="flex min-h-9 w-full items-center gap-2 rounded-md px-2 text-left text-sm hover:bg-accent/60 disabled:pointer-events-none"
    >
      {avatar}
      <span className={`min-w-0 flex-1 truncate ${note ? "text-muted-foreground" : ""}`}>
        {name}
      </span>
      {note ? (
        <span className="shrink-0 text-xs text-muted-foreground">{note}</span>
      ) : (
        <span className="flex size-4 shrink-0 items-center justify-center" aria-hidden="true">
          {picked && <Check className="size-4 text-primary" />}
        </span>
      )}
    </button>
  );
}
