import { useState, type FormEvent, type ReactNode } from "react";
import {
  Check,
  ChevronDown,
  CreditCard,
  Globe,
  Lock,
  Mail,
  Plus,
  Ticket,
  UserPlus,
  Users,
} from "lucide-react";
import type { TeamCommand, TeamView } from "@concors/api-client";
import { cn } from "cn";
import { api } from "@/auth/api";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { copyText } from "@/lib/clipboard";
import { openExternal } from "@/tauri";
import { Row, Section as SettingsSection, SettingsCard } from "@/views/settings-primitives";
import { BotAvatar, CustomizeBotDialog, PersonAvatar } from "./avatars";
import { formatCode, inviteMessage } from "./invites";
import { ModelLogo } from "./model-logo";
import { shortModelName, useTeam } from "./state";

const value = (f: FormData, key: string) => String(f.get(key) ?? "").trim();
const values = (f: FormData, key: string) => f.getAll(key).map(String);
const field = "grid gap-1.5 text-ui";

/** A form that shows its own errors and stays put while it works. */
function useSubmit(run: (form: FormData) => Promise<void>) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    const form = e.currentTarget;
    setBusy(true);
    setError("");
    try {
      await run(new FormData(form));
      form.reset();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed");
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, onSubmit: (e: FormEvent<HTMLFormElement>) => void onSubmit(e) };
}
function Choice({
  name,
  value: id,
  type = "checkbox",
  checked,
  aside,
  children,
}: {
  name: string;
  value: string;
  type?: "checkbox" | "radio";
  checked?: boolean;
  /** Shown beside the choice, outside its label, so it is not part of the choice's name. */
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center gap-2 rounded-lg pr-2 hover:bg-muted has-checked:bg-muted/60">
      <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 px-2 py-1.5 text-ui">
        <input
          type={type}
          name={name}
          value={id}
          defaultChecked={checked}
          className="size-4 accent-[var(--foreground)]"
        />
        {children}
      </label>
      {aside && <span className="shrink-0 truncate text-xs text-muted-foreground">{aside}</span>}
    </div>
  );
}
function Picker({
  title,
  people,
  bots,
  selected = [],
}: {
  title?: string;
  people: { id: string; name: string }[];
  bots?: TeamView["bots"];
  selected?: string[];
}) {
  if (!people.length && !bots?.length) return null;
  return (
    <fieldset className="grid gap-0.5">
      {title && <legend className="mb-1 text-xs font-medium text-muted-foreground">{title}</legend>}
      {people.map((p) => (
        <Choice key={p.id} name="people" value={p.id} checked={selected.includes(p.id)}>
          <PersonAvatar id={p.id} name={p.name} size={20} />
          {p.name}
        </Choice>
      ))}
      {bots?.map((b) => (
        <Choice
          key={b.id}
          name="bots"
          value={b.id}
          aside={
            <span className="inline-flex items-center gap-1 font-mono">
              <ModelLogo model={b.model} size={12} />
              {shortModelName(b.model)}
            </span>
          }
        >
          <BotAvatar name={b.name} appearance={b.appearance} size={20} />@{b.name}
        </Choice>
      ))}
    </fieldset>
  );
}

