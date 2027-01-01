import { machineHistory, writingReply } from "./machine-history";
import { MessageAttachments } from "@/agents/attachment-preview";
import { useFollowUpMode } from "@/agents/follow-ups";
import { useMemo, useState, useEffect } from "react";
import { useFleet } from "@/machines/fleet-context";
import { machineAccount, useMachineAccount } from "@/agents/machine-account";
import { signsInThroughConcors, UNNAMED_SUBSCRIPTION } from "@/agents/account-name";
import type { ProviderStatus } from "@concors/protocol";
import type { DaemonConnection } from "@concors/daemon-client";
import { Bot } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { AgentStartedContext } from "@/agents/context";
import { BotSettingsPanel } from "./bot-settings-panel";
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
import { AgentAccountPrompt } from "@/agents/account-prompt";
import { limitContinueNotice } from "@/agents/limit-switch";
import { useElapsed } from "@/agents/use-elapsed";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { storedAs, taskOperation } from "@/personal/task-operation";
import { TeamConversation } from "./conversation";
import { ProviderIcon } from "@/agents/provider-icon";
import { Button } from "@/components/ui/button";
import { Dialog, DialogFooter } from "@/components/ui/dialog";
import type { PersonalWorkspace } from "@/personal/tasks";
import { useAgentBots, type AgentBot } from "./agent-bots";
import { BotProfileFields } from "./forms";
import { botProfile } from "./bot-profile";
import { TeamHeader } from "./parts";
import { useTeam } from "./state";
import { useSubmit } from "./use-submit";

/** A personal bot's settings opened from outside its page: the floating chat's pencil. */
export function PersonalBotSettings({ agent, close }: { agent: AgentBot; close: () => void }) {
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <BotSettingsPanel name={agent.personalBot.name} trigger={false}>
        <BotSettings agent={agent} onClose={close} />
      </BotSettingsPanel>
    </Dialog>
  );
}

function BotAccount({ agent }: { agent: AgentBot }) {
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
  return (
    <div className="space-y-ds-1">
      <div className="flex flex-wrap items-center gap-ds-2 text-fg-primary">
        <ProviderIcon provider={agent.provider} />
        <span>{agent.providerLabel ?? agent.provider}</span>
        {machine && <span className="text-fg-secondary">{machine}</span>}
      </div>
      {identity && <p className="wrap-anywhere">{identity}</p>}
      <p className="text-xs">
        {account?.status === "disconnected" ? "Sign in to the provider on this machine. " : ""}
        Provider charges apply. No Concors credits.
      </p>
    </div>
  );
}

function BotSettings({ agent, onClose }: { agent: AgentBot; onClose: () => void }) {
  const { connection } = useAgentBots();
  const { go } = useTeam();
  const [remove, setRemove] = useState(false);
  const { error, busy, onSubmit } = useSubmit(async (form) => {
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
    onClose();
    if (remove) go("personal");
  });
  return (
    <form
      className="flex min-h-0 flex-1 flex-col gap-ds-group overflow-y-auto px-5 pb-5 text-ui group-data-[mobile-drawer]/settings:px-0"
      onSubmit={onSubmit}
    >
      {remove ? (
        <p className="font-medium">Remove @{agent.personalBot.name} from Bots?</p>
      ) : (
        <div className="flex flex-col items-center gap-ds-2 rounded-ds-lg bg-fill-control p-ds-6 text-center">
          <BotAvatar
            name={agent.personalBot.name}
            appearance={agent.personalBot.appearance}
            size={72}
            animate
            working={agent.status === "working"}
          />
          <h3 className="ds-page-title wrap-anywhere">@{agent.personalBot.name}</h3>
        </div>
      )}
      <div className="text-fg-secondary">
        {remove ? (
          "This bot will disappear from Bots. Its private history stays on this machine."
        ) : (
          <BotAccount agent={agent} />
        )}
      </div>
      {!remove && <BotProfileFields personal bot={agent.personalBot} />}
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
        <EmptyState
          icon={<Bot />}
          title="This bot’s machine isn’t connected"
          description="Connect the machine where you created this bot."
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
  // Ticks while a bot waits, so the notice counts down to when it carries on.
  useElapsed(agent.updatedAt, Boolean(agent.limit?.continuesAt));
  const limitWait = limitContinueNotice(agent);
  // The notice already says why it stopped.
  const problem = error || history.error?.message || (limitWait ? null : agent.error);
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
            {/* Its machine's account for the bot's CLI: connect one, or sign in again once it has
                expired, as a project chat asks (account-prompt.tsx). */}
            {connection && (
              <TerminalConnectionContext value={connection}>
                <div className="pb-ds-2 empty:hidden">
                  <AgentAccountPrompt agent={agent} canEdit={!disabled} />
                </div>
              </TerminalConnectionContext>
            )}
            {limitWait && (
              <section
                aria-label="Usage limit"
                className="mb-ds-2 flex items-center justify-between gap-3 rounded-xl border bg-muted/50 p-3 text-sm"
              >
                <div>
                  <p className="font-medium">{limitWait.headline}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{limitWait.detail}</p>
                </div>
                <Button
                  variant="outline"
                  disabled={disabled || busy}
                  aria-label="Cancel continuing after the limit resets"
                  onClick={() => void control({ kind: "cancel-limit-continue", sessionId })}
                >
                  Cancel
                </Button>
              </section>
            )}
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
                    control({
                      kind: "respond",
                      sessionId,
                      pendingId: pending.id,
                      ...value,
                      surface: "chat",
                    })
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
