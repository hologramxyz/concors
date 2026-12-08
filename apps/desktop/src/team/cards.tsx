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
import { StageIcon } from "./parts";
import { runOnce, runsHere, useOutcome } from "./actions";
import { describeOperation } from "./machine";
import { STAGES, useTeam } from "./state";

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
  onUseResult,
  onSettled,
}: {
  cards: TeamCard[];
  view: TeamView;
  actions: TeamAction[];
  machine: string;
  workspace: WorkspaceSnapshot | null;
  connection: DaemonConnection | null;
  onUseResult: (text: string) => void;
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
          onUseResult={onUseResult}
          onSettled={onSettled}
        />
      ))}
    </div>
  );
}

/** A request older than this is not run by itself; the server stops offering it too. */
const FRESH_MS = 15 * 60_000;

/**
 * A bot's request of your machine, as one quiet line only you see: it runs by itself in your
 * workspace, and what it returned stays here unless you put it in a message.
 */
function ActionLine({
  action,
  machine,
  workspace,
  connection,
  onUseResult,
  onSettled,
}: {
  action: TeamAction;
  machine: string;
  workspace: WorkspaceSnapshot | null;
  connection: DaemonConnection | null;
  onUseResult: (text: string) => void;
  onSettled: () => unknown;
}) {
  const outcome = useOutcome(action.id);
  const [open, setOpen] = useState(false);
  // When the line first showed: enough to tell an old request from one about to run.
  const [shownAt] = useState(Date.now);
  const project = workspace?.projects.find((p) => p.id === action.project);
  const here = runsHere(action, machine, workspace, connection);
  const stale = !!action.createdAt && shownAt - Date.parse(action.createdAt) > FRESH_MS && !outcome;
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
    stale: "Didn’t run",
    away: "Waiting for the machine you asked from",
  }[state];
  const result = outcome?.status === "done" ? outcome.result : "";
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
        {stale && here && connection && (
          <button
            type="button"
            className="text-[var(--link)] hover:underline"
            onClick={() => runOnce(action, machine, connection, onSettled)}
          >
            Run now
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
      {outcome?.status === "failed" && (
        <p role="alert" className="mt-0.5 text-destructive">
          {outcome.error}
        </p>
      )}
      {open && result && (
        <div className="mt-1.5 max-w-xl rounded-lg border bg-muted/40 px-3 py-2">
          <div className="mb-1 flex items-center gap-2 text-xs">
            <span className="flex-1">Only you can see this</span>
            <button
              type="button"
              className="text-[var(--link)] hover:underline"
              onClick={() => onUseResult(result.slice(0, 4000))}
            >
              Use in message
            </button>
          </div>
          <pre className={cn("max-h-48 overflow-auto font-mono text-xs whitespace-pre-wrap")}>
            {result}
          </pre>
        </div>
      )}
    </div>
  );
}