/** Start a DM or a channel, make a bot, or add people and bots to a channel. */
export function ConversationDialog({
  mode,
  roomId,
  onClose,
}: {
  mode: "dm" | "channel" | "bot" | "add";
  roomId?: string;
  onClose: () => void;
}) {
  const { user, team, data, home, go } = useTeam();
  const view = data.data;
  const models = home.data?.models ?? [];
  const [selectedModel, setSelectedModel] = useState(models[0] ?? "");
  const [visibility, setVisibility] = useState<"public" | "private">("public");
  const effectiveModel = models.includes(selectedModel) ? selectedModel : (models[0] ?? "");
  const room = view?.rooms.find((r) => r.id === roomId);
  const { busy, error, onSubmit } = useSubmit(async (f) => {
    if (!team || !view) return;
    let op: TeamCommand;
    const people = values(f, "people"),
      bots = values(f, "bots");
    if (mode === "bot")
      op = {
        kind: "bot",
        model: effectiveModel,
        name: value(f, "name"),
        instructions: value(f, "instructions"),
        people,
      };
    else if (mode === "dm") {
      const [kind, id] = value(f, "recipient").split(":");
      if (!id) throw new Error("Choose a person or a bot");
      op = {
        kind: "room",
        type: "dm",
        name: "Direct message",
        people: kind === "human" ? [id] : [],
        bots: kind === "bot" ? [id] : [],
      };
    } else if (mode === "add" && roomId) op = { kind: "add", roomId, people, bots };
    else {
      const topic = value(f, "topic");
      const description = value(f, "description");
      op = {
        kind: "room",
        type: "channel",
        name: value(f, "name"),
        ...(topic ? { topic } : {}),
        ...(description ? { description } : {}),
        visibility,
        people,
        bots,
      };
    }
    let result = await api.teamCommand(team.id, op);
    // A new bot opens straight into a direct message with it.
    if (mode === "bot")
      result = await api.teamCommand(team.id, {
        kind: "room",
        type: "dm",
        name: value(f, "name"),
        people: [],
        bots: [result.id],
      });
    await data.refresh();
    onClose();
    go("room", result.id);
  });
  if (!team || !view) return null;
  const peers = view.members.filter((m) => m.id !== user);
  const usable = view.bots.filter((b) => b.canDm);
  const title = {
    dm: "New direct message",
    channel: "New channel",
    bot: "New bot",
    add: "Add to #" + (room?.name ?? "channel"),
  }[mode];
  const description = {
    dm: "Message a teammate, or a bot you can use.",
    channel: "People and bots together. Anyone here can ask the channel’s bots for help.",
    bot: "Say its job in plain words, as you would to a new teammate. Its replies use the credits of whoever asks.",
    add: "Everyone in the channel can mention the bots you add.",
  }[mode];
  const submit = {
    dm: "Open direct message",
    channel: "Create channel",
    bot: "Create bot",
    add: "Add participants",
  }[mode];
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form className="grid gap-4" onSubmit={onSubmit}>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          {mode === "dm" && (
            <fieldset className="grid max-h-72 gap-0.5 overflow-y-auto">
              <legend className="sr-only">Recipient</legend>
              {peers.map((p) => (
                <Choice key={p.id} type="radio" name="recipient" value={"human:" + p.id}>
                  <PersonAvatar id={p.id} name={p.name} size={20} />
                  {p.name}
                </Choice>
              ))}
              {usable.map((b) => (
                <Choice key={b.id} type="radio" name="recipient" value={"bot:" + b.id} aside="Bot">
                  <BotAvatar name={b.name} appearance={b.appearance} size={20} />@{b.name}
                </Choice>
              ))}
              {!peers.length && !usable.length && (
                <p className="text-ui text-muted-foreground">
                  Invite a teammate or make a bot first.
                </p>
              )}
            </fieldset>
          )}
          {(mode === "channel" || mode === "bot") && (
            <label className={field}>
              {mode === "bot" ? "Bot name" : "Channel name"}
              <Input
                required
                name="name"
                maxLength={mode === "bot" ? 31 : 80}
                pattern={mode === "bot" ? "[a-zA-Z][a-zA-Z0-9_\\-]*" : undefined}
                placeholder={mode === "bot" ? "chief" : "release"}
              />
            </label>
          )}
          {mode === "bot" && (
            <>
              <label className={field}>
                Job
                <Textarea
                  required
                  name="instructions"
                  maxLength={1800}
                  rows={3}
                  placeholder="Keep the release board current and ask a coding agent to review each PR."
                />
              </label>
              <div className={field}>
                <span className="text-ui">Model</span>
                {models.length > 0 ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        type="button"
                        variant="outline"
                        aria-label="Model"
                        className="h-9 w-full justify-between px-2.5 font-normal"
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <ModelLogo model={effectiveModel} size={15} />
                          <span className="truncate font-mono text-xs">
                            {shortModelName(effectiveModel)}
                          </span>
                        </span>
                        <ChevronDown className="size-3.5 shrink-0 opacity-60" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="w-72">
                      {models.map((m) => (
                        <DropdownMenuItem
                          key={m}
                          onSelect={() => setSelectedModel(m)}
                          className="gap-2"
                        >
                          <ModelLogo model={m} size={14} />
                          <span className="min-w-0 flex-1 truncate font-mono text-xs">
                            {shortModelName(m)}
                          </span>
                          <Check
                            className={cn("size-3.5 shrink-0", m !== effectiveModel && "invisible")}
                          />
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : (
                  <p role="status" className="text-xs text-muted-foreground">
                    Managed models are not configured on this server yet.
                  </p>
                )}
              </div>
              <Picker title="Who else can message it" people={peers} />
            </>
          )}
          {mode === "channel" && (
            <div className="grid gap-3">
              <label className={field}>
                Topic <span className="text-xs text-muted-foreground">(optional)</span>
                <Input
                  name="topic"
                  maxLength={250}
                  placeholder="What is this channel working on?"
                />
              </label>
              <fieldset className="grid gap-1.5">
                <legend className="text-ui">Visibility</legend>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { id: "public", label: "Public", Icon: Globe },
                      { id: "private", label: "Private", Icon: Lock },
                    ] as const
                  ).map(({ id, label, Icon }) => (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={visibility === id}
                      onClick={() => setVisibility(id)}
                      className={cn(
                        "flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-ui transition-colors",
                        visibility === id
                          ? "border-foreground/50 bg-muted/60 font-medium"
                          : "border-border text-muted-foreground hover:bg-muted/30",
                      )}
                    >
                      <Icon className="size-3.5" />
                      {label}
                    </button>
                  ))}
                </div>
              </fieldset>
              <Picker title="People" people={peers} />
              <Picker title="Bots" people={[]} bots={usable} />
            </div>
          )}
          {mode === "add" && room && (
            <div className="grid gap-3">
              <Picker title="People" people={peers.filter((p) => !room.people.includes(p.id))} />
              <Picker
                title="Bots"
                people={[]}
                bots={usable.filter((b) => !room.bots.includes(b.id))}
              />
            </div>
          )}
          {error && (
            <p role="alert" className="text-ui text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            {mode === "dm" && (
              <Button
                type="button"
                variant="ghost"
                className="sm:mr-auto"
                onClick={() => go("bot")}
              >
                <Plus />
                New bot
              </Button>
            )}
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || (mode === "bot" && !models.length)}>
              {busy ? "Working…" : submit}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const box = "divide-y";

