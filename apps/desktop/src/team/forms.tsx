import { Field, fieldLabel, fieldStack } from "@/components/ui/form-field";
import { EmptyState } from "@/components/ui/empty-state";
import { MachineScope } from "@/machines/fleet";
import { useFleet } from "@/machines/fleet-context";
import { useState, type ReactNode } from "react";
import { ChevronRight, Globe, Lock, Mail, Plus, UserPlus, Users } from "lucide-react";
import type { TeamCommand, TeamView } from "@concors/api-client";
import { cn } from "cn";
import { api } from "@/auth/api";
import { apiCache } from "@/data/api-resource";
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
import { Select, SelectOption } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { InlineError, InlineErrorForm } from "@/components/ui/inline-errors";
import { TeamProfile } from "./team-profile";
import { Section as SettingsSection, SettingsCard } from "@/views/settings-primitives";
import { BotAvatar, CustomizeBotDialog, NewBotDialog, PersonAvatar } from "./avatars";
import { AgentBotSetup, BotRuntimeChoice } from "./bot-runtime";
import { useBotRuntime, type BotMachine } from "./use-bot-runtime";
import { ExternalSetup } from "./external-setup";
import { externalConfig, type ExternalProvider } from "./external-provider";
import { botProfile } from "./bot-profile";
import { ModelPicker } from "./model-picker";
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
          <span className="min-w-0 truncate">@{b.name}</span>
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

export function BotProfileFields({
  bot,
  personal = false,
  fixedName = false,
}: {
  bot?: Pick<Bot, "name" | "role" | "instructions">;
  personal?: boolean;
  fixedName?: boolean;
}) {
  const [nameLength, setNameLength] = useState(bot?.name.length ?? 0);
  const counting = nameLength >= BOT_NAME_COUNT_FROM;
  return (
    <>
      <div className={fieldStack}>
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
              readOnly={fixedName}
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
        <BotRoleDetails bot={bot} personal={personal} />
      </div>
    </>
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
  bot?: Pick<Bot, "role" | "instructions"> | undefined;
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
        <Field label="Role" optional>
          <Input
            name="role"
            maxLength={80}
            defaultValue={bot?.role}
            placeholder="Release manager"
          />
        </Field>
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
      </div>
    </Details>
  );
}

