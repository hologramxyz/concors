import { rememberGreeting } from "./greeting-memory";
import { useEffect, useRef, useState } from "react";
import { ChevronDown, Link, Lock, Plus, Users } from "lucide-react";
import { cn } from "cn";
import { api } from "@/auth/api";
import { apiCache } from "@/data/api-resource";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/choice";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, fieldHelp, fieldStack } from "@/components/ui/form-field";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Select, SelectOption } from "@/components/ui/select";
import { MachineScope } from "@/machines/fleet";
import { useFleet } from "@/machines/fleet-context";
import { NewBotDialog, PersonAvatar } from "./avatars";
import { botProfile } from "./bot-profile";
import { AgentBotSetup, BotRuntimeChoice } from "./bot-runtime";
import { runners, type Runner } from "./bot-runners";
import {
  externalConfig,
  markAppearance,
  type ConnectMode,
  type SetupLink,
} from "./external-provider";
import { ExternalSetup } from "./external-setup";
import { copyText } from "@/lib/clipboard";
import { useTeam } from "./state";
import { useBotRuntime, type BotMachine } from "./use-bot-runtime";
import { useSubmit } from "./use-submit";

function lastRunner(key: string, options: Runner[]) {
  try {
    const saved = localStorage.getItem(key);
    return options.find((id) => id === saved);
  } catch {
    return undefined;
  }
}