/** Where someone given an invite code joins its team, whether or not they have one yet. */
export function JoinWithCode({ className }: { className?: string }) {
  const { home, switchTeam } = useTeam();
  const join = useSubmit(async (f) => {
    const r = await api.redeemTeamInvite(value(f, "code"));
    await home.refresh();
    switchTeam(r.id);
  });
  return (
    <form onSubmit={join.onSubmit} className={cn("flex flex-wrap items-end gap-2", className)}>
      <label className={cn(field, "min-w-48 flex-1 text-left")}>
        Invite code
        <Input
          required
          name="code"
          maxLength={64}
          placeholder="XXXX-XXXX-XXXX"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          className="font-mono"
        />
      </label>
      <Button type="submit" variant="outline" disabled={join.busy}>
        Join team
      </Button>
      {join.error && (
        <p role="alert" className="w-full text-left text-ui text-destructive">
          {join.error}
        </p>
      )}
    </form>
  );
}

/**
 * Settings → Team: which team, who is in it, its agents and this person's credits. Inviting people
 * and joining with a code happen here too.
 */
export function TeamSettings() {
  const { user, home, data, team, switchTeam, allowCheckout } = useTeam();
  const info = home.data;
  const view = data.data;
  const [notice, setNotice] = useState("");
  const [creating, setCreating] = useState(false);
  const [newBot, setNewBot] = useState(false);
  const [sharing, setSharing] = useState<TeamView["bots"][number] | null>(null);
  const [customizing, setCustomizing] = useState<TeamView["bots"][number] | null>(null);
  const create = useSubmit(async (f) => {
    const r = await api.createTeam(value(f, "name"));
    await home.refresh();
    setCreating(false);
    switchTeam(r.id);
  });
  // Anyone on the team can invite, account or not: the invite is a message with a code.
  const copyInvite = async (code: string) => {
    if (!team) return;
    try {
      await copyText(inviteMessage(team.name, code));
      setNotice("Invite copied. Send it to them; the code works once, within 30 days.");
    } catch {
      setNotice("Send them invite code " + formatCode(code) + "; it works once, within 30 days.");
    }
  };
  const invite = useSubmit(async (f) => {
    if (!team) return;
    const email = value(f, "email");
    const r = await api.inviteToTeam(team.id, email || undefined);
    await data.refresh();
    await copyInvite(r.code);
  });
  if (!info) return <p className="text-muted-foreground">Loading your team…</p>;
  const createForm = (
    <form onSubmit={create.onSubmit} className="flex flex-wrap items-end gap-2 px-4 py-3.5">
      <label className={cn(field, "min-w-48 flex-1")}>
        Team name
        <Input required name="name" maxLength={80} placeholder="Hologram" />
      </label>
      <Button type="submit" disabled={create.busy}>
        Create team
      </Button>
      {create.error && (
        <p role="alert" className="w-full text-ui text-destructive">
          {create.error}
        </p>
      )}
    </form>
  );
  return (
    <>
      <SettingsSection
        title="Team"
        description="Your team shares a task board, artifacts, channels and bots. Everyone keeps their own machines and chats."
        actions={
          info.teams.length > 0 && (
            <Button variant="outline" size="sm" onClick={() => setCreating(true)}>
              <Plus />
              New team
            </Button>
          )
        }
      >
        {info.invitations.length > 0 && (
          <SettingsCard className="mb-3">
            <div className={box}>
              {info.invitations.map((i) => (
                <div key={i.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <Users className="size-4 text-muted-foreground" />
                  <span className="flex-1 text-ui">
                    You’re invited to <b>{i.name}</b>
                  </span>
                  <Button
                    size="sm"
                    onClick={async () => {
                      const r = await api.joinTeam(i.id);
                      await home.refresh();
                      switchTeam(r.id);
                    }}
                  >
                    Join {i.name}
                  </Button>
                </div>
              ))}
            </div>
          </SettingsCard>
        )}
        {team ? (
          <SettingsCard className="mb-3">
            <Row
              label="Current team"
              {...(info.teams.length > 1 ? { hint: "Switch to another" } : {})}
            >
              {info.teams.length > 1 ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="sm">
                      {team.name}
                      <ChevronDown className="size-3" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {info.teams.map((t) => (
                      <DropdownMenuItem key={t.id} onSelect={() => switchTeam(t.id)}>
                        <Check className={cn("size-4", t.id !== team.id && "invisible")} />
                        {t.name}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : (
                <span className="font-medium text-foreground">{team.name}</span>
              )}
            </Row>
          </SettingsCard>
        ) : (
          <SettingsCard className="mb-3">{createForm}</SettingsCard>
        )}
        <SettingsCard>
          <JoinWithCode className="px-4 py-3.5" />
        </SettingsCard>
      </SettingsSection>
      {team && view && (
        <SettingsSection
          title="Members"
          description="Anyone on the team can invite. They get Concors, sign in with any email, and enter the code."
        >
          <SettingsCard>
            <div className={box}>
              {view.members.map((m) => (
                <div key={m.id} className="flex items-center gap-3 px-4 py-2.5">
                  <PersonAvatar id={m.id} name={m.name} size={24} />
                  <span className="min-w-0 flex-1 truncate text-ui">
                    {m.name}
                    {m.id === user && <span className="text-muted-foreground"> (you)</span>}
                  </span>
                  {m.id === team.owner && (
                    <span className="text-xs text-muted-foreground">Owner</span>
                  )}
                </div>
              ))}
              {view.invites.map(({ code, ...i }) => (
                <div
                  key={i.id}
                  data-team-invite
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5"
                >
                  {i.email ? (
                    <Mail className="size-4 shrink-0 text-muted-foreground" />
                  ) : (
                    <Ticket className="size-4 shrink-0 text-muted-foreground" />
                  )}
                  <span className="min-w-0 flex-1 truncate text-ui text-muted-foreground">
                    {i.email ?? "Invite"}
                    {code && <span className="font-mono"> · {formatCode(code)}</span>}
                  </span>
                  <span className="text-xs text-muted-foreground">Invited</span>
                  {code && (
                    <Button size="sm" variant="ghost" onClick={() => void copyInvite(code)}>
                      Copy invite
                    </Button>
                  )}
                  {i.canRevoke && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={async () => {
                        await api.teamCommand(team.id, { kind: "revoke_invite", id: i.id });
                        await data.refresh();
                      }}
                    >
                      Revoke
                    </Button>
                  )}
                </div>
              ))}
              <form onSubmit={invite.onSubmit} className="flex flex-wrap items-end gap-2 px-4 py-3">
                <label className={cn(field, "min-w-48 flex-1")}>
                  <span className="sr-only">Their email, optional</span>
                  <Input name="email" type="email" placeholder="Their email (optional)" />
                </label>
                <Button type="submit" disabled={invite.busy}>
                  <UserPlus />
                  Invite
                </Button>
                {invite.error && (
                  <p role="alert" className="w-full text-ui text-destructive">
                    {invite.error}
                  </p>
                )}
                {notice && (
                  <p role="status" className="w-full text-xs text-muted-foreground">
                    {notice}
                  </p>
                )}
              </form>
            </div>
          </SettingsCard>
        </SettingsSection>
      )}
      {team && view && (
        <SettingsSection
          title="Bots"
          description="Bots keep the board current and get coding sessions going, always on the machine of whoever asks them."
          actions={
            <Button size="sm" variant="outline" onClick={() => setNewBot(true)}>
              <Plus />
              New bot
            </Button>
          }
        >
          <SettingsCard>
            <div className={box}>
              {view.bots.map((b) => (
                <div key={b.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <BotAvatar name={b.name} appearance={b.appearance} size={32} />
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">@{b.name}</div>
                    <div className="truncate text-xs text-muted-foreground">{b.instructions}</div>
                  </div>
                  {b.owner === user && info.models.length > 0 ? (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          aria-label={"Model for @" + b.name}
                          className="h-8 max-w-52 gap-1.5 font-normal"
                        >
                          <ModelLogo model={b.model} size={14} />
                          <span className="truncate font-mono text-xs">
                            {shortModelName(b.model)}
                          </span>
                          <ChevronDown className="size-3 shrink-0 opacity-60" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-68">
                        {info.models.map((m) => (
                          <DropdownMenuItem
                            key={m}
                            className="gap-2"
                            onSelect={async () => {
                              if (m === b.model) return;
                              await api.teamCommand(team.id, {
                                kind: "configure_bot",
                                botId: b.id,
                                model: m,
                              });
                              await data.refresh();
                            }}
                          >
                            <ModelLogo model={m} size={14} />
                            <span className="min-w-0 flex-1 truncate font-mono text-xs">
                              {shortModelName(m)}
                            </span>
                            <Check
                              className={cn("size-3.5 shrink-0", m !== b.model && "invisible")}
                            />
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 font-mono text-xs text-muted-foreground">
                      <ModelLogo model={b.model} size={14} />
                      {shortModelName(b.model)}
                    </span>
                  )}
                  {b.owner === user && (
                    <Button size="sm" variant="ghost" onClick={() => setCustomizing(b)}>
                      Character
                    </Button>
                  )}
                  {b.owner === user && (
                    <Button size="sm" variant="ghost" onClick={() => setSharing(b)}>
                      Sharing
                    </Button>
                  )}
                </div>
              ))}
              {!view.bots.length && (
                <p className="px-4 py-3.5 text-ui text-muted-foreground">
                  No bots yet. Make one, give it a job, then mention it in a channel.
                </p>
              )}
            </div>
          </SettingsCard>
        </SettingsSection>
      )}
      <SettingsSection
        title="Bot credits"
        description="Your bots’ replies cost what the model charges plus 10%. Coding sessions use the accounts on your own machine."
      >
        <SettingsCard>
          <div className="flex flex-wrap items-center gap-3 px-4 py-3.5">
            <CreditCard className="size-5 text-muted-foreground" />
            <div className="flex-1">
              <div className="font-medium">${(info.micros / 1e6).toFixed(2)} left</div>
              {!allowCheckout && (
                <div className="text-xs text-muted-foreground">Add credits on the desktop app.</div>
              )}
            </div>
            {allowCheckout && (
              <Button
                disabled={!info.checkoutAvailable}
                onClick={async () => {
                  const r = await api.buyTeamCredits();
                  await openExternal(r.url);
                }}
              >
                Add $10 in credits
              </Button>
            )}
          </div>
          {info.ledger.length > 0 && (
            <div className="border-t px-4 py-3">
              <table className="w-full text-xs">
                <thead className="text-left text-muted-foreground">
                  <tr>
                    <th className="pb-1 font-medium">Model</th>
                    <th className="pb-1 font-medium">When</th>
                    <th className="pb-1 text-right font-medium">Charged</th>
                  </tr>
                </thead>
                <tbody>
                  {info.ledger.slice(0, 8).map((row, i) => (
                    <tr key={i} className="border-t">
                      <td className="max-w-32 truncate py-1.5 font-mono">{row.model}</td>
                      <td className="py-1.5 text-muted-foreground">
                        {new Date(row.at).toLocaleString([], {
                          month: "short",
                          day: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                        {row.status !== "done" &&
                          " · " + (row.status === "reserved" ? "running" : "not charged")}
                      </td>
                      <td className="py-1.5 text-right tabular-nums">
                        ${((row.charged ?? 0) / 1e6).toFixed(4)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SettingsCard>
      </SettingsSection>
      {creating && (
        <Dialog open onOpenChange={(open) => !open && setCreating(false)}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>New team</DialogTitle>
              <DialogDescription>You’ll be its owner and can invite people.</DialogDescription>
            </DialogHeader>
            {createForm}
          </DialogContent>
        </Dialog>
      )}
      {newBot && <ConversationDialog mode="bot" onClose={() => setNewBot(false)} />}
      {customizing && team && (
        <CustomizeBotDialog
          botName={customizing.name}
          initialAppearance={customizing.appearance}
          onSave={async (appearance) => {
            await api.teamCommand(team.id, {
              kind: "configure_bot",
              botId: customizing.id,
              appearance,
            });
            await data.refresh();
          }}
          onClose={() => setCustomizing(null)}
        />
      )}
      {sharing && team && view && (
        <Dialog open onOpenChange={(open) => !open && setSharing(null)}>
          <DialogContent className="sm:max-w-md">
            <ShareForm
              bot={sharing}
              people={view.members.filter((m) => m.id !== user)}
              onSave={async (people) => {
                await api.teamCommand(team.id, { kind: "share", botId: sharing.id, people });
                await data.refresh();
                setSharing(null);
              }}
            />
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

function ShareForm({
  bot,
  people,
  onSave,
}: {
  bot: TeamView["bots"][number];
  people: { id: string; name: string }[];
  onSave: (people: string[]) => Promise<void>;
}) {
  const { busy, error, onSubmit } = useSubmit((f) => onSave(values(f, "people")));
  return (
    <form className="grid gap-4" onSubmit={onSubmit}>
      <DialogHeader>
        <DialogTitle>Who can message @{bot.name}</DialogTitle>
        <DialogDescription>
          Anyone in a channel with it can mention it there. These people can also message it
          directly.
        </DialogDescription>
      </DialogHeader>
      <Picker people={people} selected={bot.sharedWith} />
      {error && (
        <p role="alert" className="text-ui text-destructive">
          {error}
        </p>
      )}
      <DialogFooter>
        <Button type="submit" disabled={busy}>
          Save
        </Button>
      </DialogFooter>
    </form>
  );
}
