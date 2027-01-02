import { useContext, useState, type ReactNode } from "react";
import type { TeamAction, TeamCard, TeamView } from "@concors/api-client";
import type { DaemonConnection } from "@concors/daemon-client";
import type { AgentInfo, WorkspaceSnapshot } from "@concors/protocol";
import {
  ChevronRight,
  Columns2,
  Eye,
  FileText,
  GitMerge,
  GitPullRequest,
  Globe,
  MessageSquare,
  Pencil,
  Plus,
  Square,
  SquareTerminal,
  TextSearch,
} from "lucide-react";
import { cn } from "cn";
import { openExternal } from "@/tauri";
import { MergeDialog } from "@/pull-requests/actions";
import { usePullRequest } from "@/pull-requests/use-pull-request";
import type { Approval } from "./machine";
import { StageIcon } from "./parts";
import { needsConfirmation, runOnce, runsHere, useOutcome } from "./actions";
import { operationParts } from "./machine";
import { WorkLine, WorkLines } from "@/components/ui/work-line";
import { manualBoardsEnabled, STAGES, useTeam } from "./state";
import { useAgents } from "@/agents/context";
import { chatName } from "@/agents/chat-actions";
import { useFleet } from "@/machines/fleet-context";
import { BotAvatar } from "./avatars";
import { MachineScope } from "@/machines/fleet";
import { TryAgain } from "@/personal/task-responses";
import { HostJobsContext } from "./host-jobs";
import { JobRequests } from "./job-request";
import { receiptChat, connectedBotChatSource, sessionState } from "./bot-start";

// A card is one line: a faint pill, like a secondary button, on the message's own surface.
const chip =
  "inline-flex min-h-[28px] max-w-full min-w-0 items-center gap-ds-2 rounded-ds-pill bg-fill-control px-ds-3 text-sm text-fg-primary outline-none transition-colors duration-(--ds-motion-duration-fast) hover:bg-fill-active focus-visible:ring-1 focus-visible:ring-focus";

/**
 * What a bot's tools made, as small links under its message: a task, a pull request, a note or a
 * preview. A channel stays a conversation, so nothing here is bigger than a line.
 */
