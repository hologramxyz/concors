import { Field, fieldLabel, fieldStack } from "@/components/ui/form-field";
import { EmptyState } from "@/components/ui/empty-state";
import {
  useContext,
  useId,
  useState,
  useRef,
  useEffect,
  type FormEvent,
  type ReactNode,
} from "react";
import { ChevronRight, Globe, Lock, Mail, Plus, UserPlus, Users } from "lucide-react";
import type { TeamCommand, TeamView } from "@concors/api-client";
import { cn } from "cn";
import { api } from "@/auth/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Details } from "@/components/ui/details";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { InlineError, InlineErrorForm } from "@/components/ui/inline-errors";
import { TeamProfile } from "./team-profile";
import { settingsInset } from "@/views/settings-classes";
import { Section as SettingsSection, SettingsCard } from "@/views/settings-primitives";
import { BotAvatar, CustomizeBotDialog, PersonAvatar } from "./avatars";
import { BotSettingsInPane } from "./bot-settings-pane";
import { BotSettingsSubView, BotSubViewHelp } from "./bot-settings-panel";
import { ChannelName } from "./channel-name";
import { CreateBotDialog } from "./create-bot-dialog";
import type { BotMachine } from "./use-bot-runtime";
import { botProfile } from "./bot-profile";
import { ModelPicker } from "./model-picker";
import { runners, type Runner } from "./bot-runners";
import { ModelLogo } from "./model-logo";
import { useSubmit } from "./use-submit";
import { shortModelName, useTeam } from "./state";
import { Checkbox } from "@/components/ui/choice";

const value = (f: FormData, key: string) => String(f.get(key) ?? "").trim();
const values = (f: FormData, key: string) => f.getAll(key).map(String);
/** The line that opens a form's optional part. */
const optional =
  "flex w-fit cursor-pointer list-none items-center gap-ds-1 rounded-ds-sm text-ui text-fg-secondary outline-none hover:text-fg-primary focus-visible:ring-1 focus-visible:ring-focus [&::-webkit-details-marker]:hidden";

function Choice({
  name,
  value: id,
  checked,
  aside,
  children,
}: {
  name: string;
  value: string;
  checked?: boolean;
  /** Shown beside the choice, outside its label, so it is not part of the choice's name. */
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center gap-2 rounded-lg pr-2 hover:bg-muted has-checked:bg-muted/60">
      <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 px-2 py-1.5 text-ui wrap-anywhere">
        <Checkbox name={name} value={id} defaultChecked={checked} />
        {children}
      </label>
      {aside && <span className="max-w-[45%] truncate text-xs text-muted-foreground">{aside}</span>}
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
  people: TeamView["members"];
  bots?: TeamView["bots"];
  selected?: string[];
}) {
  if (!people.length && !bots?.length) return null;
  return (
    <fieldset className="grid min-w-0 grid-cols-1 gap-0.5">
      {title && <legend className={cn("mb-ds-2", fieldLabel)}>{title}</legend>}
      {people.map((p) => (
        <Choice key={p.id} name="people" value={p.id} checked={selected.includes(p.id)}>
          <PersonAvatar id={p.id} name={p.name} image={p.image} size={20} />
          {p.name}
        </Choice>
      ))}
      {bots?.map((b) => (
        <Choice
          key={b.id}
          name="bots"
          value={b.id}
          aside={
            <span className="flex items-center gap-1 font-mono">
              <ModelLogo model={b.model} size={12} />
              <span className="truncate">{shortModelName(b.model)}</span>
            </span>
          }
        >
          <BotAvatar name={b.name} appearance={b.appearance} size={20} />
          <span className="min-w-0 truncate">{b.name}</span>
        </Choice>
      ))}
    </fieldset>
  );
}

type Bot = TeamView["bots"][number];

/** The longest bot name (api-client's botName: a letter and up to 30 more). */
const BOT_NAME_MAX = 31;
/** The count shows once a name is this long. */
const BOT_NAME_COUNT_FROM = 24;

