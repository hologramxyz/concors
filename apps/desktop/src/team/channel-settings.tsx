import { Field, fieldHelp, fieldLabel } from "@/components/ui/form-field";
import { useState, type FormEvent, type ReactNode } from "react";
import type { TeamView } from "@concors/api-client";
import { Bell, BellOff, Globe, Hash, Lock, UserPlus } from "lucide-react";
import { cn } from "cn";
import { api } from "@/auth/api";
import { describeAuthError } from "@/auth/auth-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/choice";
import { CountMark } from "@/components/ui/count-mark";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { ListGroup, ListRow } from "@/components/ui/list-row";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { BotAvatar, PersonAvatar } from "./avatars";
import { addableBots } from "./addable-bots";
import { runners } from "./bot-runners";
import { ModelLogo } from "./model-logo";
import { shortModelName, useTeam, type ChannelNotif } from "./state";

const NOTIF_OPTIONS: { id: ChannelNotif; label: string; hint: string }[] = [
  { id: "all", label: "All messages", hint: "Mark unread for every new message" },
  { id: "mentions", label: "Mentions only", hint: "Only when @mentioned or replied to" },
  { id: "muted", label: "Muted", hint: "Hide unread indicators" },
];

/** Slack-style channel settings modal: About (name, topic, description, visibility, notifications) & Members. */
export function ChannelSettingsDialog({
  teamId,
  room,
  view,
  initialTab = "about",
  notif,
  onNotif,
  onClose,
}: {
  teamId: string;
  room: TeamView["rooms"][number];
  view: TeamView;
  /** `add` opens Members with the people and bots that can still be added. */
  initialTab?: "about" | "members" | "add";
  notif: ChannelNotif;
  onNotif: (next: ChannelNotif) => void;
  onClose: () => void;
}) {
  const { user, data, team, place, home } = useTeam();
  const canChangeVisibility = !place.solo && !!user && team?.owner === user;
  const [initial, setInitial] = useState(room);
  const [tab, setTab] = useState<"about" | "members">(
    initialTab === "add" ? "members" : initialTab,
  );
  const [name, setName] = useState(room.name);
  const [topic, setTopic] = useState(room.topic);
  const [description, setDescription] = useState(room.description);
  const [visibility, setVisibility] = useState<"public" | "private">(room.visibility);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");

  const people = view.members.filter((m) => room.people.includes(m.id));
  const bots = view.bots.filter((b) => room.bots.includes(b.id));
  const dirty =
    name.trim() !== initial.name ||
    topic.trim() !== initial.topic ||
    description.trim() !== initial.description ||
    visibility !== initial.visibility;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || saving) return;
    setSaving(true);
    setError("");
    setSaved(false);
    try {
      await api.teamCommand(teamId, {
        kind: "update_room",
        roomId: room.id,
        ...(name.trim() !== initial.name && { name: name.trim() }),
        ...(topic.trim() !== initial.topic && { topic: topic.trim() }),
        ...(description.trim() !== initial.description && { description: description.trim() }),
        ...(canChangeVisibility &&
          visibility !== initial.visibility && {
            visibility,
            expectedVisibility: initial.visibility,
          }),
      });
      await data.refresh();
      setInitial({
        ...initial,
        name: name.trim(),
        topic: topic.trim(),
        description: description.trim(),
        visibility,
      });
      setSaved(true);
    } catch (err) {
      setError(describeAuthError(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="gap-0 overflow-hidden p-0 sm:max-w-lg"
        data-team-channel-settings=""
      >
        <Tabs
          value={tab}
          onValueChange={(next) => setTab(next as typeof tab)}
          className="flex min-h-0 flex-col"
        >
          <DialogHeader className="border-b px-6 pt-5 pr-12">
            <DialogTitle className="flex items-center gap-1.5 text-base">
              {visibility === "private" ? (
                <Lock className="size-ds-icon-sm text-fg-secondary" />
              ) : (
                <Hash className="size-ds-icon-sm text-fg-secondary" />
              )}
              <span className="truncate">{room.name}</span>
            </DialogTitle>
            <DialogDescription className="sr-only">
              Channel details, notifications, and members
            </DialogDescription>
            <TabsList aria-label="Channel settings" className="mt-ds-2 gap-ds-5">
              <TabsTrigger value="about" className="h-10">
                About
              </TabsTrigger>
              <TabsTrigger value="members" className="h-10">
                Members
                <CountMark count={people.length + bots.length} />
              </TabsTrigger>
            </TabsList>
          </DialogHeader>

          <TabsContent value="about">
            <form
              onSubmit={(e) => void save(e)}
              className="grid max-h-[70dvh] grid-cols-1 gap-ds-4 overflow-x-hidden overflow-y-auto p-6"
            >
              <Field label="Channel name">
                <Input
                  required
                  name="name"
                  maxLength={80}
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    setSaved(false);
                  }}
                />
              </Field>
              <Field label="Topic">
                <Input
                  name="topic"
                  maxLength={250}
                  placeholder="What are people working on right now?"
                  value={topic}
                  onChange={(e) => {
                    setTopic(e.target.value);
                    setSaved(false);
                  }}
                />
              </Field>
              <Field label="Description">
                <Textarea
                  name="description"
                  className="min-w-0 resize-y"
                  rows={2}
                  maxLength={1000}
                  placeholder="What is this channel for?"
                  value={description}
                  onChange={(e) => {
                    setDescription(e.target.value);
                    setSaved(false);
                  }}
                />
              </Field>

              {!place.solo && (
                <fieldset disabled={!canChangeVisibility} className="min-w-0">
                  <legend className={cn("mb-ds-2", fieldLabel)}>Visibility</legend>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        {
                          id: "public",
                          label: "Public",
                          hint: "Anyone on the team can view",
                          Icon: Globe,
                        },
                        {
                          id: "private",
                          label: "Private",
                          hint: "Only invited members",
                          Icon: Lock,
                        },
                      ] as const
                    ).map(({ id, label, hint, Icon }) => (
                      <button
                        key={id}
                        type="button"
                        aria-pressed={visibility === id}
                        onClick={() => {
                          setVisibility(id);
                          setSaved(false);
                        }}
                        className={cn(
                          "flex flex-col items-start gap-0.5 rounded-lg border px-3 py-2 text-left transition-colors",
                          visibility === id
                            ? "border-foreground/50 bg-muted/60"
                            : "border-border hover:bg-muted/30",
                        )}
                      >
                        <span className="flex items-center gap-1.5 text-ui font-medium">
                          <Icon className="size-3.5" />
                          {label}
                        </span>
                        <span className="text-xs text-muted-foreground">{hint}</span>
                      </button>
                    ))}
                  </div>
                  {!canChangeVisibility && (
                    <p className={cn("mt-ds-1", fieldHelp)}>
                      Only the team owner can change visibility.
                    </p>
                  )}
                </fieldset>
              )}

              <fieldset className="min-w-0">
                <legend className={cn("mb-ds-2", fieldLabel)}>
                  Unread indicators on this device
                </legend>
                <div className="space-y-px">
                  {NOTIF_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={notif === opt.id}
                      onClick={() => onNotif(opt.id)}
                      className={cn(
                        "flex w-full items-center gap-ds-3 rounded-ds-sm px-ds-3 py-ds-2 text-left transition-colors duration-(--ds-motion-duration-fast) outline-none focus-visible:ring-1 focus-visible:ring-focus",
                        notif === opt.id ? "bg-fill-active" : "hover:bg-fill-hover",
                      )}
                    >
                      {opt.id === "muted" ? (
                        <BellOff className="size-ds-icon-sm shrink-0 text-fg-secondary" />
                      ) : (
                        <Bell className="size-ds-icon-sm shrink-0 text-fg-secondary" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="text-ui font-medium">{opt.label}</div>
                        <div className="text-xs text-muted-foreground">{opt.hint}</div>
                      </div>
                      <span
                        aria-hidden="true"
                        className={cn(
                          "size-2 rounded-full",
                          notif === opt.id ? "bg-foreground" : "bg-transparent",
                        )}
                      />
                    </button>
                  ))}
                </div>
              </fieldset>

              {error && (
                <p role="alert" className="text-ui text-status-danger">
                  {error}
                </p>
              )}
              <DialogFooter className="items-center pt-1">
                {saved && (
                  <span role="status" className="mr-auto text-xs text-muted-foreground">
                    Saved
                  </span>
                )}
                <Button type="button" variant="ghost" onClick={onClose}>
                  Close
                </Button>
                <Button type="submit" disabled={!dirty || !name.trim() || saving}>
                  {saving ? "Saving…" : "Save changes"}
                </Button>
              </DialogFooter>
            </form>
          </TabsContent>
          {/* Stays mounted, so a look at About does not drop what was picked or reopen the picker. */}
          <TabsContent value="members" forceMount className="data-[state=inactive]:hidden">
            <ChannelMembers
              teamId={teamId}
              room={room}
              view={view}
              user={user}
              owner={team?.owner}
              externalChannels={home.data?.externalChannels}
              solo={!!place.solo}
              startAdding={initialTab === "add"}
              onAdded={() => data.refresh()}
            />
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