export function MessageCards({
  cards,
  view,
  actions,
  machine,
  workspace,
  connection,
  onSettled,
  teamId,
}: {
  cards: TeamCard[];
  view: TeamView;
  actions: TeamAction[];
  machine: string;
  workspace: WorkspaceSnapshot | null;
  connection: DaemonConnection | null;
  onSettled: () => unknown;
  teamId?: string;
}) {
  const { go, user } = useTeam();
  const agents = useAgents();
  const fleet = useFleet();
  const jobs = useContext(HostJobsContext);
  const links = cards.flatMap((c) => {
    if (c.kind === "task") {
      if (!manualBoardsEnabled) return [];
      const task = view.tasks.find((t) => t.id === c.id);
      if (!task) return [];
      return (
        <button
          key={c.id}
          type="button"
          className={chip}
          data-team-card="task"
          onClick={() => go("tasks", undefined, task.id)}
        >
          <StageIcon stage={task.stage} />
          <span className="truncate font-medium">{task.title}</span>
          <span className="shrink-0 text-fg-secondary">
            {STAGES.find((s) => s.id === task.stage)?.name}
          </span>
        </button>
      );
    }
    if (c.kind === "pr") {
      const pr = view.pulls.find((p) => p.id === c.id);
      if (!pr) return [];
      return (
        <button
          key={c.id}
          type="button"
          className={chip}
          data-team-card="pr"
          onClick={() =>
            void openExternal("https://github.com/" + pr.repository + "/pull/" + pr.number)
          }
        >
          {pr.mergedAt ? (
            <GitMerge className="size-ds-icon-xs shrink-0 text-status-success-mark" />
          ) : (
            <GitPullRequest className="size-ds-icon-xs shrink-0 text-status-info-mark" />
          )}
          <span className="shrink-0 text-fg-secondary">
            {pr.repository.split("/")[1]} #{pr.number}
          </span>
          <span className="truncate font-medium">{pr.title}</span>
        </button>
      );
    }
    if (c.kind === "artifact") {
      const artifact = view.artifacts.find((a) => a.id === c.id);
      if (!artifact) return [];
      const url = artifact.url;
      return (
        <button
          key={c.id}
          type="button"
          className={chip}
          data-team-card="artifact"
          title={url ?? artifact.body?.slice(0, 200) ?? undefined}
          onClick={() => (url ? void openExternal(url) : go("artifacts", undefined, artifact.id))}
        >
          {url ? (
            <Globe className="size-ds-icon-xs shrink-0 text-fg-secondary" />
          ) : (
            <FileText className="size-ds-icon-xs shrink-0 text-fg-secondary" />
          )}
          <span className="truncate font-medium">{artifact.title}</span>
        </button>
      );
    }
    return [];
  });
  // Only the person who asked is sent their requests, so others see none of these.
  const mine = cards.flatMap((c) => {
    const action = c.kind === "action" ? actions.find((a) => a.id === c.id) : undefined;
    return action ? [action] : [];
  });
  if (!links.length && !mine.length) return null;
  return (
    <div className="mt-ds-2 space-y-ds-2">
      {links.length > 0 && <div className="flex flex-wrap gap-ds-2">{links}</div>}
      {mine.length > 0 && (
        <WorkLines>
          {mine.map((action) => {
            const source = fleet?.sources.find(
              (s) => s.host.machineId === action.machine && !s.indexed,
            );
            const agent =
              source &&
              (action.operation.kind === "start_session" || action.completionStatus === "failed")
                ? connectedBotChatSource(
                    action.machine,
                    { machine, agents, connection },
                    fleet?.sources,
                  )?.agents.find((agent) => receiptChat(action, agent, user, teamId))
                : undefined;
            const author = view.bots.find((bot) => bot.id === agent?.botStart?.botId);
            // What a plain chat the bot started asks is answered here, as on a job with steps
            // (job-request.tsx). A chat with such a job has the request on that job's card.
            // While its machine reconnects the request stays, as last heard, with its answers off.
            const heard =
              agent ??
              (action.operation.kind === "start_session"
                ? source?.agents.find((agent) => receiptChat(action, agent, user, teamId))
                : undefined);
            const asked =
              heard &&
              source &&
              action.operation.kind === "start_session" &&
              // A step's chat names its job from the start, before the job list has it.
              !heard.botStart?.jobId &&
              !jobs?.data?.some((job) => job.sessions?.includes(heard.id))
                ? heard
                : undefined;
            return (
              <ActionLine
                key={action.id}
                action={action}
                live={agent?.status}
                machine={machine}
                workspace={workspace}
                connection={connection}
                onSettled={onSettled}
                request={
                  asked &&
                  source && (
                    <JobRequests
                      job={{
                        status: action.completionStatus === "interrupted" ? "stopped" : "working",
                        createdAt: action.createdAt ?? asked.startedAt,
                      }}
                      machine={source}
                      chats={[asked]}
                      fleet={fleet}
                    />
                  )
                }
                chatCard={
                  agent &&
                  source && (
                    <div className="flex flex-wrap items-center gap-ds-2">
                      <button
                        type="button"
                        className={cn(chip, "mb-ds-1")}
                        data-bot-started-chat-card=""
                        onClick={() => fleet?.visit(source.host, { kind: "agent", id: agent.id })}
                      >
                        {author && <BotAvatar name={author.name} appearance={author.appearance} />}
                        <span className="truncate font-medium">{chatName(agent)}</span>
                        <span className="shrink-0 text-xs text-fg-secondary">Open session</span>
                        <ChevronRight
                          aria-hidden="true"
                          className="size-ds-icon-xs shrink-0 text-fg-secondary"
                        />
                      </button>
                      {source.canEdit &&
                        agent.status === "failed" &&
                        agent.turnId &&
                        action.completionStatus === "failed" &&
                        (action.operation.kind === "start_session" ||
                          action.operation.kind === "follow_up") && (
                          <MachineScope source={source}>
                            <TryAgain
                              key={agent.turnId}
                              agent={agent}
                              canEdit={source.canEdit}
                              expectedPrompt={action.operation.instruction}
                            />
                          </MachineScope>
                        )}
                    </div>
                  )
                }
              />
            );
          })}
        </WorkLines>
      )}
    </div>
  );
}

/** The same icon for each kind of work, wherever it shows. */
const WORK_ICON: Record<TeamAction["operation"]["kind"], ReactNode> = {
  concors_control: <TextSearch />,
  start_session: <SquareTerminal />,
  follow_up: <MessageSquare />,
  interrupt_session: <Square />,
  read_session: <FileText />,
  inspect_pr: <GitPullRequest />,
  review_pr: <Eye />,
  merge_pr: <GitMerge />,
  create_tab: <Plus />,
  rename_tab: <Pencil />,
  split_pane: <Columns2 />,
};

/**
 * A bot's request of your machine, as one quiet line only you see: it runs by itself in your
 * workspace. What a read returns goes to the agent, which answers from it; anything else it
 * returned stays here.
 */