type Profile = Pick<Bot, "name" | "role" | "instructions">;

export function BotNameField({ bot }: { bot?: Profile | undefined }) {
  const [nameLength, setNameLength] = useState(bot?.name.length ?? 0);
  const counting = nameLength >= BOT_NAME_COUNT_FROM;
  return (
    <Field label="Bot name" error={<InlineError name="name" />}>
      <div className="relative">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-muted-foreground"
        >
          @
        </span>
        <Input
          required
          name="name"
          className={counting ? "pr-12 pl-7" : "pl-7"}
          defaultValue={bot?.name}
          maxLength={BOT_NAME_MAX}
          onInput={(event) => setNameLength(event.currentTarget.value.length)}
          pattern="[a-zA-Z][a-zA-Z0-9_\-]*"
          title="Start with a letter. Use letters, numbers, underscores or hyphens."
          autoCapitalize="none"
          spellCheck={false}
          placeholder="chief"
        />
        {counting && (
          <span
            aria-live="polite"
            data-name-count=""
            className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-xs text-fg-tertiary tabular-nums"
          >
            {nameLength}/{BOT_NAME_MAX}
            <span className="sr-only"> characters</span>
          </span>
        )}
      </div>
    </Field>
  );
}

function BotRoleField({ bot }: { bot?: Profile | undefined }) {
  return (
    <Field label="Role" optional>
      <Input name="role" maxLength={80} defaultValue={bot?.role} placeholder="Release manager" />
    </Field>
  );
}

function BotInstructionsField({
  bot,
  personal = false,
}: {
  bot?: Profile | undefined;
  personal?: boolean;
}) {
  return (
    <Field
      label="Responsibilities"
      help={
        bot
          ? !personal &&
            "The bot uses this role and these instructions on every request. People who can use the bot can read both."
          : "Left blank, both come from the bot’s name."
      }
    >
      <Textarea
        name="instructions"
        className="min-w-0 resize-y"
        maxLength={1800}
        rows={personal ? 3 : 4}
        defaultValue={bot?.instructions}
        placeholder="Track release blockers, follow up on open reviews, and summarize what’s ready to ship."
      />
    </Field>
  );
}

function BotProfileFields({ bot }: { bot: Profile }) {
  return (
    <div className={fieldStack}>
      <BotNameField bot={bot} />
      <BotRoleDetails bot={bot} />
    </div>
  );
}

/**
 * A bot's role and responsibilities, folded away: whatever is left out is read from its name
 * (see `botProfile`), so a new bot needs neither.
 */
export function BotRoleDetails({
  bot,
  personal = false,
}: {
  bot?: Profile | undefined;
  personal?: boolean;
}) {
  return (
    <Details defaultOpen={!!bot} className="group/profile">
      <summary className={optional}>
        <ChevronRight
          aria-hidden="true"
          className="size-ds-icon-xs shrink-0 transition-transform duration-(--ds-motion-duration-quick) ease-ds-move group-data-expanded/profile:rotate-90 motion-reduce:transition-none"
        />
        Role and responsibilities (optional)
      </summary>
      <div className={cn("mt-ds-3", fieldStack)}>
        <BotRoleField bot={bot} />
        <BotInstructionsField bot={bot} personal={personal} />
      </div>
    </Details>
  );
}

const RENAMING = "Renaming changes how you @mention the bot. Your conversations stay here.";

/** Saves what changed of a bot's name, role and responsibilities, from its form. */
function useEditBot(bot: Bot, onSaved: () => void) {
  const { team, data } = useTeam();
  return useSubmit(async (form) => {
    if (!team) return;
    const { name, role, instructions } = botProfile(form);
    if (name !== bot.name || role !== bot.role || instructions !== bot.instructions) {
      await api.teamCommand(team.id, {
        kind: "configure_bot",
        botId: bot.id,
        ...(name !== bot.name ? { name } : {}),
        ...(role !== bot.role ? { role } : {}),
        ...(instructions !== bot.instructions ? { instructions } : {}),
      });
      await data.refresh();
    }
    onSaved();
  });
}

