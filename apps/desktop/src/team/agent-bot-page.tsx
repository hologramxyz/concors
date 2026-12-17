import { useFollowUpMode } from "@/agents/follow-ups";
import { useMemo, useState } from "react";
import { AgentStartedContext } from "@/agents/context";
import { BotSettingsPanel } from "./bot-settings-panel";
import { BotAvatar } from "./avatars";
import type { AgentOperation, WorkspaceSnapshot } from "@concors/protocol";
import type { TeamRoomView, TeamView } from "@concors/api-client";
import { useConversation } from "@/agents/conversation";
import { useViewedAgent } from "@/notifications/context";
import { PendingInput } from "@/agents/pending-input";
import { approvalItemId } from "@/agents/approval-details";
import { AgentModelPicker } from "@/agents/model-picker";
import { taskOperation } from "@/personal/task-operation";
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
      className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto border-t p-5 text-ui"
      onSubmit={onSubmit}
    >
      {remove ? (
        <p className="font-semibold">Remove @{agent.personalBot.name} from Bots?</p>
      ) : (
        <div className="flex flex-col items-center gap-2 rounded-xl border bg-muted/30 p-5 text-center">
          <BotAvatar
            name={agent.personalBot.name}
            size={72}
            animate
            working={agent.status === "working"}
          />
          <h3 className="text-base font-semibold wrap-anywhere">@{agent.personalBot.name}</h3>
        </div>
      )}
      <div className="text-muted-foreground">
        {remove ? (
          "This bot will disappear from Bots. Its private history stays on this machine."
        ) : (
          <span className="inline-flex items-center gap-2">
            <ProviderIcon provider={agent.provider} size={14} />
            Your agent · {agent.providerLabel ?? agent.provider} · No Concors credits
          </span>
        )}
      </div>
      {!remove && <BotProfileFields personal fixedName bot={agent.personalBot} />}
      {error && (
        <p role="alert" className="text-ui text-destructive">
          {error}
        </p>
      )}
      <DialogFooter>
        {!remove && (
          <Button
            type="button"
            variant="ghost"
            className="mr-auto text-destructive"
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
        <TeamHeader title="Personal bot" />
        <div className="m-auto space-y-3 p-6 text-center">
          <p>Connect the machine where you created this bot.</p>
          <Button variant="outline" onClick={() => go("personal")}>
            Back to Tasks
          </Button>
        </div>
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
        appearance: null,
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
  const data = useMemo<TeamRoomView | null>(() => {
    if (!history.ready && !history.error) return null;
    const messages = history.items
      .filter(
        (item) =>
          item.text &&
          (item.kind === "user" ||
            item.kind === "assistant" ||
            item.kind === "plan" ||
            (item.kind === "system" && item.status === "failed")),
      )
      .map((item) => ({
        id: item.id,
        userId: item.kind === "user" ? owner : null,
        botId: item.kind === "user" ? null : bot.id,
        text: item.text,
        createdAt: item.createdAt,
        threadId: null,
        cards: [],
      }));
    return { messages, turns: [], actions: [], reactions: [] };
  }, [history.items, history.ready, history.error, bot.id, owner]);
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
        data,
        working,
        disabled,
        revision: history.items.at(-1)?.revision ?? 0,
        loading: !!history.loading,
        earlier: history.hasEarlier ? () => history.load("earlier") : undefined,
        newer: history.hasNewer ? () => history.load("newer") : undefined,
        send: (text, id) => perform(taskOperation(agent, text, followUps), id),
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
              <div className="max-h-32 overflow-y-auto text-xs text-muted-foreground">
                <div className="flex items-center justify-between gap-2">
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
                  <div key={item.id} className="flex items-center justify-between gap-2">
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
            {problem && (
              <p role="alert" className="text-xs text-destructive">
                {problem}
              </p>
            )}
          </>
        ),
      }}
    />
  );
}