export function CreateBotDialog({
  personalBot,
  onClose,
}: {
  personalBot?: BotMachine;
  onClose: () => void;
}) {
  const { user, team, data, home, go, activeTeam, solo, soloData, goSolo } = useTeam();
  const fleet = useFleet();
  const runtime = useBotRuntime(personalBot);
  const model = home.data?.models[0];
  const privateCloud =
    !!personalBot &&
    !!user &&
    home.data?.personalSpaceId !== undefined &&
    (!activeTeam || !!home.data?.privateBotWorkspaces) &&
    !!model;
  const canShare = !!user && !!team && !!model && (!personalBot || !!activeTeam);
  // A connected bot lives where it is created: Personal, or the team it can be shared in.
  const teamConnect = !!activeTeam && !!team && !!home.data?.externalSharing;
  // Team Settings opens this without a computer: a connected bot needs none.
  const canConnect =
    !!home.data?.externalBots && (personalBot ? !activeTeam || teamConnect : teamConnect);
  const options: Runner[] = [];
  if (privateCloud || canShare) options.push("cloud");
  if (personalBot) options.push("local");
  if (canConnect) options.push("grok-bot", "devin");

  // Only remember the runtime, never access, connection fields or credentials.
  const preference = "concors:bot-runner:" + (user ?? "local");
  const [shared, setShared] = useState(!personalBot);
  const [runner, setRunner] = useState<Runner>(() => {
    if (!personalBot) return "cloud";
    const saved = lastRunner(preference, options);
    if (saved && (saved !== "cloud" || privateCloud)) return saved;
    // A connected computer gets first choice. Keep that choice stable while its
    // catalog loads, even if no usable agent is installed.
    return runtime.connected || !privateCloud ? "local" : "cloud";
  });
  const [pending, setPending] = useState<Runner | "share" | null>(null);
  const [appearance, setAppearance] = useState<Record<string, unknown> | null>(null);
  const [people, setPeople] = useState<string[]>([]);
  const [everyone, setEveryone] = useState(false);
  const peers = data.data?.members.filter((m) => m.id !== user) ?? [];
  const external = runner === "devin" || runner === "grok-bot" ? runner : null;
  // Devin and Grok Bot run on their own service, so they are not places a template bot runs:
  // they are picked as the kind of bot, and "Runs on" lists only where a template bot can run.
  const hosts = options.filter((id) => id === "cloud" || id === "local");
  // Going back to a template returns to where it last ran.
  const [host, setHost] = useState<Runner | undefined>(external ? undefined : runner);
  if (!external && host !== runner) setHost(runner);
  const choose = (id: Runner) => {
    setPending(null);
    const connects = (id === "devin" || id === "grok-bot") && teamConnect;
    if (shared && id !== "cloud" && !connects) setPending(id);
    else if (!shared && id === "cloud" && !privateCloud) setPending("share");
    else setRunner(id);
  };
  const canCreate =
    !pending &&
    (shared
      ? external
        ? teamConnect && !!data.data
        : runner === "cloud" && canShare && !!data.data
      : external
        ? canConnect
        : runner === "local"
          ? !!personalBot && runtime.ready
          : privateCloud);
  // Copying a prompt is the default way to connect; pasting a webhook is the backup.
  const selfConnect = !!home.data?.externalSetup;
  const [connectMode, setConnectMode] = useState<ConnectMode>("prompt");
  // What was typed for each provider stays while the dialog is open, so looking at another choice
  // costs nothing, and one provider's key never shows under the other.
  const [drafts, setDrafts] = useState<Record<string, Record<string, string>>>({});
  const [made, setLink] = useState<SetupLink | null>(null);
  // A prompt written for one provider is no use to the other.
  const link = made?.provider === external ? made : null;
  const prompting = !!external && selfConnect && connectMode === "prompt";
  // Pasted connection fields sit below the fold on a phone: the action waits for them, and says so.
  // Read from the fields themselves whenever they change, since choosing another provider or way to
  // connect swaps them for empty ones. Only empty fields hold the action back; a value the browser
  // rejects is explained by it on submit.
  const [settings, setSettings] = useState<HTMLDetailsElement | null>(null);
  const [missing, setMissing] = useState<"webhook" | "session" | "limit" | null>(null);
  const readFields = (el: HTMLElement) => {
    const inputs = [...el.querySelectorAll<HTMLInputElement>("input[required]")];
    const empty = inputs.filter((input) => input.validity.valueMissing);
    // The hint names the form on screen, whichever of its fields is the empty one.
    setMissing(
      !empty.length
        ? null
        : !inputs.some((input) => input.name === "organization")
          ? "webhook"
          : empty.every((input) => input.name === "maxAcu")
            ? "limit"
            : "session",
    );
  };
  // The setup swaps its own fields (Devin's Connection), with no render here to read them after.
  useEffect(() => {
    if (!settings) return;
    const read = () => readFields(settings);
    const swapped = new MutationObserver(read);
    swapped.observe(settings, { childList: true, subtree: true });
    read();
    return () => swapped.disconnect();
  }, [settings]);
  const remember = () => {
    if (!personalBot) return;
    try {
      localStorage.setItem(preference, runner);
    } catch {
      // The bot was created even if storage is unavailable.
    }
  };
  const openChat = async (space: string, inTeam: boolean, botId: string, name: string) => {
    remember();
    const room = await api.teamCommand(space, {
      kind: "room",
      type: "dm",
      name,
      people: [],
      bots: [botId],
      ...(!external ? { introduce: true } : {}),
    });
    if (!room.introduced) rememberGreeting(botId);
    if (inTeam) await data.refresh();
    else if (solo) await soloData.refresh();
    else apiCache().invalidate("personal-space:" + space);
    onClose();
    if (inTeam) go("room", room.id);
    else goSolo("room", room.id);
  };
  // A connected bot's fields are its whole setup, so they start in view. A person's own toggle
  // wins from then on.
  const [toggled, setExpanded] = useState<boolean | null>(null);
  const expanded = toggled ?? (!!external || !personalBot);
  // A connected bot wears its provider's mark; only a new bot has an avatar to choose.
  const look = external ? markAppearance(external) : appearance;
  const { busy, error, onSubmit } = useSubmit(async (form) => {
    if (!appearance || !canCreate) throw new Error("Check the bot settings and try again.");
    const profile = botProfile(form);
    if (runner === "local") {
      const id = await runtime.create({ ...profile, appearance });
      rememberGreeting(id);
      remember();
      onClose();
      if (fleet && runtime.source)
        fleet.visit(runtime.source.host, { kind: "teams", then: () => go("agent-bot", id) });
      else go("agent-bot", id);
      return;
    }
    // Private bots always belong to the owner's store, even inside a workspace.
    const inTeam = shared || (!!external && teamConnect);
    let space = inTeam ? team?.id : solo?.id;
    if (!inTeam && !space) {
      const { id } = await api.ensurePersonalSpace();
      const current = home.resource.getSnapshot().data;
      if (!current) throw new Error("Reconnect your account and try again.");
      home.resource.set({ ...current, personalSpaceId: id });
      space = id;
    }
    if (!space) throw new Error("Reconnect your account and try again.");
    if (prompting && external) {
      const made = await api.createBotSetup(space, {
        provider: external,
        name: profile.name,
        appearance: look,
        ...(shared ? (everyone ? { people: [], everyone: true } : { people }) : {}),
      });
      // The prompt stays on screen to copy by hand if the clipboard is refused.
      const copied = await copyText(made.prompt).then(
        () => true,
        () => false,
      );
      setLink({
        ...made,
        provider: external,
        space,
        inTeam,
        name: profile.name,
        copied,
        state: "waiting",
        detail: null,
      });
      // The prompt and its progress are in Bot settings, so a collapsed one opens.
      setExpanded(true);
      // The choices made so far stay: the bot is still connecting.
      return false;
    }
    if (link) {
      // The link is retired before the webhook connects, so the two cannot both make a bot.
      // If the bot got there first, the retire leaves it and that bot is the one to open.
      await api.cancelBotSetup(link.space, link.id);
      const done = await api.botSetup(link.space, link.id).catch(() => null);
      setLink(null);
      if (done?.state === "connected" && done.botId) {
        await openChat(link.space, link.inTeam, done.botId, link.name);
        return;
      }
    }
    const bot = await api.teamCommand(
      space,
      external
        ? {
            kind: "connect_bot",
            name: profile.name,
            appearance: look,
            connection: externalConfig(external, form),
            ...(shared ? (everyone ? { people: [], everyone: true } : { people }) : {}),
          }
        : {
            kind: "bot",
            ...(!shared && activeTeam ? { workspaceId: activeTeam.id } : {}),
            model: model ?? "",
            ...profile,
            appearance,
            people: shared ? people : [],
          },
    );
    await openChat(space, inTeam, bot.id, profile.name);
  });
  const [linkError, setLinkError] = useState("");
  const finish = useRef(openChat);
  useEffect(() => {
    finish.current = openChat;
  });
  const waiting = link && (link.state === "waiting" || link.state === "joined") ? link : null;
  const waitingId = waiting?.id;
  useEffect(() => {
    if (!waiting) return;
    let stopped = false;
    const check = async () => {
      const next = await api.botSetup(waiting.space, waiting.id).catch(() => null);
      if (stopped || !next) return;
      setLink((current) =>
        current?.id === next.id ? { ...current, state: next.state, detail: next.detail } : current,
      );
      if (next.state === "manual") setConnectMode("paste");
      if (next.state === "connected" && next.botId)
        await finish
          .current(waiting.space, waiting.inTeam, next.botId, waiting.name)
          .catch((error: unknown) =>
            setLinkError(error instanceof Error ? error.message : "Could not open the chat."),
          );
    };
    const timer = setInterval(() => void check(), 2000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
    // Only a new link restarts the poll; its state changes come from the poll itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waitingId]);

  const RunnerIcon = runners[runner].icon;
  const AccessIcon = shared ? Users : Lock;
  const access = !shared
    ? "Only me"
    : external && everyone
      ? "Everyone in the team"
      : people.length
        ? people.length + (people.length === 1 ? " teammate" : " teammates")
        : external
          ? "Only me"
          : "Team channels";
  const taken = [
    ...(soloData.resource.getSnapshot().data?.bots.map((b) => b.name) ?? []),
    ...(data.data?.bots.map((b) => b.name) ?? []),
    ...runtime.bots.map((a) => a.personalBot.name),
  ];
  return (
    <NewBotDialog
      title="New bot"
      description={
        external
          ? "Choose an avatar and connect your bot. You can rename it in chat."
          : "Choose an avatar and a template. You can rename your bot in chat."
      }
      taken={taken}
      external={external ? (external === "devin" ? "devin" : "grok") : undefined}
      action={
        prompting
          ? link
            ? {
                // A live link's prompt can be copied again above; this one starts a new link.
                label: busy
                  ? "Copying…"
                  : link.state === "expired"
                    ? "Copy a new prompt"
                    : "Replace with a new prompt",
                // The notice above already says an expired link expired.
                hint: link.state === "expired" ? "" : "Waiting for @" + link.name + " to connect",
              }
            : { label: busy ? "Copying…" : "Copy prompt", hint: "Copy the prompt into your bot." }
          : external && missing
            ? {
                hint:
                  missing === "session"
                    ? "Enter the organization ID and API key to connect."
                    : missing === "limit"
                      ? "Enter an ACU limit to connect."
                      : external === "grok-bot"
                        ? "Paste the webhook URL and key to connect."
                        : "Paste the automation webhook and key to connect.",
                waiting: true,
              }
            : undefined
      }
      connects={canConnect}
      kind={
        canConnect && (
          <SegmentedControl
            aria-label="Bot type"
            className="mb-ds-4 grid w-full"
            disabled={busy}
            value={external ? "connect" : "create"}
            onValueChange={(value) => {
              // A shared bot can only become a template on Concors Cloud: going there keeps the
              // teammates picked, where the last place it ran would ask to drop them.
              const back = shared && hosts.includes("cloud") ? "cloud" : (host ?? hosts[0]);
              // Pressing the side already chosen keeps the bot picked and what was typed for it.
              if ((value === "connect") === !!external) return;
              choose(value === "create" ? (back ?? "cloud") : "devin");
            }}
            options={[
              {
                value: "create" as const,
                label: "Create a new bot",
                icon: <Plus aria-hidden="true" />,
              },
              {
                value: "connect" as const,
                label: "Connect your bot",
                icon: <Link aria-hidden="true" />,
              },
            ]}
          />
        )
      }
      providers={(["devin", "grok-bot"] as const).map((id) => ({
        value: id,
        label: runners[id].label,
        icon: runners[id].icon,
        summary: runners[id].description,
        selected: external === id,
      }))}
      onProvider={(id) => choose(id as Runner)}
      busy={busy}
      error={error || linkError}
      canCreate={canCreate}
      onAppearance={setAppearance}
      onSubmit={onSubmit}
      onClose={onClose}
      setup={
        <details
          ref={setSettings}
          open={expanded}
          onToggle={(event) => {
            const el = event.currentTarget;
            // Starting open is not the person's doing: the dialog stays at its top.
            if (el.open === expanded) return;
            setExpanded(el.open);
            if (el.open) el.scrollIntoView({ block: "nearest" });
          }}
          onInvalidCapture={() => setExpanded(true)}
          onInput={(event) => readFields(event.currentTarget)}
          className={cn(
            "group/settings",
            // Without the templates above it, the settings start the column.
            !external && "mt-ds-4 border-t border-border-default",
          )}
        >
          <summary
            aria-label="Bot settings"
            className="flex cursor-pointer list-none items-center gap-ds-2 rounded-ds-sm py-ds-3 text-ui text-fg-secondary outline-none hover:text-fg-primary focus-visible:ring-1 focus-visible:ring-focus focus-visible:ring-inset [&::-webkit-details-marker]:hidden"
          >
            <AccessIcon className="size-ds-icon-sm shrink-0" />
            <span className="truncate">{access}</span>
            {external ? (
              // Collapsed, the row still says what is inside: how the bot connects.
              <>
                <Link className="ml-auto size-ds-icon-sm shrink-0" />
                <span className="min-w-0 text-right">
                  Connection
                  {selfConnect && (
                    <small className="block text-xs group-open/settings:hidden">
                      {/* Named as a way, not a command: "Copy prompt" is the button below. */}
                      {connectMode === "prompt" ? "By prompt" : "By webhook"}
                    </small>
                  )}
                </span>
              </>
            ) : (
              <>
                <RunnerIcon className="ml-auto size-ds-icon-sm shrink-0" />
                <span className="min-w-0 text-right">
                  {runners[runner].label}
                  {runner === "local" || runner === "cloud" ? (
                    <small className="block text-xs group-open/settings:hidden">
                      {runner === "cloud"
                        ? "Uses Concors credits"
                        : "Uses your subscription or API key"}
                    </small>
                  ) : null}
                  {runner === "local" && !runtime.ready && !expanded && (
                    <small role="status" className="block text-xs">
                      {runtime.status || "Choose an agent in Bot settings."}
                    </small>
                  )}
                </span>
              </>
            )}
            <ChevronDown className="size-ds-icon-sm shrink-0 group-open/settings:rotate-180" />
          </summary>
          <fieldset disabled={busy} className={cn(fieldStack, "p-px pb-ds-3")}>
            {!external && <BotRuntimeChoice runner={runner} options={hosts} onChange={choose} />}
            {pending && (
              <div role="status" className="grid gap-ds-2 rounded-ds-md bg-fill-control p-ds-3">
                <p className={fieldHelp}>
                  {pending === "share"
                    ? "Sharing requires Concors Cloud. Each teammate uses their own bot credits."
                    : "Only you can use this option. Switching will remove teammate access."}
                </p>
                <div className="flex justify-end gap-ds-2">
                  <Button type="button" variant="ghost" onClick={() => setPending(null)}>
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    onClick={() => {
                      setRunner(pending === "share" ? "cloud" : pending);
                      setShared(pending === "share");
                      setPeople([]);
                      setPending(null);
                    }}
                  >
                    {pending === "share" ? "Use Concors Cloud" : "Switch to private"}
                  </Button>
                </div>
              </div>
            )}
            {external ? (
              <>
                <ExternalSetup
                  key={external}
                  provider={external}
                  replies={!!home.data?.externalReplies}
                  draft={drafts[external]}
                  onDraft={(field, value) =>
                    setDrafts((all) => ({
                      ...all,
                      [external]: { ...all[external], [field]: value },
                    }))
                  }
                  {...(selfConnect
                    ? {
                        connect: { mode: connectMode, onMode: setConnectMode, link },
                      }
                    : {})}
                />
                <p className={fieldHelp}>
                  Your connected provider controls instructions and models.
                </p>
              </>
            ) : runner === "local" ? (
              <MachineScope source={runtime.source}>
                {runtime.machines && (runtime.machines.length > 1 || !runtime.source) && (
                  <Field label="Machine">
                    <Select
                      aria-label="Machine"
                      value={runtime.machine ?? ""}
                      onValueChange={runtime.pick}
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
            ) : model ? (
              <p className={fieldHelp}>
                Runs even when your computer is off. Uses Concors credits.
              </p>
            ) : (
              <EmptyState
                compact
                role="status"
                title="No models available on this server"
                inset="flush"
              />
            )}
            {(canShare || (!!external && teamConnect)) && personalBot && (
              <Field label="Access">
                <Select
                  aria-label="Access"
                  value={shared ? "team" : "private"}
                  onValueChange={(v) => {
                    setPending(null);
                    if (v === "team" && runner !== "cloud" && !(external && teamConnect))
                      setPending("share");
                    else {
                      setShared(v === "team");
                      setPeople([]);
                      if (v === "private" && runner === "cloud" && !privateCloud)
                        setRunner("local");
                    }
                  }}
                >
                  <SelectOption value="private">
                    <span className="flex items-center gap-ds-2">
                      <Lock className="size-ds-icon-sm" />
                      Only me
                    </span>
                  </SelectOption>
                  <SelectOption value="team">
                    <span className="flex items-center gap-ds-2">
                      <Users className="size-ds-icon-sm" />
                      Share with teammates
                    </span>
                  </SelectOption>
                </Select>
              </Field>
            )}
            {shared && team && (
              <div role="group" aria-label="Teammates" className="grid gap-ds-2">
                <p className={fieldHelp}>
                  {external
                    ? "Share with everyone in the team, or pick people. Each person gets a private chat. Their messages use your provider account."
                    : "Anyone in a " +
                      team.name +
                      " channel can mention this bot once added. Choose who can also message it directly. Each person uses their own credits."}
                </p>
                {external && (
                  <label className="flex min-w-0 cursor-pointer items-center gap-ds-2 rounded-ds-md p-ds-2 text-ui hover:bg-fill-hover">
                    <Users className="size-ds-icon-sm" />
                    <span className="truncate">Everyone in {team.name}</span>
                    <Checkbox
                      className="ml-auto"
                      name="everyone"
                      checked={everyone}
                      onChange={(e) => setEveryone(e.target.checked)}
                    />
                  </label>
                )}
                {!(external && everyone) &&
                  peers.map((person) => (
                    <label
                      key={person.id}
                      className="flex min-w-0 cursor-pointer items-center gap-ds-2 rounded-ds-md p-ds-2 text-ui hover:bg-fill-hover"
                    >
                      <PersonAvatar
                        id={person.id}
                        name={person.name}
                        image={person.image}
                        size={20}
                      />
                      <span className="truncate">{person.name}</span>
                      <Checkbox
                        className="ml-auto"
                        name="people"
                        value={person.id}
                        checked={people.includes(person.id)}
                        onChange={(e) =>
                          setPeople(
                            e.target.checked
                              ? [...people, person.id]
                              : people.filter((id) => id !== person.id),
                          )
                        }
                      />
                    </label>
                  ))}
              </div>
            )}
          </fieldset>
        </details>
      }
    />
  );
}
