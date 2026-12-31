import { useContext, useLayoutEffect, useRef, useState } from "react";
import { LoaderCircle } from "lucide-react";
import type { TeamTask, TeamView, UpdateBotJob } from "@concors/api-client";
import { agentProviderName } from "@concors/protocol";
import { cn } from "cn";
import { api } from "@/auth/api";
import { AccountConnectDialog } from "@/agents/account-connect-dialog";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/form-field";
import { Textarea } from "@/components/ui/textarea";
import { useFleet } from "@/machines/fleet-context";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { runOnce, runsHere } from "./actions";
import { TeamBindingContext, useTeam } from "./state";
import { useSharing } from "./sharing";
import { interruptChat, taskChat } from "./task-chat";
import { taskEnded, taskLook, type TaskAction, type TaskLook } from "./task-look";
import { useShareAction } from "./use-share-action";
import type { TeamRoomView } from "@concors/api-client";
import type { WorkspaceSnapshot } from "@concors/protocol";

/** Everything a task's element needs from the conversation it is in. */
export interface TaskScope {
  teamId: string;
  view: TeamView;
  actions: TeamRoomView["actions"];
  machine: string;
  workspace: WorkspaceSnapshot | null;
  refresh: () => unknown;
  /** Opens the task's thread, ready to type in. */
  reply: (task: TeamTask) => void;
  botSettings: (botId: string) => void;
}

const actionLabels: Record<TaskAction, string> = {
  reply: "Reply",
  review: "Review",
  resume: "Resume",
  run: "Run now",
  retry: "Try again",
  "sign-in": "Sign in",
  usage: "Open credits",
  machines: "Open machines",
  "bot-settings": "Bot settings",
};
/** Carrying on and looking around are quiet. An answer or a way out of an error is the ink one. */
const quiet = new Set<TaskAction>(["resume", "machines"]);

const tones: Record<TeamTask["status"], string> = {
  working: "text-fg-primary",
  needs_input: "rounded-ds-pill bg-attention px-ds-2 text-on-attention",
  waiting: "text-fg-secondary",
  paused: "text-fg-secondary",
  done: "text-status-success",
  stuck: "text-status-danger",
  stopped: "text-fg-secondary",
};

/**
 * A bot's work in a channel: one message that changes in place. Its name, its status and Open keep
 * their places in every state. In its thread it also has the controls, so the channel stays quiet.
 */
