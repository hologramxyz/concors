import { Field, fieldHelp, fieldLabel } from "@/components/ui/form-field";
import { useState, type FormEvent } from "react";
import type { TeamView } from "@concors/api-client";
import { Bell, BellOff, Globe, Hash, Lock, UserPlus } from "lucide-react";
import { cn } from "cn";
import { api } from "@/auth/api";
import { describeAuthError } from "@/auth/auth-state";
import { Badge } from "@/components/ui/badge";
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
import { Textarea } from "@/components/ui/textarea";
import { BotAvatar, PersonAvatar } from "./avatars";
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
  onAddMembers,
  onClose,
}: {
  teamId: string;
  room: TeamView["rooms"][number];
  view: TeamView;
  initialTab?: "about" | "members";
  notif: ChannelNotif;
  onNotif: (next: ChannelNotif) => void;
  onAddMembers: () => void;
  onClose: () => void;
}) {
  const { user, data, home, team, place } = useTeam();
  const canChangeVisibility = !place.solo && !!user && team?.owner === user;
  const [initial, setInitial] = useState(room);
  const [tab, setTab] = useState<"about" | "members">(initialTab);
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
          <div role="tablist" aria-label="Channel settings" className="mt-3 flex gap-5">
            {(
              [
                ["about", "About"],
                ["members", `Members (${people.length + bots.length})`],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => setTab(id)}
                className={cn(
                  "border-b-2 pb-2.5 text-ui font-medium transition-colors",
                  tab === id
                    ? "border-foreground text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </DialogHeader>

        {tab === "about" ? (
          <form onSubmit={(e) => void save(e)} className="flex min-h-0 flex-col">
            <DialogBody className="grid grid-cols-1 gap-ds-4 p-6">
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
            </DialogBody>
            {error && (
              <p role="alert" className="shrink-0 px-6 pt-ds-2 text-ui text-status-danger">
                {error}
              </p>
            )}
            <DialogFooter className="m-0 items-center">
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
        ) : (
          <>
            <DialogBody className="grid grid-cols-1 gap-3 p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex gap-ds-2 text-xs text-fg-secondary">
                  <span>
                    {people.length} {people.length === 1 ? "person" : "people"}
                  </span>
                  {bots.length > 0 && (
                    <span>
                      {bots.length} {bots.length === 1 ? "bot" : "bots"}
                    </span>
                  )}
                </span>
                <Button
                  type="button"
                  size="md"
                  variant="outline"
                  onClick={() => {
                    onClose();
                    onAddMembers();
                  }}
                >
                  <UserPlus className="size-ds-icon-xs" />
                  {place.solo ? "Add bots" : "Add people or bots"}
                </Button>
              </div>
              <div className="space-y-px">
                {people.map((p) => (
                  <div
                    key={p.id}
                    className="flex min-h-(--ds-size-row) items-center gap-ds-3 px-ds-1 py-ds-1"
                  >
                    <PersonAvatar id={p.id} name={p.name} image={p.image} size={24} />
                    <span className="flex min-w-0 flex-1 items-center gap-ds-2 text-ui font-medium">
                      <span className="truncate">{p.name}</span>
                      {p.id === user && <Badge variant="secondary">You</Badge>}
                    </span>
                  </div>
                ))}
                {bots.map((b) => (
                  <div
                    key={b.id}
                    className="flex min-h-(--ds-size-row) items-center gap-ds-3 px-ds-1 py-ds-1"
                  >
                    <BotAvatar name={b.name} appearance={b.appearance} size={24} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 text-ui font-medium">
                        <span className="truncate">{b.name}</span>
                        <span className="rounded-ds-sm bg-fill-control px-ds-1 text-xs font-medium text-fg-secondary">
                          Bot
                        </span>
                      </div>
                      <div className="flex items-center gap-1 text-xs text-muted-foreground">
                        <ModelLogo model={b.model} size={12} />
                        <span className="truncate">
                          {home.data?.modelDetails?.find((model) => model.id === b.model)?.name ??
                            shortModelName(b.model)}
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </DialogBody>
            <DialogFooter className="m-0">
              <Button type="button" variant="ghost" onClick={onClose}>
                Close
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