export function EditBotDialog({ bot, onClose }: { bot: Bot; onClose: () => void }) {
  const { busy, error, onSubmit } = useEditBot(bot, onClose);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent className="sm:max-w-md" showCloseButton={!busy}>
        <InlineErrorForm className="grid grid-cols-1 gap-4" onSubmit={onSubmit}>
          <DialogHeader>
            <DialogTitle>Edit bot</DialogTitle>
            <DialogDescription>{RENAMING}</DialogDescription>
          </DialogHeader>
          <BotProfileFields bot={bot} />
          {error && (
            <p role="alert" className="text-ui text-status-danger">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? "Saving…" : "Save changes"}
            </Button>
          </DialogFooter>
        </InlineErrorForm>
      </DialogContent>
    </Dialog>
  );
}

const PROFILE = ["name", "role", "instructions"] as const;

/**
 * Edit bot, in Manage bots: its avatar, a block with its name, role and responsibilities, then
 * whatever else of it can change (`children`), each in a block of its own.
 */
export function EditBotView({
  bot,
  avatar,
  personal = false,
  busy,
  error,
  onSubmit,
  onBack,
  children,
}: {
  bot: Profile;
  avatar: ReactNode;
  personal?: boolean;
  busy: boolean;
  error: string;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onBack: () => void;
  children?: ReactNode;
}) {
  const form = useId();
  const [changed, setChanged] = useState(false);
  return (
    <BotSettingsSubView
      title="Edit bot"
      busy={busy}
      error={error}
      footer={
        <Button type="submit" form={form} size="lg" disabled={!changed || busy}>
          {busy ? "Saving…" : "Save changes"}
        </Button>
      }
      onBack={onBack}
    >
      <div className="mb-ds-5 flex justify-center">{avatar}</div>
      {!personal && <BotSubViewHelp>{RENAMING}</BotSubViewHelp>}
      {/* What `children` hold is outside it: a form in one of them would submit this one too. */}
      <InlineErrorForm
        id={form}
        onSubmit={onSubmit}
        onInput={(event) => {
          const { elements } = event.currentTarget;
          setChanged(
            PROFILE.some((key) => {
              const field = elements.namedItem(key);
              return !!field && "value" in field && field.value !== bot[key];
            }),
          );
        }}
      >
        <SettingsCard>
          <div className={settingsInset}>
            <BotNameField bot={bot} />
          </div>
          <div className={settingsInset}>
            <BotRoleField bot={bot} />
          </div>
          <div className={settingsInset}>
            <BotInstructionsField bot={bot} personal={personal} />
          </div>
        </SettingsCard>
      </InlineErrorForm>
      {children}
    </BotSettingsSubView>
  );
}

export function EditBotInPane({
  bot,
  onClose,
  ...view
}: {
  bot: Bot;
  avatar: ReactNode;
  onClose: () => void;
  children?: ReactNode;
}) {
  return <EditBotView bot={bot} {...view} {...useEditBot(bot, onClose)} onBack={onClose} />;
}

/** Start a channel, make a bot, or add people and bots to a channel. */
interface ConversationProps {
  mode: "channel" | "bot" | "add";
  personalBot?: BotMachine;
  roomId?: string;
  onClose: () => void;
}

export function ConversationDialog(props: ConversationProps) {
  if (props.mode === "bot") return <CreateBotDialog {...props} />;
  return <RoomDialog {...props} mode={props.mode} />;
}

