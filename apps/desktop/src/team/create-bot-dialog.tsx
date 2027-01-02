import { canConnectBot } from "./bot-connect";
import { awaitKickoff, rememberGreeting } from "./greeting-memory";
import { useEffect, useRef, useState } from "react";
import { Lock, Users } from "lucide-react";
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
import { LOCAL_HOST } from "@/workspace/machines";
import { useFleet } from "@/machines/fleet-context";
import { NewBotDialog, PersonAvatar } from "./avatars";
import { botProfile } from "./bot-profile";
import { AgentBotSetup, BotRuntimeChoice } from "./bot-runtime";
import { runners, type Runner } from "./bot-runners";
import {
  connectionMode,
  externalConfig,
  keepSetupLink,
  keptSetupLinks,
  markAppearance,
  type ConnectMode,
  type ExternalProvider,
  type SetupLink,
} from "./external-provider";
import { ExternalSetup } from "./external-setup";
import { writeClipboardText } from "@/tauri";
import { useTeam } from "./state";
import { useBotRuntime, type BotMachine } from "./use-bot-runtime";
import { workspaceBots } from "./agent-bots";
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
  const canConnect = canConnectBot(home.data, {
    personal: !!personalBot,
    activeTeam: !!activeTeam,
    team: !!team,
  });
  const options: Runner[] = [];
  if (privateCloud || canShare) options.push("cloud");
  if (personalBot) options.push("local");
  if (canConnect) options.push("grok-bot", "devin");
  const runtime = useBotRuntime(personalBot, options.includes("cloud"));
  // Inside a sentence: "Runs even when this computer is off".
  const machine = runtime.name === LOCAL_HOST.label ? "this computer" : runtime.name;

  // Only remember the runtime, never access, connection fields or credentials.
  const preference = "concors:bot-runner:" + (user ?? "local");
  // A link made before the dialog was closed is still the one the bot has: show it again, as the
  // bot it was made for and with the access it was made with, since that is what the bot gets
  // however the form reads. Devin and Grok Bot each have their own, so one can be set up beside
  // the other.
  const linkScope = (user ?? "local") + ":" + (activeTeam?.id ?? "personal");
  // Only where that bot can still be connected, and where the form can show its access: Team
  // Settings has no "Only me". Anywhere else it is left where it was made, out of this form.
  const [links, setLinks] = useState<SetupLink[]>(() =>
    keptSetupLinks(linkScope).filter(
      (before) =>
        options.includes(before.provider) && (!!personalBot || before.access?.shared !== false),
    ),
  );
  const [opened] = useState(links);
  // The dialog opens on the one made latest.
  const again = opened.at(-1) ?? null;
  const [shared, setShared] = useState(again?.access?.shared ?? !personalBot);
  const [runner, setRunner] = useState<Runner>(() => {
    if (again) return again.provider;
    if (!personalBot) return "cloud";
    const saved = lastRunner(preference, options);
    if (saved && (saved !== "cloud" || privateCloud)) return saved;
    // A connected computer gets first choice. Keep that choice stable while its
    // catalog loads, even if no usable agent is installed.
    return runtime.connected || !privateCloud ? "local" : "cloud";
  });
  const [pending, setPending] = useState<Runner | "share" | null>(null);
  const [beforeTeam, setBeforeTeam] = useState<Runner>();
  const [appearance, setAppearance] = useState<Record<string, unknown> | null>(null);
  const [people, setPeople] = useState<string[]>(again?.access?.people ?? []);
  const [everyone, setEveryone] = useState(again?.access?.everyone ?? false);
  const peers = data.data?.members.filter((m) => m.id !== user) ?? [];
  const external = runner === "devin" || runner === "grok-bot" ? runner : null;
  const [lastProvider, setLastProvider] = useState<Runner>(external ?? "devin");
  // Devin and Grok Bot run on their own service, so they are not places a template bot runs:
  // they are picked as the kind of bot, and "Runs on" lists only where a template bot can run.
  const hosts = options.filter((id) => id === "cloud" || id === "local");
  // Going back to a template returns to where it last ran.
  const [host, setHost] = useState<Runner | undefined>(external ? undefined : runner);
  if (!external && host !== runner) setHost(runner);
  const choose = (id: Runner) => {
    setPending(null);
    if (id === "devin" || id === "grok-bot") setLastProvider(id);
    // A bot whose link is still out is shown with the access that link was made with.
    const out = links.find((one) => one.provider === id);
    // Its prompt is shown too, even when the other bot was switched to a pasted webhook.
    if (out) setConnectMode("prompt");
    const access = out?.access;
    if (access) {
      setShared(access.shared);
      setPeople(access.people);
      setEveryone(access.everyone);
      setRunner(id);
      return;
    }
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
  // Only what this dialog changes is written back: opening it must not drop a link it left out.
  const changed = useRef(new Set<ExternalProvider>());
  useEffect(() => {
    for (const provider of ["devin", "grok-bot"] as const) {
      const now = links.find((one) => one.provider === provider) ?? null;
      const before = opened.find((one) => one.provider === provider) ?? null;
      if (now !== before) changed.current.add(provider);
      if (changed.current.has(provider)) keepSetupLink(linkScope, provider, now);
    }
  }, [linkScope, links, opened]);
  // A prompt written for one provider is no use to the other.
  const link = links.find((one) => one.provider === external) ?? null;
  const setLink = (
    provider: ExternalProvider,
    next: (current: SetupLink | null) => SetupLink | null,
  ) =>
    setLinks((all) => {
      const current = all.find((one) => one.provider === provider) ?? null;
      const made = next(current);
      if (made === current) return all;
      return [...all.filter((one) => one !== current), ...(made ? [made] : [])];
    });
  const prompting = !!external && selfConnect && connectMode === "prompt";
  // Pasted connection fields sit below the fold on a phone: the action waits for them, and says so.
  // Read from the fields themselves whenever they change, since choosing another provider or way to
  // connect swaps them for empty ones. Only empty fields hold the action back; a value the browser
  // rejects is explained by it on submit.
  const [settings, setSettings] = useState<HTMLElement | null>(null);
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
    if (!external) awaitKickoff(room.id);
    if (inTeam) await data.refresh();
    else if (solo) await soloData.refresh();
    else apiCache().invalidate("personal-space:" + space);
    onClose();
    if (inTeam) go("room", room.id);
    else goSolo("room", room.id);
  };
  // The directory combines bots from every connected computer in this workspace.
  // Changing the machine that will run this bot must not free up an existing handle.
  const localBots = fleet
    ? fleet.sources.flatMap((source) => workspaceBots(source.agents, activeTeam?.id))
    : runtime.bots;
  const taken = [
    ...(soloData.resource.getSnapshot().data?.bots.map((b) => b.name) ?? []),
    ...(data.data?.bots.map((b) => b.name) ?? []),
    ...localBots.map((a) => a.personalBot.name),
  ];
  // A connected bot wears its provider's mark; only a new bot has an avatar to choose.
  const look = external ? markAppearance(external) : appearance;
  const { busy, error, onSubmit } = useSubmit(async (form) => {
    if (!appearance || !canCreate) throw new Error("Check the bot settings and try again.");
    const profile = botProfile(form);
    if (taken.some((name) => name.trim().toLowerCase() === profile.name))
      throw new Error("A bot already has this name.");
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
      // The desktop's own clipboard, not the page's: the web view refuses a copy that comes after
      // the request for the link, once the click is no longer what asked for it.
      // The prompt stays on screen to copy by hand if the clipboard is refused.
      const copied = await writeClipboardText(made.prompt).then(
        () => true,
        () => false,
      );
      setLink(external, () => ({
        ...made,
        provider: external,
        space,
        inTeam,
        name: profile.name,
        copied,
        state: "waiting",
        detail: null,
        access: { shared, people, everyone },
      }));
      // The choices made so far stay: the bot is still connecting.
      return false;
    }
    if (link) {
      // The link is retired before the webhook connects, so the two cannot both make a bot.
      // If the bot got there first, the retire leaves it and that bot is the one to open.
      await api.cancelBotSetup(link.space, link.id);
      const done = await api.botSetup(link.space, link.id).catch(() => null);
      setLink(link.provider, () => null);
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
      setLink(waiting.provider, (current) =>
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
  // "Who is it for" is asked where there is a team to share with and a computer to keep it on.
  const audience = canShare && !!personalBot && hosts.includes("cloud");
  // A team bot runs on Concors Cloud, so picking the team moves it there, and picking "Only me"
  // puts it back where it ran.
  const forTeam = (team: boolean) => {
    // Pressing the choice already made keeps the teammates picked for it.
    if (team === shared) return;
    setPending(null);
    setPeople([]);
    setShared(team);
    if (team) {
      if (runner !== "cloud") setBeforeTeam(runner);
      setRunner("cloud");
    } else if (beforeTeam || !privateCloud) setRunner(beforeTeam ?? "local");
    if (!team) setBeforeTeam(undefined);
  };
  const noAgent = runner === "local" && !!runtime.catalog && !runtime.installed.length;
  const lowerMachine = machine === "this computer" ? machine : runtime.name;
  const devinSession =
    external === "devin" &&
    !prompting &&
    (!home.data?.externalReplies || connectionMode(drafts["devin"], selfConnect) === "session");

  // For a connected bot Access goes above the prompt or the webhook fields, not under them: the
  // fields fill the form, and a person in a team should see it without scrolling, in one place.
  const accessFields = (
    <>
      {!!external && teamConnect && personalBot && (
        <Field label="Access">
          <Select
            aria-label="Access"
            value={shared ? "team" : "private"}
            onValueChange={(v) => {
              setPending(null);
              setShared(v === "team");
              setPeople([]);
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
                <PersonAvatar id={person.id} name={person.name} image={person.image} size={20} />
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
    </>
  );
  const fields = (
    <fieldset disabled={busy} className={cn(fieldStack, "p-px pb-ds-3")}>
      {!external && (
        <BotRuntimeChoice
          runner={runner}
          machine={runtime.name}
          options={hosts}
          onChange={choose}
        />
      )}
      {external ? (
        <>
          {accessFields}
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
                  connect: {
                    mode: connectMode,
                    onMode: setConnectMode,
                    link,
                    copy: { busy, ready: canCreate && !busy },
                  },
                }
              : {})}
          />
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
        <p className={fieldHelp}>Runs even when {machine} is off. Uses Concors credits.</p>
      ) : (
        <EmptyState
          compact
          role="status"
          title="No models available on this server"
          inset="flush"
        />
      )}
      {!external && accessFields}
    </fieldset>
  );
  return (
    <NewBotDialog
      title="Add a bot"
      description={
        external
          ? "Copy one prompt into your bot. You can rename it in chat."
          : "Choose a template and customize your avatar. You can rename your bot in chat."
      }
      taken={taken}
      external={external ? (external === "devin" ? "devin" : "grok") : undefined}
      resume={!!again}
      action={
        prompting
          ? // The prompt's own button, under the prompt, is the action: the footer has nothing to add.
            { inline: true, hint: "" }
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
      confirmation={
        pending && (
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
        )
      }
      kind={
        canConnect && (
          <SegmentedControl
            aria-label="Bot type"
            className="mb-ds-5 grid min-h-(--ds-size-control-lg) w-full [&_button]:px-ds-1"
            disabled={busy}
            value={external ? "connect" : "create"}
            onValueChange={(value) => {
              // A shared bot can only become a template on Concors Cloud: going there keeps the
              // teammates picked, where the last place it ran would ask to drop them.
              const back = shared && hosts.includes("cloud") ? "cloud" : (host ?? hosts[0]);
              // Pressing the side already chosen keeps the bot picked and what was typed for it.
              if ((value === "connect") === !!external) return;
              choose(value === "create" ? (back ?? "cloud") : lastProvider);
            }}
            options={[
              {
                value: "create" as const,
                label: "Create on Concors",
              },
              {
                value: "connect" as const,
                label: "Connect your bots",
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
      servicePreview={
        external
          ? {
              description: devinSession
                ? "Start a Devin session from this chat."
                : external === "devin"
                  ? "Each message starts a Devin automation."
                  : "Each message runs your Grok Bot routine.",
              hint: devinSession
                ? "Devin bills your organization for the session."
                : home.data?.externalReplies
                  ? "To see answers in Concors, set up replies after connecting."
                  : "Check Grok Bot for results and approvals.",
            }
          : undefined
      }
      onProvider={(id) => choose(id as Runner)}
      busy={busy}
      error={error || linkError}
      canCreate={canCreate}
      onAppearance={setAppearance}
      onSubmit={onSubmit}
      onClose={onClose}
      audience={
        audience && (
          <SegmentedControl
            aria-label="Who is it for"
            className="grid min-h-(--ds-size-control-lg) w-full"
            disabled={busy || !!pending}
            value={shared ? "team" : "me"}
            onValueChange={(value) => forTeam(value === "team")}
            options={[
              { value: "me" as const, label: "Only me" },
              { value: "team" as const, label: "My team" },
            ]}
          />
        )
      }
      runtimeAction={noAgent ? "Fix" : "Change"}
      runtimeNote={
        audience && shared && runner === "cloud"
          ? "A team bot runs on Concors Cloud so it works when your computer is off."
          : undefined
      }
      runtimeSummary={
        <>
          <RunnerIcon aria-hidden className="mt-0.5 size-ds-icon-md shrink-0" />
          <span
            className={cn(
              "min-w-0 wrap-anywhere",
              noAgent ? "text-status-danger" : "text-fg-primary",
            )}
          >
            {runner === "cloud"
              ? "Runs on Concors Cloud"
              : noAgent
                ? "No agent installed on " + lowerMachine
                : "Runs on " +
                  lowerMachine +
                  (runtime.selected ? " with " + runtime.selected.label : "")}
            <small className="block text-xs text-fg-secondary">
              {runner === "cloud"
                ? !model
                  ? "Cloud models unavailable"
                  : shared
                    ? "Each teammate uses their own bot credits"
                    : "Uses Concors credits"
                : noAgent
                  ? hosts.includes("cloud")
                    ? "Install Claude Code, Codex or OpenCode, or run on Concors Cloud"
                    : "Install Claude Code, Codex or OpenCode"
                  : runtime.ready
                    ? "Uses your subscription or API key. No Concors credits"
                    : runtime.status || "Choose an agent"}
            </small>
          </span>
        </>
      }
      setup={
        external ? (
          <div ref={setSettings} onInput={(event) => readFields(event.currentTarget)}>
            {fields}
          </div>
        ) : (
          <>
            {fields}
            <p className={fieldHelp}>
              Switching between {machine} and Concors Cloud later requires a new bot.
            </p>
          </>
        )
      }
    />
  );
}
