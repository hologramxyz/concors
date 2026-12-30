import { machineHistory, writingReply } from "./machine-history";
import { MessageAttachments } from "@/agents/attachment-preview";
import { useFollowUpMode } from "@/agents/follow-ups";
import { useContext, useMemo, useRef, useState, useEffect, type ReactNode } from "react";
import { useFleet } from "@/machines/fleet-context";
import { machineAccount, useMachineAccount } from "@/agents/machine-account";
import { signsInThroughConcors, UNNAMED_SUBSCRIPTION } from "@/agents/account-name";
import type { ProviderStatus } from "@concors/protocol";
import type { DaemonConnection } from "@concors/daemon-client";
import { cn } from "cn";
import { Bot } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { AgentStartedContext } from "@/agents/context";
import { BotSettingsInPane } from "./bot-settings-pane";
import { BotSettingsFade, BotSettingsPanel } from "./bot-settings-panel";
import { BotHeader } from "./bot-header";
import { BotInformation } from "./bot-information";
import { EditBotButton } from "./rename-bot";
import { BotAvatar } from "./avatars";
import type { AgentOperation, WorkspaceSnapshot } from "@concors/protocol";
import type { TeamView } from "@concors/api-client";
import { useConversation } from "@/agents/conversation";
import { THINKING_ALOUD, workingFace } from "./working-face";
import { useViewedAgent } from "@/notifications/context";
import { PendingInput } from "@/agents/pending-input";
import { RevealList } from "@/components/ui/reveal";
import { approvalItemId } from "@/agents/approval-details";
import { AgentModelPicker } from "@/agents/model-picker";
import { storedAs, taskOperation } from "@/personal/task-operation";
import { TeamConversation } from "./conversation";
import { ProviderIcon } from "@/agents/provider-icon";
import { Button } from "@/components/ui/button";
import { Dialog, DialogFooter } from "@/components/ui/dialog";
import type { PersonalWorkspace } from "@/personal/tasks";
import { useAgentBots, type AgentBot } from "./agent-bots";
import { BotNameField, BotRoleDetails, EditBotView } from "./forms";
import { settingsInset } from "@/views/settings-classes";
import { SettingsCard } from "@/views/settings-primitives";
import { botProfile } from "./bot-profile";
import { TeamHeader } from "./parts";
import { useTeam } from "./state";
import { useSubmit } from "./use-submit";

/** A personal bot's settings opened from outside its page: the floating chat's pencil. */
export function PersonalBotSettings({ agent, close }: { agent: AgentBot; close: () => void }) {
  if (useContext(BotSettingsInPane)) return <PersonalBotPane agent={agent} onClose={close} />;
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <BotSettingsPanel name={agent.personalBot.name} trigger={false}>
        <BotSettings agent={agent} onClose={close} />
      </BotSettingsPanel>
    </Dialog>
  );
}

/** What a bot's settings say while its machine is away or cannot be changed from here. */
export function PersonalBotAway({ bot }: { bot: AgentBot["personalBot"] }) {
  return (
    <BotSettingsPanel name={bot.name} trigger={false} header={<BotHeader bot={bot} />}>
      <MachineAway />
    </BotSettingsPanel>
  );
}

function MachineAway({ action }: { action?: ReactNode }) {
  return (
    <EmptyState
      icon={<Bot />}
      title="This bot’s machine isn’t connected"
      description="Connect the machine where you created this bot."
      action={action}
    />
  );
}

/** Where a personal bot runs and as whom: its provider, its machine and the account it uses there. */
function useBotAccount(agent: AgentBot) {
  const { connection } = useAgentBots();
  const fleet = useFleet();
  const host = fleet?.sources.find((source) => source.connection.transport === connection)?.host;
  const [catalog, setCatalog] = useState<{
    connection: DaemonConnection;
    providers: ProviderStatus[];
  }>();
  const ready = connection?.state.status === "ready" && !!connection.workspace;
  useEffect(() => {
    if (!ready || !connection) return;
    let current = true;
    void connection.requestProvider({ kind: "list" }, crypto.randomUUID()).then(
      ({ outcome }) => {
        if (current && outcome.status === "ok")
          setCatalog({ connection, providers: outcome.providers });
      },
      () => {
        /* A disconnected machine can still show the bot's provider. */
      },
    );
    return () => {
      current = false;
    };
  }, [ready, connection]);
  const target =
    ready && catalog?.connection === connection
      ? machineAccount(catalog.providers, agent.provider)
      : undefined;
  const account = useMachineAccount(
    connection,
    target && signsInThroughConcors(target.engine, target.id) ? target.id : undefined,
  );
  const nickname = target?.subscription?.nickname;
  const identity =
    (account?.status === "connected" && account.label) ||
    (nickname && nickname !== UNNAMED_SUBSCRIPTION ? nickname : undefined);
  const machine =
    host?.label ??
    (connection?.endpoint.kind === "local" ? "This computer" : connection?.endpoint.label);
  return {
    provider: agent.providerLabel ?? agent.provider,
    machine,
    identity,
    note:
      (account?.status === "disconnected" ? "Sign in to the provider on this machine. " : "") +
      "Provider charges apply. No Concors credits.",
  };
}