function ActionLine({
  action,
  machine,
  workspace,
  connection,
  onSettled,
  chatCard,
  request,
  live,
}: {
  action: TeamAction;
  machine: string;
  workspace: WorkspaceSnapshot | null;
  connection: DaemonConnection | null;
  onSettled: () => unknown;
  chatCard: ReactNode;
  /** What the chat it started asks of the person, answered on this line. */
  request?: ReactNode;
  live: AgentInfo["status"] | undefined;
}) {
  const local = useOutcome(action.id);
  // Another device may have claimed the request since our failed attempt.
  const outcome =
    local?.status === "failed" && local.retryable && action.status !== "pending"
      ? undefined
      : local;
  // A poll can confirm delivery even if the HTTP response was lost.
  const delivery = outcome?.status === action.status ? "sent" : outcome?.delivery;
  const retry = !action.completionStatus && outcome?.status === "failed" && outcome.retryable;
  const [confirming, setConfirming] = useState(false);
  const [open, setOpen] = useState(false);
  const project = workspace?.projects.find((p) => p.id === action.project);
  const here = runsHere(action, machine, workspace, connection);
  const stale = action.status === "pending" && needsConfirmation(action) && !outcome;
  const receipt =
    outcome?.status ??
    (action.status === "claimed"
      ? "running"
      : action.status === "done"
        ? "done"
        : action.status === "failed"
          ? "failed"
          : stale
            ? "stale"
            : here
              ? "running"
              : "away");
  const state = sessionState(action.operation.kind, receipt, action.completionStatus, live);
  const status = {
    started: "Started",
    sent: "Sent",
    interrupted: "Interrupted",
    needs_input: "Needs you",
    running: "Running…",
    done: "Done",
    failed: action.completionStatus || live === "failed" ? "Failed" : "Couldn’t finish",
    stale: "Waiting for approval",
    away: "Waiting for the machine you asked from",
  }[state];
  const result = outcome?.status === "done" ? outcome.result : "";
  const read = action.operation.kind === "read_session" || action.operation.kind === "inspect_pr";
  const parts = operationParts(action.operation);
  return (
    <div data-team-action={action.operation.kind}>
      {chatCard}
      <WorkLine
        icon={WORK_ICON[action.operation.kind]}
        label={parts.label}
        subject={parts.subject}
        meta={project?.name}
        state={status}
        tone={
          state === "done"
            ? "success"
            : state === "failed"
              ? "danger"
              : state === "stale" || state === "needs_input" || state === "interrupted"
                ? "attention"
                : "neutral"
        }
      >
        {delivery === "waiting" && <span className="text-fg-secondary">Waiting to sync</span>}
        {delivery === "rejected" && (
          <span className="text-fg-secondary">Couldn’t sync with the team</span>
        )}
        {(stale || retry) && here && connection && (
          <button
            type="button"
            className="rounded-ds-sm font-medium text-fg-primary underline decoration-fg-tertiary underline-offset-2 outline-none hover:decoration-fg-primary focus-visible:ring-1 focus-visible:ring-focus"
            onClick={() =>
              action.operation.kind === "merge_pr"
                ? setConfirming(true)
                : runOnce(action, machine, connection, onSettled, "manual")
            }
          >
            {action.operation.kind === "merge_pr" ? "Confirm merge" : retry ? "Retry" : "Run now"}
          </button>
        )}
        {result && (
          <button
            type="button"
            className="rounded-ds-sm font-medium text-fg-primary underline decoration-fg-tertiary underline-offset-2 outline-none hover:decoration-fg-primary focus-visible:ring-1 focus-visible:ring-focus"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {open ? "Hide result" : "Result"}
          </button>
        )}
      </WorkLine>
      {/* Under the text, past the icon slot, as wide as a result. */}
      {request && <div className="mt-ds-2 ml-ds-6 max-w-xl">{request}</div>}
      {confirming && here && connection && action.operation.kind === "merge_pr" && (
        <TeamMergeDialog
          workspace={workspace}
          projectId={action.project}
          operation={action.operation}
          onClose={() => setConfirming(false)}
          onConfirm={(approval) => {
            setConfirming(false);
            runOnce(action, machine, connection, onSettled, approval);
          }}
        />
      )}
      {!action.completionStatus && outcome?.status === "failed" && outcome.error && (
        // Under the text, past the icon slot (16) and its gap (8).
        <p role="alert" className="mt-ds-control pl-ds-6 text-xs text-status-danger">
          {outcome.error}
        </p>
      )}
      {open && result && (
        <div className="mt-ds-2 ml-ds-6 max-w-xl rounded-ds-md bg-surface-sunken px-ds-3 py-ds-2 text-xs">
          <p className="mb-1 text-xs">
            {read && delivery === "waiting"
              ? "Waiting to send to the bot"
              : read && delivery !== "rejected"
                ? "Sent to the bot, which answers from it"
                : "Only you can see this"}
          </p>
          <pre className={cn("max-h-48 overflow-auto font-mono text-xs whitespace-pre-wrap")}>
            {result}
          </pre>
        </div>
      )}
    </div>
  );
}

function TeamMergeDialog({
  workspace,
  projectId,
  operation,
  onClose,
  onConfirm,
}: {
  workspace: WorkspaceSnapshot | null;
  projectId: string;
  operation: Extract<TeamAction["operation"], { kind: "merge_pr" }>;
  onClose: () => void;
  onConfirm: (approval: Approval) => void;
}) {
  const { repository, number, sha } = operation;
  const { detail, error } = usePullRequest(workspace, { projectId, repository, number });
  const changed = detail && sha && sha !== detail.headSha;
  return (
    <MergeDialog
      key={detail?.headSha}
      number={number}
      open
      detail={changed ? null : detail}
      loadError={
        changed
          ? "The pull request changed after the bot looked at it. Request a new review."
          : error
      }
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      onMerge={async (method, expectedHeadSha) =>
        onConfirm({ repository, number, method, expectedHeadSha })
      }
    />
  );
}
