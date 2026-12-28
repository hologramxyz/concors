import { awaitKickoff, rememberGreeting } from "./greeting-memory";
import { useState } from "react";
import { ChevronDown, Lock, Users } from "lucide-react";
import { cn } from "cn";
import { api } from "@/auth/api";
import { apiCache } from "@/data/api-resource";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/choice";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, fieldHelp, fieldStack } from "@/components/ui/form-field";
import { Select, SelectOption } from "@/components/ui/select";
import { MachineScope } from "@/machines/fleet";
import { useFleet } from "@/machines/fleet-context";
import { NewBotDialog, PersonAvatar } from "./avatars";
import { botProfile } from "./bot-profile";
import { AgentBotSetup, BotRuntimeChoice } from "./bot-runtime";
import { runners, type Runner } from "./bot-runners";
import { externalConfig } from "./external-provider";
import { ExternalSetup } from "./external-setup";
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
  const remember = () => {
    if (!personalBot) return;
    try {
      localStorage.setItem(preference, runner);
    } catch {
      // The bot was created even if storage is unavailable.
    }
  };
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
    const bot = await api.teamCommand(
      space,
      external
        ? {
            kind: "connect_bot",
            name: profile.name,
            appearance,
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
    remember();
    const room = await api.teamCommand(space, {
      kind: "room",
      type: "dm",
      name: profile.name,
      people: [],
      bots: [bot.id],
      ...(!external ? { introduce: true } : {}),
    });
    if (!room.introduced) rememberGreeting(bot.id);
    // A managed bot then opens the conversation itself, once its DM is on screen.
    if (!external) awaitKickoff(room.id);
    if (inTeam) await data.refresh();
    else if (solo) await soloData.refresh();
    else apiCache().invalidate("personal-space:" + space);
    onClose();
    if (inTeam) go("room", room.id);
    else goSolo("room", room.id);
  });

  const RunnerIcon = runners[runner].icon;
  const AccessIcon = shared ? Users : Lock;
  const [expanded, setExpanded] = useState(!!external || !personalBot);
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
      description="Choose an avatar and a template. You can rename your bot in chat."
      taken={taken}
      external={!!external}
      busy={busy}
      error={error}
      canCreate={canCreate}
      onAppearance={setAppearance}
      onSubmit={onSubmit}
      onClose={onClose}
      setup={
        <details
          open={expanded}
          onToggle={(event) => {
            const el = event.currentTarget;
            setExpanded(el.open);
            if (el.open) el.scrollIntoView({ block: "nearest" });
          }}
          onInvalidCapture={() => setExpanded(true)}
          className="group/settings mt-ds-4 border-t border-border-default"
        >
          <summary
            aria-label="Bot settings"
            className="flex cursor-pointer list-none items-center gap-ds-2 rounded-ds-sm py-ds-3 text-ui text-fg-secondary outline-none hover:text-fg-primary focus-visible:ring-1 focus-visible:ring-focus focus-visible:ring-inset [&::-webkit-details-marker]:hidden"
          >
            <AccessIcon className="size-ds-icon-sm shrink-0" />
            <span className="truncate">{access}</span>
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
            <ChevronDown className="size-ds-icon-sm shrink-0 group-open/settings:rotate-180" />
          </summary>
          <fieldset disabled={busy} className={cn(fieldStack, "p-px pb-ds-3")}>
            <BotRuntimeChoice
              runner={runner}
              options={options}
              onChange={(id) => {
                setPending(null);
                const connects = (id === "devin" || id === "grok-bot") && teamConnect;
                if (shared && id !== "cloud" && !connects) setPending(id);
                else if (!shared && id === "cloud" && !privateCloud) setPending("share");
                else setRunner(id);
              }}
            />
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
                />
                <p className={fieldHelp}>
                  The template sets the starting name. Your connected provider controls instructions
                  and models.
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