export function EditBotDialog({ bot, onClose }: { bot: Bot; onClose: () => void }) {
  const { team, data } = useTeam();
  const { busy, error, onSubmit } = useSubmit(async (form) => {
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
    onClose();
  });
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
            <DialogDescription>
              Renaming changes how you @mention the bot. Your conversations stay here.
            </DialogDescription>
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

/** Start a channel, make a bot, or add people and bots to a channel. */
export function ConversationDialog({
  mode,
  roomId,
  personalBot,
  onClose,
}: {
  mode: "channel" | "bot" | "add";
  personalBot?: BotMachine;
  roomId?: string;
  onClose: () => void;
}) {
  const { user, team, data, home, go, activeTeam } = useTeam();
  const solo = !!personalBot || (!!team && team.id === home.data?.personalSpaceId);
  const fleet = useFleet();
  const runtime = useBotRuntime(
    personalBot,
    !!user &&
      home.data?.personalSpaceId !== undefined &&
      (!activeTeam || !!home.data?.privateBotWorkspaces),
  );
  const view = data.data;
  const [external, setExternal] = useState<ExternalProvider | null>(null);
  const canConnect = !!personalBot && !activeTeam && !!home.data?.externalBots;
  const models = home.data?.models ?? [];
  const [selectedModel, setSelectedModel] = useState(models[0] ?? "");
  const [visibility, setVisibility] = useState<"public" | "private">("public");
  const [appearance, setAppearance] = useState<Record<string, unknown> | null>(null);
  const effectiveModel = models.includes(selectedModel) ? selectedModel : (models[0] ?? "");
  const room = view?.rooms.find((r) => r.id === roomId);
  const peers = view?.members.filter((m) => m.id !== user) ?? [];
  const { busy, error, onSubmit } = useSubmit(async (f) => {
    if (personalBot) {
      const profile = botProfile(f);
      if (
        runtime.bots.some((a) => a.personalBot.name === profile.name) ||
        view?.bots.some((b) => b.name === profile.name)
      )
        throw new Error("You already have a personal bot with that name.");
      if (external && !canConnect)
        throw new Error("Return to Personal and reconnect your account.");
      if (!external && runtime.own) {
        const id = await runtime.create(profile);
        onClose();
        if (fleet && runtime.source)
          fleet.visit(runtime.source.host, { kind: "teams", then: () => go("agent-bot", id) });
        else go("agent-bot", id);
        return;
      }
      if (!external && (!runtime.managed || !effectiveModel))
        throw new Error("Choose an available managed model.");
    }
    // Private bots backed by a service use the owner’s personal space.
    let space = team?.id;
    if (personalBot && !space) {
      const { id } = await api.ensurePersonalSpace();
      const current = home.resource.getSnapshot().data;
      if (!current) throw new Error("Reconnect your account and try again.");
      home.resource.set({ ...current, personalSpaceId: id });
      space = id;
    }
    if (!space) throw new Error("Reconnect your account and try again.");
    let op: TeamCommand;
    const people = values(f, "people"),
      bots = values(f, "bots");
    if (mode === "bot" && external)
      op = {
        kind: "connect_bot",
        name: botProfile(f).name,
        connection: externalConfig(external, f),
      };
    else if (mode === "bot")
      op = {
        kind: "bot",
        ...(personalBot && activeTeam ? { workspaceId: activeTeam.id } : {}),
        model: effectiveModel,
        ...botProfile(f),
        ...(appearance ? { appearance } : {}),
        people,
      };
    else if (mode === "add" && roomId) op = { kind: "add", roomId, people, bots };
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
    let result = await api.teamCommand(space, op);
    // A new bot opens straight into a direct message with it.
    if (mode === "bot")
      result = await api.teamCommand(space, {
        kind: "room",
        type: "dm",
        name: botProfile(f).name,
        people: [],
        bots: [result.id],
      });
    if (team) await data.refresh();
    else {
      apiCache().invalidate("personal-space:" + space);
    }
    onClose();
    go("room", result.id);
  });
  if (!personalBot && (!team || !view)) return null;
  const usable = view?.bots.filter((b) => b.canDm && !b.externalProvider) ?? [];
  const title = {
    channel: solo ? "Channel with my bots" : "New channel",
    bot: solo ? "New personal bot" : "New bot",
    add: "Add to #" + (room?.name ?? "channel"),
  }[mode];
  const description = {
    channel: solo
      ? "Mention a managed bot with @ to get a reply. Bots using your own agent stay in private chats."
      : "People and bots together. Anyone here can ask the channel’s bots for help.",
    bot: solo
      ? activeTeam
        ? "Only you can use this bot in " + activeTeam.name + "."
        : "Only you can use this bot in Personal."
      : "Concors Managed runs team bots. Each person uses their own bot credits.",
    add: solo
      ? "Choose which of your managed bots to add."
      : "Everyone in the channel can mention the bots you add.",
  }[mode];
  const submit = {
    channel: "Create channel",
    bot: "Create bot",
    add: solo ? "Add bots" : "Add participants",
  }[mode];
  if (mode === "bot")
    return (
      <NewBotDialog
        title={title}
        description={description}
        taken={[
          ...(view?.bots.map((b) => b.name) ?? []),
          ...runtime.bots.map((a) => a.personalBot.name),
        ]}
        customizable={!external && !runtime.own}
        external={!!external}
        busy={busy}
        error={error}
        canCreate={
          external
            ? canConnect
            : runtime.own
              ? runtime.ready
              : !!models.length && (!personalBot || runtime.managed)
        }
        onAppearance={setAppearance}
        onSubmit={onSubmit}
        onClose={onClose}
        setup={
          <>
            {personalBot && (
              <BotRuntimeChoice
                runtime={runtime}
                external={external}
                onExternal={canConnect ? setExternal : undefined}
              />
            )}
            {external ? (
              <ExternalSetup provider={external} />
            ) : runtime.own ? (
              <MachineScope source={runtime.source}>
                {runtime.machines && (runtime.machines.length > 1 || !runtime.source) && (
                  <Field label="Machine">
                    <Select
                      aria-label="Machine"
                      value={runtime.machine ?? ""}
                      onValueChange={runtime.pick}
                      disabled={busy}
                    >
                      {!runtime.source && (
                        <SelectOption value={runtime.machine ?? ""} disabled>
                          Disconnected
                        </SelectOption>
                      )}
                      {runtime.machines.map(({ host, canEdit, indexed }) => (
                        <SelectOption
                          key={host.machineId}
                          value={host.machineId}
                          disabled={!canEdit && !indexed}
                        >
                          {host.label}
                        </SelectOption>
                      ))}
                    </Select>
                  </Field>
                )}
                <AgentBotSetup runtime={runtime} />
              </MachineScope>
            ) : (
              <Field group label="Model">
                {models.length > 0 ? (
                  <ModelPicker label="Model" model={effectiveModel} onSelect={setSelectedModel} />
                ) : (
                  <EmptyState
                    compact
                    role="status"
                    title="No models on this server yet"
                    inset="flush"
                  />
                )}
              </Field>
            )}
            {!external && <BotRoleDetails personal={!!personalBot} />}
            {!solo && !!peers.length && (
              <Details className="group/share">
                <summary className={optional}>
                  <ChevronRight
                    aria-hidden="true"
                    className="size-ds-icon-xs shrink-0 transition-transform duration-(--ds-motion-duration-quick) ease-ds-move group-data-expanded/share:rotate-90 motion-reduce:transition-none"
                  />
                  Share with teammates (optional)
                </summary>
                <div className="mt-ds-3">
                  <Picker title="Who else can message it" people={peers} />
                </div>
              </Details>
            )}
          </>
        }
      />
    );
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

const box = "divide-y";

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
    <form
      className="flex min-h-(--ds-size-row-avatar) flex-wrap items-center gap-ds-3 px-ds-4 py-ds-2"
      onSubmit={join.onSubmit}
    >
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
  const { user, home, data, team, switchTeam } = useTeam();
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
          info.teams.length > 0 && (
            <Button variant="outline" size="md" onClick={() => setCreating(true)}>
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
                <JoinInvitation key={i.id} id={i.id} name={i.name} />
              ))}
            </div>
          </SettingsCard>
        )}
        {team ? (
          <SettingsCard className="mb-3">
            <TeamProfile team={team} key={JSON.stringify([team.id, team.name, team.logo])} />
          </SettingsCard>
        ) : (
          <SettingsCard className="mb-3">{createForm}</SettingsCard>
        )}
      </SettingsSection>
      {team && view && (
        <SettingsSection
          title="Members"
          description="Use your teammate’s verified Concors email. Only pilot members can join. Invitations expire in 30 days."
        >
          <SettingsCard>
            <div className={box}>
              {view.members.map((m) => (
                <div
                  key={m.id}
                  className="flex min-h-(--ds-size-row-avatar) items-center gap-ds-3 px-ds-4 py-ds-2"
                >
                  <PersonAvatar id={m.id} name={m.name} image={m.image} size={36} />
                  <span className="min-w-0 flex-1 truncate text-ui">
                    {m.name}
                    {m.id === user && <span className="text-fg-secondary"> (you)</span>}
                  </span>
                  {m.id === team.owner && <span className="text-xs text-fg-secondary">Owner</span>}
                </div>
              ))}
              {view.invites.map((i) => (
                <div
                  key={i.id}
                  data-team-invite
                  className="flex min-h-(--ds-size-row) flex-wrap items-center gap-x-ds-3 gap-y-ds-1 px-ds-4 py-ds-1"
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
            <div className={box}>
              {view.bots.map((b) => (
                <div
                  key={b.id}
                  className="flex min-h-(--ds-size-row-avatar) flex-wrap items-center gap-ds-3 px-ds-4 py-ds-2"
                >
                  <BotAvatar name={b.name} appearance={b.appearance} size={36} />
                  <div className="min-w-0 flex-1 basis-32">
                    <div className="truncate font-medium">@{b.name}</div>
                    <div className="truncate text-xs text-fg-secondary">
                      {b.role || b.instructions}
                    </div>
                  </div>
                  {b.owner === user && info.models.length > 0 ? (
                    <ModelPicker
                      label={"Model for @" + b.name}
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
                      aria-label={`Edit @${b.name}`}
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
  const { user, team, data } = useTeam();
  const { busy, error, onSubmit } = useSubmit(async (form) => {
    if (!team) return;
    await api.teamCommand(team.id, {
      kind: "share",
      botId: bot.id,
      people: values(form, "people"),
    });
    await data.refresh();
    onClose();
  });
  if (!team || !data.data || bot.owner !== user) return null;
  const people = data.data.members.filter((member) => member.id !== user);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form className="grid grid-cols-1 gap-4" onSubmit={onSubmit}>
          <DialogHeader>
            <DialogTitle className="truncate">Who can message @{bot.name}</DialogTitle>
            <DialogDescription>
              Anyone in a channel with it can mention it there. These people can also message it
              directly.
            </DialogDescription>
          </DialogHeader>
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