function BotAccount({ agent }: { agent: AgentBot }) {
  const { provider, machine, identity, note } = useBotAccount(agent);
  return (
    <div className="space-y-ds-1">
      <div className="flex flex-wrap items-center gap-ds-2 text-fg-primary">
        <ProviderIcon provider={agent.provider} />
        <span>{provider}</span>
        {machine && <span className="text-fg-secondary">{machine}</span>}
      </div>
      {identity && <p className="wrap-anywhere">{identity}</p>}
      <p className="text-xs">{note}</p>
    </div>
  );
}

/** Saves a personal bot's profile from its form, or removes it from Bots. */
function useEditPersonalBot(agent: AgentBot, remove: boolean, onDone: () => void) {
  const { connection } = useAgentBots();
  return useSubmit(async (form) => {
    if (!connection) throw new Error("Reconnect this machine to edit this bot.");
    const { outcome } = await connection.requestAgent(
      {
        kind: "edit-personal-bot",
        sessionId: agent.id,
        expectedRevision: agent.revision,
        profile: remove ? null : botProfile(form),
      },
      crypto.randomUUID(),
    );
    if (outcome.status === "error") throw new Error(outcome.message);
    onDone();
  });
}

function RemovalWarning({ name }: { name: string }) {
  return (
    <>
      <p className="font-medium">Remove @{name} from Bots?</p>
      <p className="text-fg-secondary">
        This bot will disappear from Bots. Its private history stays on this machine.
      </p>
    </>
  );
}

/** A personal bot's settings in Manage bots. */
function PersonalBotPane({ agent, onClose }: { agent: AgentBot; onClose: () => void }) {
  const bot = agent.personalBot;
  const { provider, machine, identity, note } = useBotAccount(agent);
  const scroller = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState(false);
  return (
    <BotSettingsPanel
      name={bot.name}
      header={
        <BotHeader bot={bot} working={agent.status === "working"} onEdit={() => setEditing(true)} />
      }
    >
      <BotSettingsFade scroller={scroller}>
        <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto p-ds-5 text-ui">
          <BotInformation
            instructions={bot.instructions}
            facts={[
              {
                label: "Provider",
                value: (
                  <>
                    <ProviderIcon provider={agent.provider} />
                    {provider}
                  </>
                ),
              },
              { label: "Machine", value: machine },
              { label: "Account", value: identity },
            ]}
            note={note}
          />
        </div>
      </BotSettingsFade>
      {editing && (
        <EditPersonalBot agent={agent} onBack={() => setEditing(false)} onClose={onClose} />
      )}
    </BotSettingsPanel>
  );
}

function EditPersonalBot({
  agent,
  onBack,
  onClose,
}: {
  agent: AgentBot;
  onBack: () => void;
  /** Closes Manage bots: a removed bot has no settings to go back to. */
  onClose: () => void;
}) {
  const { go } = useTeam();
  const bot = agent.personalBot;
  const [confirm, setConfirm] = useState(false);
  const save = useEditPersonalBot(agent, false, onBack);
  const removal = useEditPersonalBot(agent, true, () => {
    onClose();
    go("personal");
  });
  const busy = save.busy || removal.busy;
  return (
    <EditBotView
      personal
      bot={bot}
      avatar={
        <BotAvatar
          name={bot.name}
          appearance={bot.appearance}
          size={72}
          animate
          working={agent.status === "working"}
        />
      }
      busy={busy}
      error={save.error}
      onSubmit={save.onSubmit}
      onBack={onBack}
    >
      <SettingsCard className="mt-ds-section">
        <form
          className={cn("grid justify-items-start gap-ds-3", settingsInset)}
          onSubmit={removal.onSubmit}
        >
          {confirm ? (
            <>
              <RemovalWarning name={bot.name} />
              {removal.error && (
                <p role="alert" className="text-status-danger">
                  {removal.error}
                </p>
              )}
              <div className="flex gap-ds-2">
                <Button type="submit" variant="destructive" disabled={busy}>
                  Remove bot
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => setConfirm(false)}
                >
                  Cancel
                </Button>
              </div>
            </>
          ) : (
            <Button
              type="button"
              variant="outline"
              className="text-status-danger"
              disabled={busy}
              onClick={() => setConfirm(true)}
            >
              Remove bot
            </Button>
          )}
        </form>
      </SettingsCard>
    </EditBotView>
  );
}