function RoomDialog({ mode, roomId, onClose }: ConversationProps & { mode: "channel" | "add" }) {
  const { user, team, data, home, go } = useTeam();
  const solo = !!team && team.id === home.data?.personalSpaceId;
  const view = data.data;
  const [visibility, setVisibility] = useState<"public" | "private">("public");
  const room = view?.rooms.find((r) => r.id === roomId);
  const peers = view?.members.filter((m) => m.id !== user) ?? [];
  const { busy, error, onSubmit } = useSubmit(async (f) => {
    const space = team?.id;
    if (!space) throw new Error("Reconnect your account and try again.");
    let op: TeamCommand;
    const people = values(f, "people"),
      bots = values(f, "bots");
    if (mode === "add" && roomId) op = { kind: "add", roomId, people, bots };
    else {
      const topic = value(f, "topic");
      const description = value(f, "description");
      op = {
        kind: "room",
        type: "channel",
        name: value(f, "name"),
        ...(topic ? { topic } : {}),
        ...(description ? { description } : {}),
        visibility: solo ? "private" : visibility,
        people,
        bots,
      };
    }
    const result = await api.teamCommand(space, op);
    await data.refresh();
    onClose();
    go("room", result.id);
  });
  if (!team || !view) return null;
  const usable = view?.bots.filter((b) => b.canDm && !b.externalProvider) ?? [];
  const title = {
    channel: solo ? "Channel with my bots" : "New channel",
    add: room ? (
      <>
        Add to <ChannelName channel={room} />
      </>
    ) : (
      "Add to channel"
    ),
  }[mode];
  const description = {
    channel: solo
      ? "Mention a managed bot with @ to get a reply. Bots using your own agent stay in private chats."
      : "Anyone in the channel can mention a team bot. Private bots can’t join team channels.",
    add: solo
      ? "Choose which of your managed bots to add."
      : "Only team bots can join. Private bots stay in your bot chats.",
  }[mode];
  const submit = {
    channel: "Create channel",
    add: solo ? "Add bots" : "Add participants",
  }[mode];
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <InlineErrorForm className="grid grid-cols-1 gap-4" onSubmit={onSubmit}>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          {mode === "channel" && (
            <Field label="Channel name" error={<InlineError name="name" />}>
              <Input required name="name" maxLength={80} placeholder="release" />
            </Field>
          )}
          {mode === "channel" && (
            <div className={fieldStack}>
              <Field label="Topic" optional>
                <Input
                  name="topic"
                  maxLength={250}
                  placeholder="What is this channel working on?"
                />
              </Field>
              {!solo && (
                <fieldset className="min-w-0">
                  <legend className={cn("mb-ds-2", fieldLabel)}>Visibility</legend>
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
              )}
              {!solo && <Picker title="People" people={peers} />}
              {solo && !usable.length ? (
                <EmptyState compact title="No Concors Managed bots yet" inset="flush" />
              ) : (
                <Picker title="Bots" people={[]} bots={usable} />
              )}
            </div>
          )}
          {mode === "add" && room && (
            <div className={fieldStack}>
              {!solo && (
                <Picker title="People" people={peers.filter((p) => !room.people.includes(p.id))} />
              )}
              <Picker
                title="Bots"
                people={[]}
                bots={usable.filter((b) => !room.bots.includes(b.id))}
              />
            </div>
          )}
          {error && (
            <p role="alert" className="text-ui text-status-danger">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? "Working…" : submit}
            </Button>
          </DialogFooter>
        </InlineErrorForm>
      </DialogContent>
    </Dialog>
  );
}

function RunnerIcon({ runner }: { runner: Runner }) {
  const Icon = runners[runner].icon;
  return <Icon aria-hidden="true" className="size-ds-icon-sm" />;
}