/** Past this many rows a list gets a search field; a shorter one is read at a glance. */
const SEARCH_FROM = 8;

type Person = TeamView["members"][number];
type Bot = TeamView["bots"][number];

const count = (label: string, n: number) => (
  <span className="flex items-center gap-ds-2">
    {label}
    <span className="font-normal text-fg-tertiary tabular-nums">{n}</span>
  </span>
);

function PersonRow({
  person,
  you = false,
  owner = false,
  leading,
}: {
  person: Person;
  you?: boolean;
  owner?: boolean;
  leading?: ReactNode;
}) {
  return (
    <ListRow
      leading={leading}
      avatar={<PersonAvatar id={person.id} name={person.name} image={person.image} size={32} />}
      title={
        <span className="flex items-center gap-ds-2">
          <span className="truncate">{person.name}</span>
          {you && <Badge variant="secondary">You</Badge>}
        </span>
      }
      meta={owner && <span className="text-xs">Owner</span>}
    />
  );
}

function BotRow({ bot, leading, actions }: { bot: Bot; leading?: ReactNode; actions?: ReactNode }) {
  // A connected bot's provider picks its model, so the row names the provider instead.
  const Runner = bot.externalProvider && runners[bot.externalProvider].icon;
  return (
    <ListRow
      leading={leading}
      actions={actions}
      avatar={<BotAvatar name={bot.name} appearance={bot.appearance} size={32} />}
      title={
        <span className="flex items-center gap-ds-2">
          <span className="truncate">@{bot.name}</span>
          <Badge variant="secondary">Bot</Badge>
        </span>
      }
      preview={
        <span className="flex items-center gap-ds-1 text-xs">
          {Runner ? (
            <Runner className="size-ds-icon-xs" />
          ) : (
            <ModelLogo model={bot.model} size={12} />
          )}
          <span className="truncate">
            {[
              bot.externalProvider
                ? runners[bot.externalProvider].label
                : shortModelName(bot.model),
              bot.role,
            ]
              .filter(Boolean)
              .join("  ")}
          </span>
        </span>
      }
    />
  );
}

