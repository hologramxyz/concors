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
import { STAGES, useTeam } from "./state";

// A card is one line: a faint pill, like a secondary button, on the message's own surface.
const chip =
  "inline-flex min-h-[28px] max-w-full min-w-0 items-center gap-ds-2 rounded-ds-pill bg-fill-control px-ds-3 text-sm text-fg-primary outline-none transition-colors duration-(--ds-motion-duration-hover) hover:bg-fill-active focus-visible:ring-1 focus-visible:ring-focus";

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
    <div className="text-xs text-fg-secondary" data-team-action={action.operation.kind}>
      <div className="flex flex-wrap items-center gap-x-ds-2 gap-y-0.5">
        {state === "running" ? (
          <LoaderCircle className="size-ds-icon-xs shrink-0 animate-spin" />
        ) : state === "done" ? (
          <Check className="size-ds-icon-xs shrink-0 text-status-success-mark" />
        ) : state === "failed" ? (
          <X className="size-ds-icon-xs shrink-0 text-status-danger-mark" />
        ) : (
          <TerminalSquare className="size-ds-icon-xs shrink-0" />
        )}
        <span className="text-fg-primary">{describeOperation(action.operation)}</span>
        {project && <span>{project.name}</span>}
        {/* Waiting for someone's approval needs you: the yellow pill. The button beside it stays
            monochrome. */}
        <span
          className={cn(
            state === "stale" &&
              "inline-flex h-[18px] items-center rounded-ds-pill bg-attention px-ds-2 font-medium text-on-attention",
          )}
        >
          {status}
        </span>
        {delivery === "waiting" && <span>Waiting to sync</span>}
        {delivery === "rejected" && <span>Couldn’t sync with the team</span>}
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
        <p role="alert" className="mt-0.5 text-status-danger">
          {outcome.error}
        </p>
      )}
      {open && result && (
        <div className="mt-ds-2 max-w-xl rounded-ds-md bg-surface-sunken px-ds-3 py-ds-2">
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