function InvitationActions({ teamId, id, email }: { teamId: string; id: string; email: string }) {
  const { data } = useTeam();
  const [sent, setSent] = useState(false);
  const manage = useSubmit(async (f) => {
    setSent(false);
    const action = value(f, "action");
    if (action !== "resend" && action !== "revoke") return;
    const kind = action === "resend" ? "resend_invite" : "revoke_invite";
    await api.teamCommand(teamId, { kind, id });
    if (kind === "resend_invite") setSent(true);
    await data.refresh();
  });
  return (
    <form className="flex flex-wrap items-center gap-1" onSubmit={manage.onSubmit}>
      <Button
        type="submit"
        name="action"
        value="resend"
        size="md"
        variant="ghost"
        disabled={manage.busy}
        aria-label={"Resend invitation to " + email}
      >
        Resend
      </Button>
      <Button
        type="submit"
        name="action"
        value="revoke"
        size="md"
        variant="ghost"
        disabled={manage.busy}
        aria-label={"Revoke invitation to " + email}
      >
        Revoke
      </Button>
      {sent && (
        <span role="status" className="text-xs text-fg-secondary">
          Email resent
        </span>
      )}
      {manage.error && (
        <p role="alert" className="w-full text-ui text-status-danger">
          {manage.error}
        </p>
      )}
    </form>
  );
}

function JoinInvitation({ id, name }: { id: string; name: string }) {
  const { home, switchTeam, go } = useTeam();
  const join = useSubmit(async () => {
    const r = await api.joinTeam(id);
    await home.refresh();
    switchTeam(r.id);
    go("personal");
  });
  return (
    <form className="flex flex-wrap items-center gap-ds-3 px-ds-4 py-ds-3" onSubmit={join.onSubmit}>
      <Users className="size-ds-icon-sm text-fg-secondary" />
      <span className="flex-1 text-ui">
        You’re invited to <b>{name}</b>
      </span>
      <Button type="submit" size="md" disabled={join.busy}>
        Join {name}
      </Button>
      {join.error && (
        <p role="alert" className="w-full text-ui text-status-danger">
          {join.error}
        </p>
      )}
    </form>
  );
}