function BotSettings({ agent, onClose }: { agent: AgentBot; onClose: () => void }) {
  const { go } = useTeam();
  const [remove, setRemove] = useState(false);
  const scroller = useRef<HTMLFormElement>(null);
  const { error, busy, onSubmit } = useEditPersonalBot(agent, remove, () => {
    onClose();
    if (remove) go("personal");
  });
  return (
    <BotSettingsFade scroller={scroller}>
      <form
        ref={scroller}
        className="flex min-h-0 flex-1 flex-col gap-ds-group overflow-y-auto px-5 pb-5 text-ui group-data-[mobile-drawer]/settings:px-0"
        onSubmit={onSubmit}
      >
        {remove ? (
          <RemovalWarning name={agent.personalBot.name} />
        ) : (
          <>
            <div className="flex flex-col items-center gap-ds-2 text-center">
              <BotAvatar
                name={agent.personalBot.name}
                appearance={agent.personalBot.appearance}
                size={72}
                animate
                working={agent.status === "working"}
              />
              <h3 className="max-w-full truncate text-lg font-medium">{agent.personalBot.name}</h3>
            </div>
            <SettingsCard className="shrink-0">
              <div className={cn("text-fg-secondary", settingsInset)}>
                <BotAccount agent={agent} />
              </div>
              <div className={settingsInset}>
                <BotNameField bot={agent.personalBot} />
              </div>
              <div className={settingsInset}>
                <BotRoleDetails personal bot={agent.personalBot} />
              </div>
            </SettingsCard>
          </>
        )}
        {error && (
          <p role="alert" className="text-ui text-status-danger">
            {error}
          </p>
        )}
        <DialogFooter>
          {!remove && (
            <Button
              type="button"
              variant="ghost"
              className="mr-auto text-status-danger"
              onClick={() => setRemove(true)}
            >
              Remove bot
            </Button>
          )}
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy} variant={remove ? "destructive" : "default"}>
            {remove ? "Remove bot" : "Save changes"}
          </Button>
        </DialogFooter>
      </form>
    </BotSettingsFade>
  );
}

/** A provider switch rebinds this bot in place. Never open a workspace tab for it. */
export function AgentBotPage({
  workspace,
  canEdit,
  botId,
  docked = false,
}: PersonalWorkspace & { botId?: string; docked?: boolean }) {
  const { place, go } = useTeam();
  const { bots, available } = useAgentBots();
  const agent = bots.find((a) => a.personalBot.id === (botId ?? place.room));
  if (!agent || !workspace || !available)
    return (
      <div className="flex h-full flex-col">
        {!docked && <TeamHeader title="Personal bot" />}
        <MachineAway
          action={
            <Button size="xl" onClick={() => go("personal")}>
              Back to Tasks
            </Button>
          }
        />
      </div>
    );
  return (
    <MachineConversation
      key={agent.id}
      agent={agent}
      canEdit={canEdit}
      workspace={workspace}
      docked={docked}
    />
  );
}