/**
 * Who is in the channel, and adding to it, in one place: people, then bots, each under its own
 * heading. Adding swaps the list for the people and bots not here yet, so it needs no second
 * window. The list scrolls by itself, so a long channel never pushes the action out of reach.
 */
function ChannelMembers({
  teamId,
  room,
  view,
  user,
  owner,
  solo,
  externalChannels,
  startAdding,
  onAdded,
}: {
  teamId: string;
  room: TeamView["rooms"][number];
  view: TeamView;
  user: string | null;
  owner: string | null | undefined;
  solo: boolean;
  externalChannels: boolean | undefined;
  startAdding: boolean;
  onAdded: () => Promise<unknown>;
}) {
  const [query, search] = useState("");
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // A bot is shown as @name, so a search for the handle finds it.
  const term = query.trim().toLowerCase().replace(/^@/, "");
  const here = {
    people: view.members.filter((m) => room.people.includes(m.id)),
    bots: view.bots.filter((b) => room.bots.includes(b.id)),
  };
  const addable = {
    people: solo ? [] : view.members.filter((m) => !room.people.includes(m.id)),
    bots: addableBots(view, { user, externalChannels }).filter((b) => !room.bots.includes(b.id)),
  };
  const canAdd = addable.people.length + addable.bots.length > 0;
  const [wantsAdd, setAdding] = useState(startAdding);
  const adding = wantsAdd && canAdd;
  const from = adding ? addable : here;
  const total = from.people.length + from.bots.length;
  const searchable = total >= SEARCH_FROM;
  const matches = (entry: { name: string }) => entry.name.toLowerCase().includes(term);
  const found = from.people.some(matches) || from.bots.some(matches);
  const shown = <T extends { id: string; name: string }>(list: T[]) =>
    list
      // A pick stays in view while searching, so "Add 2" never counts someone out of sight.
      .filter((entry) => matches(entry) || picked.has(entry.id))
      // You first, then by name.
      .sort(
        (a, b) => Number(b.id === user) - Number(a.id === user) || a.name.localeCompare(b.name),
      );
  const people = shown(from.people);
  const bots = shown(from.bots);
  const leave = (next: boolean) => {
    setAdding(next);
    search("");
    setPicked(new Set());
    setError("");
  };
  const pick = (id: string) => (
    <Checkbox
      checked={picked.has(id)}
      onChange={(event) => {
        const next = new Set(picked);
        if (event.target.checked) next.add(id);
        else next.delete(id);
        setPicked(next);
      }}
    />
  );
  const add = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !picked.size) return;
    setBusy(true);
    setError("");
    try {
      await api.teamCommand(teamId, {
        kind: "add",
        roomId: room.id,
        people: addable.people.filter((p) => picked.has(p.id)).map((p) => p.id),
        bots: addable.bots.filter((b) => picked.has(b.id)).map((b) => b.id),
      });
      await onAdded();
      leave(false);
    } catch (err) {
      setError(describeAuthError(err));
    } finally {
      setBusy(false);
    }
  };
  // Only the owner of a connected bot put it here, and only they can take it out again.
  const remove = async (botId: string) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await api.teamCommand(teamId, { kind: "remove_bot", roomId: room.id, botId });
      await onAdded();
      // A shorter list may lose its search field; a filter nobody can see must not outlive it.
      search("");
    } catch (err) {
      setError(describeAuthError(err));
    } finally {
      setBusy(false);
    }
  };
  const what = solo ? "bots" : "people or bots";
  const hasBar = adding || searchable || canAdd;
  return (
    <form
      className="flex min-h-0 flex-col"
      data-team-channel-members={adding ? "add" : "list"}
      onSubmit={(event) => void add(event)}
    >
      {/* With the tabs' own gap, the same 24px sits above the search or button, under it, between groups and at the sides. */}
      {hasBar && (
        <div className="flex items-center gap-ds-2 px-ds-6 pt-ds-3">
          {adding && <h3 className="mr-auto text-ui font-medium">Add {what}</h3>}
          {searchable && (
            <Input
              type="search"
              size="lg"
              className={cn("min-w-0", adding ? "w-1/2" : "flex-1")}
              aria-label={adding ? `Find ${what}` : "Find members"}
              placeholder={adding ? `Find ${what}` : "Find members"}
              value={query}
              onChange={(event) => search(event.target.value)}
              // Enter in the search is not "Add": the picks are sent by the button alone.
              onKeyDown={(event) => {
                if (event.key === "Enter") event.preventDefault();
              }}
            />
          )}
          {!adding && canAdd && (
            <Button
              type="button"
              size="lg"
              variant="outline"
              className={cn("shrink-0", !searchable && "ml-auto")}
              onClick={() => leave(true)}
            >
              <UserPlus className="size-ds-icon-sm" />
              Add {what}
            </Button>
          )}
        </div>
      )}
      <div
        // Reachable by keyboard, so a long list scrolls without a pointer.
        tabIndex={0}
        role="group"
        aria-label={adding ? `Add ${what}` : "Members"}
        className={cn(
          "overflow-x-hidden overflow-y-auto px-ds-4 pb-ds-6 outline-none focus-visible:ring-1 focus-visible:ring-focus focus-visible:ring-inset",
          hasBar ? "pt-ds-6" : "pt-ds-3",
          // A searched list keeps its height, so the window does not jump as the matches change.
          // Picking leaves room for Cancel and Add under the list.
          adding
            ? searchable
              ? "h-[min(26rem,45dvh)]"
              : "max-h-[45dvh]"
            : searchable
              ? "h-[min(34rem,58dvh)]"
              : "max-h-[58dvh]",
        )}
      >
        {people.length > 0 && (
          <ListGroup label={count("People", people.length)}>
            <ul className="flex flex-col">
              {people.map((p) => (
                <li key={p.id}>
                  {adding ? (
                    <label className="block cursor-pointer">
                      <PersonRow person={p} leading={pick(p.id)} />
                    </label>
                  ) : (
                    <PersonRow person={p} you={p.id === user} owner={p.id === owner} />
                  )}
                </li>
              ))}
            </ul>
          </ListGroup>
        )}
        {bots.length > 0 && (
          <ListGroup label={count("Bots", bots.length)}>
            <ul className="flex flex-col">
              {bots.map((b) => (
                <li key={b.id}>
                  {adding ? (
                    <label className="block cursor-pointer">
                      <BotRow bot={b} leading={pick(b.id)} />
                    </label>
                  ) : (
                    <BotRow
                      bot={b}
                      actions={
                        externalChannels &&
                        b.externalProvider &&
                        b.owner === user && (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={busy}
                            aria-label={`Remove @${b.name} from this channel`}
                            onClick={() => void remove(b.id)}
                          >
                            Remove
                          </Button>
                        )
                      }
                    />
                  )}
                </li>
              ))}
            </ul>
          </ListGroup>
        )}
        {!found && (
          <EmptyState
            compact
            className={cn((people.length > 0 || bots.length > 0) && "mt-ds-4")}
            title={term ? `No one matches “${query.trim()}”` : "No one is in this channel yet"}
          />
        )}
        {/* Nothing left to add is said here, not behind a button that opens on nothing. */}
        {!canAdd && !term && (
          <EmptyState
            compact
            className="mt-ds-4"
            title={solo ? "All your bots are in this channel" : "Everyone who can join is here"}
          />
        )}
      </div>
      {!adding && error && (
        <p role="alert" className="px-ds-6 pb-ds-4 text-ui text-status-danger">
          {error}
        </p>
      )}
      {adding && (
        <DialogFooter className="mx-0 mb-0 items-center px-ds-6 pt-ds-2 pb-ds-6">
          {error && (
            <p role="alert" className="mr-auto text-ui text-status-danger">
              {error}
            </p>
          )}
          <Button type="button" variant="ghost" disabled={busy} onClick={() => leave(false)}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy || !picked.size}>
            {busy ? "Adding…" : picked.size ? `Add ${picked.size}` : "Add"}
          </Button>
        </DialogFooter>
      )}
    </form>
  );
}