export function BotTask({
  task,
  scope,
  inThread = false,
}: {
  task: TeamTask;
  scope: TaskScope;
  inThread?: boolean;
}) {
  const { user, openUsage, openMachines } = useTeam();
  const fleet = useFleet();
  const sharing = useSharing();
  const connection = useContext(TerminalConnectionContext);
  const binding = useContext(TeamBindingContext);
  const { run, busy, error } = useShareAction();
  // A failed press is news only until the task moves on.
  const [pressed, setPressed] = useState(task.status);
  const [signingIn, setSigningIn] = useState(false);
  const [condition, setCondition] = useState<string>();
  const { teamId, view, machine, workspace, refresh } = scope;
  const mine = !!user && task.hostId === user;
  const chat = taskChat(task, user, fleet);
  const source = chat?.source;
  const agent = chat?.agent;
  const latest = useRef(agent);
  useLayoutEffect(() => {
    latest.current = agent;
  }, [agent]);
  const waiting = scope.actions.find((a) => a.id === task.actions.at(-1) && a.status === "pending");
  const host =
    view.members
      .find((m) => m.id === task.hostId)
      ?.name.trim()
      .split(/\s+/)[0] ?? "Someone";
  const look = taskLook(task, {
    mine,
    host,
    agent,
    machine: source?.host.label ?? task.machineName ?? undefined,
    runnable: !!waiting && runsHere(waiting, machine, workspace, connection),
    ownsBot: view.bots.find((b) => b.id === task.botId)?.owner === user,
    finishing:
      (!agent || agent.status === "starting" || agent.status === "working") &&
      scope.actions.some(
        (a) =>
          task.actions.includes(a.id) &&
          (a.status === "claimed" || a.status === "done") &&
          !a.completionStatus,
      ),
  });
  const share = sharing?.shares.find(
    (s) => !s.revoked && !!s.actionId && task.actions.includes(s.actionId),
  );
  const visit =
    agent && source && (() => fleet?.visit(source.host, { kind: "agent", id: agent.id }));
  const open = mine ? visit : share && (() => sharing?.select(share.id));

  const update = (body: UpdateBotJob | { kind: "retry" }) =>
    void run(async () => {
      setPressed(task.status);
      await api.updateTeamTask(
        teamId,
        task.id,
        body.kind === "retry" ? { kind: "retry", binding } : body,
      );
      // The server only stops asking for more. The turn already running is this machine's to stop.
      const transport = source?.connection.transport;
      if ((body.kind === "pause" || body.kind === "stop") && agent && transport)
        await interruptChat(
          () => latest.current,
          (turnId) =>
            transport.requestAgent(
              { kind: "interrupt", sessionId: agent.id, turnId },
              crypto.randomUUID(),
            ),
        );
      setCondition(undefined);
      await refresh();
    });
  const act: Record<TaskAction, () => void> = {
    reply: () => scope.reply(task),
    review: () => (visit ? visit() : scope.reply(task)),
    resume: () => update({ kind: "resume" }),
    run: () => {
      if (waiting && connection) runOnce(waiting, machine, connection, refresh, "manual");
    },
    retry: () => update({ kind: "retry" }),
    "sign-in": () => (source?.connection.transport ? setSigningIn(true) : openMachines()),
    usage: openUsage,
    machines: openMachines,
    "bot-settings": () => scope.botSettings(task.botId),
  };
  // In its thread a question is answered in the composer right below, and Resume is a control.
  const actions = look.actions.filter(
    (action) => !inThread || (action !== "reply" && action !== "resume"),
  );
  const controls = mine && inThread && !taskEnded(task) && !look.actions.includes("reply");
  const going = look.status === "working";
  const provider = agent?.provider ?? task.provider;

  return (
    <div
      role="group"
      aria-label={task.name}
      data-bot-task={task.id}
      data-status={look.status}
      className={cn(
        "grid min-w-0 gap-ds-1 rounded-ds-lg border border-border-default px-ds-3 py-ds-2 text-ui",
        !inThread && "mt-ds-1 max-w-[560px]",
      )}
    >
      <div className="flex min-w-0 items-center gap-ds-2">
        <span className="min-w-0 flex-1 truncate font-medium" title={task.name}>
          {task.name}
        </span>
        <span
          role="status"
          className={cn("shrink-0 text-sm font-medium whitespace-nowrap", tones[look.status])}
        >
          {look.label}
        </span>
        {(mine || open) && (
          <Button
            size="sm"
            variant="secondary"
            aria-label={"Open " + task.name}
            disabled={!open}
            onClick={() => open?.()}
          >
            Open
          </Button>
        )}
      </div>
      {condition === undefined ? (
        <TaskLine look={look} />
      ) : (
        <Field label="Done when">
          <Textarea
            autoFocus
            value={condition}
            maxLength={600}
            onChange={(e) => setCondition(e.currentTarget.value)}
          />
        </Field>
      )}
      {condition !== undefined ? (
        <div className="mt-ds-1 flex flex-wrap gap-ds-1">
          <Button
            size="sm"
            disabled={busy || !condition.trim()}
            onClick={() => update({ kind: "edit", doneWhen: condition.trim() })}
          >
            Save
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => setCondition(undefined)}>
            Cancel
          </Button>
        </div>
      ) : (
        (actions.length > 0 || controls) && (
          <div className="mt-ds-1 flex flex-wrap gap-ds-1">
            {actions.map((action, index) => (
              <Button
                key={action}
                size="sm"
                variant={index || quiet.has(action) ? "secondary" : "default"}
                disabled={busy}
                onClick={act[action]}
              >
                {actionLabels[action]}
              </Button>
            ))}
            {controls && (
              <>
                {(going || look.actions.includes("resume")) && (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => update({ kind: going ? "pause" : "resume" })}
                  >
                    {going ? "Pause" : "Resume"}
                  </Button>
                )}
                {!!task.doneWhen && (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => setCondition(task.doneWhen)}
                  >
                    Edit
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => update({ kind: "done" })}
                >
                  Done
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => update({ kind: "stop" })}
                >
                  Stop
                </Button>
              </>
            )}
          </div>
        )
      )}
      {pressed === task.status && error}
      {signingIn && source?.connection.transport && provider && (
        <AccountConnectDialog
          connection={source.connection.transport}
          provider={{ id: provider, label: agentProviderName(provider) }}
          onClose={() => setSigningIn(false)}
        />
      )}
    </div>
  );
}

function TaskLine({ look }: { look: TaskLook }) {
  if (!look.line) return null;
  return (
    <div
      className={cn(
        "flex min-w-0 items-center gap-ds-2 text-sm",
        look.told ? "text-fg-primary" : "text-fg-secondary",
      )}
    >
      {look.spinning && (
        <LoaderCircle
          aria-hidden="true"
          className="size-ds-icon-xs shrink-0 animate-spin motion-reduce:animate-none"
        />
      )}
      <span
        className={cn("min-w-0 flex-1", look.told ? "line-clamp-2 wrap-anywhere" : "truncate")}
        title={look.line}
      >
        {look.line}
      </span>
      {look.step && <span className="shrink-0 whitespace-nowrap tabular-nums">{look.step}</span>}
    </div>
  );
}

/** A task's place while its room is still loading: its two lines, at their size. */
export function BotTaskSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="grid max-w-[560px] gap-ds-3 rounded-ds-lg border border-border-default px-ds-3 py-ds-3"
    >
      <span className="h-ds-2 w-3/5 rounded-ds-pill bg-fill-control" />
      <span className="h-ds-2 w-2/5 rounded-ds-pill bg-fill-control" />
    </div>
  );
}