function MachineConversation({
  agent,
  canEdit,
  workspace,
  docked,
}: {
  agent: AgentBot;
  canEdit: boolean;
  workspace: WorkspaceSnapshot;
  docked: boolean;
}) {
  const { connection } = useAgentBots();
  const { user } = useTeam();
  const followUps = useFollowUpMode();
  const owner = user ?? "local";
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const { personalBot: bot, id: sessionId } = agent;
  const working = agent.status === "working" || agent.status === "starting";
  // What it waits for, when it waits for you: its working row holds still and says so.
  const waiting =
    agent.status !== "needs_input"
      ? undefined
      : agent.pending.some((pending) => pending.kind === "approval")
        ? ("approval" as const)
        : ("input" as const);
  const disabled = !canEdit || !connection;
  useViewedAgent(sessionId);
  const history = useConversation(sessionId);
  // Adapt the ordered daemon window in memory only. Neither the transcript nor the
  // provider account belongs in an organization room.
  const view: TeamView = {
    rooms: [
      {
        id: bot.id,
        name: bot.name,
        kind: "dm",
        visibility: "private",
        people: [owner],
        bots: [bot.id],
        description: "",
        topic: "",
        lastAt: null,
      },
    ],
    bots: [
      {
        ...bot,
        owner,
        model: agent.settings?.model ?? "",
        appearance: bot.appearance ?? null,
        sharedWith: [],
        canDm: true,
      },
    ],
    members: [{ id: owner, name: "You" }],
    tasks: [],
    artifacts: [],
    pulls: [],
    invites: [],
    actions: [],
  };
  const { data, attachments } = useMemo(
    () => machineHistory(history.items, owner, bot.id),
    [history.items, owner, bot.id],
  );
  async function perform(op: AgentOperation, id: string) {
    if (!connection || !canEdit) throw new Error("Reconnect this machine to message this bot.");
    const { outcome } = await connection.requestAgent(op, id);
    if (outcome.status === "error") throw new Error(outcome.message);
  }
  async function control(op: AgentOperation) {
    setError("");
    setBusy(true);
    try {
      await perform(op, crypto.randomUUID());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update the agent.");
    } finally {
      setBusy(false);
    }
  }
  const problem = error || history.error?.message || agent.error;
  return (
    <TeamConversation
      id={bot.id}
      teamId={"machine:" + sessionId}
      view={view}
      machine={workspace.machineId}
      workspace={workspace}
      docked={docked}
      local={{
        data: history.ready || history.error ? data : null,
        attachments: (id) => {
          const item = attachments.get(id);
          return item ? <MessageAttachments item={item} className="mt-1" /> : null;
        },
        working,
        face: waiting
          ? workingFace(history.turnStatus, agent.turnId, waiting)
          : working
            ? workingFace(history.turnStatus, agent.turnId)
            : // Shown only between your send and the turn starting: thinking, in words.
              THINKING_ALOUD,
        writing: working
          ? writingReply(history.items, history.turnStatus, agent.turnId)
          : undefined,
        disabled,
        revision: history.items.at(-1)?.revision ?? 0,
        history,
        prepare: (text, alternate) => {
          const operation = taskOperation(agent, text, followUps, alternate);
          return {
            key: JSON.stringify(operation),
            send: (id) => perform(operation, id),
            stored: (id) => storedAs(operation, id),
          };
        },
        stop:
          (working || agent.status === "needs_input") &&
          agent.turnId &&
          !agent.turnId.startsWith("pending:") &&
          !disabled &&
          !busy
            ? () => void control({ kind: "interrupt", sessionId, turnId: agent.turnId ?? "" })
            : undefined,
        model: (
          <AgentStartedContext value={undefined}>
            <AgentModelPicker
              bot
              agent={agent}
              disabled={disabled || busy || working}
              onSelect={(model) =>
                void control({
                  kind: "configure",
                  sessionId,
                  expectedRevision: agent.revision,
                  settings: {
                    mode: "default",
                    ...agent.settings,
                    model,
                    effort: null,
                    serviceTier: null,
                    features: {},
                  },
                })
              }
            />
          </AgentStartedContext>
        ),
        rename: !disabled && <EditBotButton onClick={() => setEditing(true)} />,
        edit: disabled ? undefined : () => setEditing(true),
        settings: (
          <Dialog open={editing} onOpenChange={setEditing}>
            <BotSettingsPanel name={bot.name} disabled={disabled}>
              {editing && <BotSettings agent={agent} onClose={() => setEditing(false)} />}
            </BotSettingsPanel>
          </Dialog>
        ),
        feedback: (
          <>
            {!!agent.queue?.length && (
              <div className="mb-ds-2 max-h-32 overflow-y-auto px-ds-2 text-xs text-fg-secondary">
                <div className="flex items-center justify-between gap-ds-2">
                  <span>{agent.queuePaused ? "Queue paused" : "Queued follow-ups"}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={disabled || busy}
                    onClick={() =>
                      void control({ kind: "queue-pause", sessionId, paused: !agent.queuePaused })
                    }
                  >
                    {agent.queuePaused ? "Resume queue" : "Pause queue"}
                  </Button>
                </div>
                {agent.queue.map((item) => (
                  <div key={item.id} className="flex items-center justify-between gap-ds-2">
                    <span className="truncate">{item.text || item.attachments?.[0]?.name}</span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={disabled || busy}
                      aria-label={`Remove queued message: ${item.text || item.attachments?.[0]?.name}`}
                      onClick={() => void control({ kind: "queue-remove", sessionId, id: item.id })}
                    >
                      Remove
                    </Button>
                  </div>
                ))}
              </div>
            )}
            {/* An approval or question opens its room above the composer as it arrives and closes
                it as it goes, and the thread above keeps its last line in view on every frame of
                both (glide-end.ts), rather than all moving in one. */}
            <RevealList>
              {agent.pending.map((pending) => (
                <PendingInput
                  key={pending.id}
                  pending={pending}
                  item={history.items.find((item) => item.id === approvalItemId(pending))}
                  disabled={disabled || busy}
                  reveal
                  onRespond={(value) =>
                    control({ kind: "respond", sessionId, pendingId: pending.id, ...value })
                  }
                />
              ))}
            </RevealList>
            {problem && (
              <p role="alert" className="mb-ds-2 text-xs text-status-danger">
                {problem}
              </p>
            )}
          </>
        ),
      }}
    />
  );
}
