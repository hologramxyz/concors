import { useState } from "react";
import type { TeamAction, TeamCard, TeamView } from "@concors/api-client";
import type { DaemonConnection } from "@concors/daemon-client";
import type { WorkspaceSnapshot } from "@concors/protocol";
import {
  Check,
  FileText,
  GitMerge,
  GitPullRequest,
  Globe,
  LoaderCircle,
  TerminalSquare,
  X,
} from "lucide-react";
import { cn } from "cn";
import { openExternal } from "@/tauri";
import { MergeDialog } from "@/pull-requests/actions";
import { usePullRequest } from "@/pull-requests/use-pull-request";
import type { Approval } from "./machine";
import { StageIcon } from "./parts";
import { needsConfirmation, runOnce, runsHere, useOutcome } from "./actions";
import { describeOperation } from "./machine";
import { manualBoardsEnabled, STAGES, useTeam } from "./state";

const chip =
  "inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-md border bg-muted/40 px-2 py-0.5 text-[13px] hover:bg-muted";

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
}: {
  cards: TeamCard[];
  view: TeamView;
  actions: TeamAction[];
  machine: string;
  workspace: WorkspaceSnapshot | null;
  connection: DaemonConnection | null;
  onSettled: () => unknown;
}) {
  const { go } = useTeam();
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
          <span className="shrink-0 text-muted-foreground">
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
            <GitMerge className="size-3.5 shrink-0 text-[#a371f7]" />
          ) : (
            <GitPullRequest className="size-3.5 shrink-0 text-[#3fb950]" />
          )}
          <span className="shrink-0 text-muted-foreground">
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
            <Globe className="size-3.5 shrink-0 text-muted-foreground" />
          ) : (
            <FileText className="size-3.5 shrink-0 text-muted-foreground" />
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
    <div className="mt-1.5 space-y-1.5">
      {links.length > 0 && <div className="flex flex-wrap gap-1.5">{links}</div>}
      {mine.map((action) => (
        <ActionLine
          key={action.id}
          action={action}
          machine={machine}
          workspace={workspace}
          connection={connection}
          onSettled={onSettled}
        />
      ))}
    </div>
  );
}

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
}: {
  action: TeamAction;
  machine: string;
  workspace: WorkspaceSnapshot | null;
  connection: DaemonConnection | null;
  onSettled: () => unknown;
}) {
  const local = useOutcome(action.id);
  // Another device may have claimed the request since our failed attempt.
  const outcome =
    local?.status === "failed" && local.retryable && action.status !== "pending"
      ? undefined
      : local;
  // A poll can confirm delivery even if the HTTP response was lost.
  const delivery = outcome?.status === action.status ? "sent" : outcome?.delivery;
  const retry = outcome?.status === "failed" && outcome.retryable;
  const [confirming, setConfirming] = useState(false);
  const [open, setOpen] = useState(false);
  const project = workspace?.projects.find((p) => p.id === action.project);
  const here = runsHere(action, machine, workspace, connection);
  const stale = action.status === "pending" && needsConfirmation(action) && !outcome;
  const state =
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
  const status = {
    running: "Running…",
    done: "Done",
    failed: "Couldn’t finish",
    stale: "Waiting for approval",
    away: "Waiting for the machine you asked from",
  }[state];
  const result = outcome?.status === "done" ? outcome.result : "";
  const read = action.operation.kind === "read_session" || action.operation.kind === "inspect_pr";
  return (
    <div className="text-[13px] text-muted-foreground" data-team-action={action.operation.kind}>
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
        {state === "running" ? (
          <LoaderCircle className="size-3.5 shrink-0 animate-spin" />
        ) : state === "done" ? (
          <Check className="size-3.5 shrink-0 text-[#3fb950]" />
        ) : state === "failed" ? (
          <X className="size-3.5 shrink-0 text-destructive" />
        ) : (
          <TerminalSquare className="size-3.5 shrink-0" />
        )}
        <span className="text-foreground/85">{describeOperation(action.operation)}</span>
        {project && <span>· {project.name}</span>}
        <span>· {status}</span>
        {delivery === "waiting" && <span>· Waiting to sync</span>}
        {delivery === "rejected" && <span>· Couldn’t sync with the team</span>}
        {(stale || retry) && here && connection && (
          <button
            type="button"
            className="text-[var(--link)] hover:underline"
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
            className="text-[var(--link)] hover:underline"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {open ? "Hide result" : "Result"}
          </button>
        )}
      </div>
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
      {outcome?.status === "failed" && outcome.error && (
        <p role="alert" className="mt-0.5 text-destructive">
          {outcome.error}
        </p>
      )}
      {open && result && (
        <div className="mt-1.5 max-w-xl rounded-lg border bg-muted/40 px-3 py-2">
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