export function TeamSettings() {
  // Only the selected workspace's team. In Personal, `team` is still the first one the account has.
  const {
    user,
    home,
    data,
    activeTeam: team,
    switchTeam,
    settingsTarget,
    clearSettingsTarget,
  } = useTeam();
  const members = useRef<HTMLDivElement>(null);
  const inviteEmail = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!settingsTarget || !data.data) return;
    const target = settingsTarget === "invite" ? inviteEmail.current : members.current;
    target?.focus();
    target?.scrollIntoView({ block: "center" });
    clearSettingsTarget();
  }, [settingsTarget, data.data, clearSettingsTarget]);
  const info = home.data;
  const view = data.data;
  const [notice, setNotice] = useState("");
  const [creating, setCreating] = useState(false);
  const [newBot, setNewBot] = useState(false);
  const [editing, setEditing] = useState<Bot | null>(null);
  const [sharing, setSharing] = useState<TeamView["bots"][number] | null>(null);
  const [customizing, setCustomizing] = useState<TeamView["bots"][number] | null>(null);
  const create = useSubmit(async (f) => {
    const r = await api.createTeam(value(f, "name"));
    await home.refresh();
    setCreating(false);
    switchTeam(r.id);
  });
  const invite = useSubmit(async (f) => {
    if (!team) return;
    setNotice("");
    const email = value(f, "email");
    await api.teamCommand(team.id, { kind: "invite", email });
    setNotice("Invitation emailed to " + email + ".");
    await data.refresh();
  });
  if (!info) return <p className="text-muted-foreground">Loading your team…</p>;
  const createForm = (
    <form onSubmit={create.onSubmit} className="flex flex-wrap items-end gap-ds-2 px-ds-4 py-ds-3">
      <Field label="Team name" className="min-w-48 flex-1">
        <Input required name="name" maxLength={80} placeholder="Hologram" />
      </Field>
      <Button type="submit" disabled={create.busy}>
        Create team
      </Button>
      {create.error && (
        <p role="alert" className="w-full text-ui text-status-danger">
          {create.error}
        </p>
      )}
    </form>
  );
  return (
    <>
      <SettingsSection
        title="Team"
        actions={
          team && (
            <Button variant="outline" size="md" onClick={() => setCreating(true)}>
              <Plus />
              New team
            </Button>
          )
        }
      >
        {info.invitations.length > 0 && (
          <SettingsCard className="mb-ds-3">
            <div className="divide-y">
              {info.invitations.map((i) => (
                <JoinInvitation key={i.id} id={i.id} name={i.name} />
              ))}
            </div>
          </SettingsCard>
        )}
        {team ? (
          <SettingsCard>
            <TeamProfile team={team} key={JSON.stringify([team.id, team.name, team.logo])} />
          </SettingsCard>
        ) : info.teams.length > 0 ? (
          <EmptyState
            icon={<Users />}
            title="No team in Personal"
            action={
              <Button size="xl" onClick={() => setCreating(true)}>
                New team
              </Button>
            }
          />
        ) : (
          <SettingsCard>{createForm}</SettingsCard>
        )}
      </SettingsSection>
      {team && view && (
        <SettingsSection
          title="Members"
          description="Use your teammate’s verified Concors email. Only pilot members can join. Invitations expire in 30 days."
        >
          <SettingsCard>
            <div
              className="divide-y"
              ref={members}
              tabIndex={-1}
              role="group"
              aria-label="Team members"
            >
              {view.members.map((m) => (
                <div key={m.id} className="flex items-center gap-ds-3 px-ds-4 py-ds-3">
                  <PersonAvatar id={m.id} name={m.name} image={m.image} size={36} />
                  <span className="flex min-w-0 flex-1 items-center gap-ds-2 text-ui">
                    <span className="truncate">{m.name}</span>
                    {m.id === user && <Badge variant="secondary">You</Badge>}
                  </span>
                  {m.id === team.owner && <Badge variant="secondary">Owner</Badge>}
                </div>
              ))}
              {view.invites.map((i) => (
                <div
                  key={i.id}
                  data-team-invite
                  className="flex flex-wrap items-center gap-x-ds-3 gap-y-ds-1 px-ds-4 py-ds-3"
                >
                  <Mail className="size-ds-icon-sm shrink-0 text-fg-secondary" />
                  <span className="min-w-0 flex-1 truncate text-ui text-fg-secondary">
                    {i.email}
                  </span>
                  <span className="text-xs text-fg-secondary">Pending</span>
                  {i.canRevoke && (
                    <InvitationActions key={i.id} teamId={team.id} id={i.id} email={i.email} />
                  )}
                </div>
              ))}
              <form
                onSubmit={invite.onSubmit}
                className="flex flex-wrap items-end gap-ds-2 px-ds-4 py-ds-3"
              >
                <Field label="Teammate’s email" className="min-w-48 flex-1">
                  <Input
                    ref={inviteEmail}
                    name="email"
                    type="email"
                    required
                    maxLength={254}
                    placeholder="name@company.com"
                    onChange={() => setNotice("")}
                  />
                </Field>
                <Button type="submit" variant="secondary" disabled={invite.busy}>
                  <UserPlus />
                  {invite.busy ? "Sending…" : "Send invite"}
                </Button>
                {invite.error && (
                  <p role="alert" className="w-full text-ui text-status-danger">
                    {invite.error}
                  </p>
                )}
                {notice && (
                  <p role="status" className="w-full text-xs text-fg-secondary">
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
          description="Bots can start coding sessions on the machine of the person who asks them."
          actions={
            <Button size="md" variant="outline" onClick={() => setNewBot(true)}>
              <Plus />
              New bot
            </Button>
          }
        >
          <SettingsCard>
            <div className="divide-y">
              {view.bots.map((b) => (
                <div key={b.id} className="flex flex-wrap items-center gap-ds-3 px-ds-4 py-ds-3">
                  <BotAvatar name={b.name} appearance={b.appearance} size={36} />
                  <div className="min-w-0 flex-1 basis-32">
                    <div className="truncate text-ui font-medium">{b.name}</div>
                    <div className="truncate text-xs text-fg-secondary">
                      {b.role || b.instructions}
                    </div>
                  </div>
                  {b.externalProvider ? (
                    // Its provider picks the model, so there is none to show or replace here.
                    <span className="inline-flex items-center gap-ds-2 text-xs text-fg-secondary">
                      <RunnerIcon runner={b.externalProvider} />
                      {runners[b.externalProvider].label}
                    </span>
                  ) : b.owner === user && info.models.length > 0 ? (
                    <ModelPicker
                      label={"Model for " + b.name}
                      model={b.model}
                      placement="settings"
                      onSelect={async (model) => {
                        await api.teamCommand(team.id, {
                          kind: "configure_bot",
                          botId: b.id,
                          model,
                        });
                        await data.refresh();
                      }}
                    />
                  ) : (
                    <span className="inline-flex items-center gap-ds-2 font-mono text-xs text-fg-secondary">
                      <ModelLogo model={b.model} size={14} />
                      {shortModelName(b.model)}
                    </span>
                  )}
                  {b.owner === user && (
                    <Button
                      size="md"
                      variant="ghost"
                      aria-label={`Edit ${b.name}`}
                      onClick={() => setEditing(b)}
                    >
                      Edit
                    </Button>
                  )}
                  {b.owner === user && (
                    <Button size="md" variant="ghost" onClick={() => setCustomizing(b)}>
                      Character
                    </Button>
                  )}
                  {b.owner === user && (
                    <Button size="md" variant="ghost" onClick={() => setSharing(b)}>
                      Sharing
                    </Button>
                  )}
                </div>
              ))}
              {!view.bots.length && <EmptyState compact title="No bots yet" inset="card" />}
            </div>
          </SettingsCard>
        </SettingsSection>
      )}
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
      {editing && <EditBotDialog bot={editing} onClose={() => setEditing(null)} />}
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
      {sharing && team && view && <ShareBotDialog bot={sharing} onClose={() => setSharing(null)} />}
    </>
  );
}

export function ShareBotDialog({
  bot,
  onClose,
}: {
  bot: TeamView["bots"][number];
  onClose: () => void;
}) {
  const pane = useContext(BotSettingsInPane);
  const form = useId();
  const { user, team, data } = useTeam();
  const { busy, error, onSubmit } = useSubmit(async (form) => {
    if (!team) return;
    await api.teamCommand(team.id, {
      kind: "share",
      botId: bot.id,
      people: values(form, "people"),
      ...(bot.externalProvider ? { everyone: form.has("everyone") } : {}),
    });
    await data.refresh();
    onClose();
  });
  if (!team || !data.data || bot.owner !== user) return null;
  const people = data.data.members.filter((member) => member.id !== user);
  const description = bot.externalProvider
    ? "Everyone in the team, or only the people you pick, can message it, each in a private chat. Their messages use your provider account."
    : "Anyone in a channel with it can mention it there. These people can also message it directly.";
  const everyone = bot.externalProvider && (
    <Choice name="everyone" value="on" checked={!!bot.sharedWithTeam}>
      <Users className="size-ds-icon-sm" />
      Everyone in {team.name}
    </Choice>
  );
  if (pane)
    return (
      <BotSettingsSubView
        title={bot.externalProvider ? "Share with teammates" : "Manage access"}
        busy={busy}
        error={error}
        footer={
          <Button type="submit" form={form} size="lg" disabled={busy}>
            Save
          </Button>
        }
        onBack={onClose}
      >
        <BotSubViewHelp>{description}</BotSubViewHelp>
        <form id={form} onSubmit={onSubmit}>
          {(!!people.length || everyone) && (
            <SettingsCard className="*:p-ds-2">
              {everyone && <div>{everyone}</div>}
              <Picker people={people} selected={bot.sharedWith} />
            </SettingsCard>
          )}
        </form>
      </BotSettingsSubView>
    );
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form className="grid grid-cols-1 gap-4" onSubmit={onSubmit}>
          <DialogHeader>
            <DialogTitle className="truncate">{"Who can message " + bot.name}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          {everyone}
          <Picker people={people} selected={bot.sharedWith} />
          {error && (
            <p role="alert" className="text-ui text-status-danger">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="submit" disabled={busy}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
