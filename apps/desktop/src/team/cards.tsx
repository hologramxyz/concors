import { useState } from "react";
import type { TeamAction, TeamCard, TeamView } from "@concors/api-client";
import type { DaemonConnection } from "@concors/daemon-client";
import type { PullRequestDetail, WorkspaceSnapshot } from "@concors/protocol";
import {
  Box,
  ExternalLink,
  FileText,
  GitMerge,
  GitPullRequest,
  LayoutPanelLeft,
  MessageSquare,
  Play,
  Square,
} from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { openExternal } from "@/tauri";
import { describeAuthError } from "@/auth/auth-state";
import { actionLabel, inspectPullRequest, needsConfirmation, runPersonalAction } from "./machine";
import { StageIcon } from "./parts";
import { STAGES, useTeam } from "./state";

const card = "block w-full max-w-xl rounded-xl border bg-card px-3.5 py-3 text-left";
const kicker = "mb-1 flex items-center gap-1.5 text-xs text-muted-foreground";

/** What a bot's tools produced, drawn where its message says it. */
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
  onSettled: () => Promise<void>;
}) {
  const { go } = useTeam();
  if (!cards.length) return null;
  return (
    <div className="mt-2 space-y-2">
      {cards.map((c) => {
        if (c.kind === "task") {
          const task = view.tasks.find((t) => t.id === c.id);
          if (!task) return null;
          return (
            <button
              key={c.id}
              type="button"
              className={cn(card, "hover:border-foreground/25")}
              onClick={() => go("tasks", undefined, task.id)}
            >
              <div className={kicker}>
                <StageIcon stage={task.stage} />
                Task · {STAGES.find((s) => s.id === task.stage)?.name}
              </div>
              <div className="font-medium">{task.title}</div>
              {task.description && (
                <p className="mt-1 line-clamp-2 text-ui text-muted-foreground">
                  {task.description}
                </p>
              )}
            </button>
          );
        }
        if (c.kind === "pr") {
          const pr = view.pulls.find((p) => p.id === c.id);
          if (!pr) return null;
          return (
            <button
              key={c.id}
              type="button"
              className={cn(card, "hover:border-foreground/25")}
              onClick={() =>
                void openExternal("https://github.com/" + pr.repository + "/pull/" + pr.number)
              }
            >
              <div className={kicker}>
                {pr.mergedAt ? (
                  <GitMerge className="size-3.5 text-[#a371f7]" />
                ) : (
                  <GitPullRequest className="size-3.5 text-[#3fb950]" />
                )}
                {pr.repository} #{pr.number} · {pr.mergedAt ? "Merged" : "Open"}
              </div>
              <div className="flex items-center gap-2 font-medium">
                <span className="min-w-0 flex-1">{pr.title}</span>
                <ExternalLink className="size-3.5 shrink-0 text-muted-foreground" />
              </div>
            </button>
          );
        }
        if (c.kind === "artifact") {
          const artifact = view.artifacts.find((a) => a.id === c.id);
          if (!artifact) return null;
          return (
            <div key={c.id} className={card}>
              <div className={kicker}>
                {artifact.url ? <Box className="size-3.5" /> : <FileText className="size-3.5" />}
                {artifact.url ? "Artifact" : "Note"}
              </div>
              <div className="font-medium">{artifact.title}</div>
              {artifact.url && (
                <div className="mt-1 flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">
                    {artifact.url}
                  </span>
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() => artifact.url && void openExternal(artifact.url)}
                  >
                    <ExternalLink />
                    Open
                  </Button>
                </div>
              )}
              {artifact.body && (
                <p className="mt-1 line-clamp-4 text-ui whitespace-pre-wrap text-muted-foreground">
                  {artifact.body}
                </p>
              )}
            </div>
          );
        }
        const action = actions.find((a) => a.id === c.id);
        // Someone else's request: the message says what it was, and the work stays theirs.
        if (!action) return null;
        return (
          <ActionCard
            key={c.id}
            action={action}
            machine={machine}
            workspace={workspace}
            connection={connection}
            onUseResult={onUseResult}
            onSettled={onSettled}
          />
        );
      })}
    </div>
  );
}

const icons = {
  start_session: Play,
  follow_up: MessageSquare,
  interrupt_session: Square,
  read_session: FileText,
  inspect_pr: GitPullRequest,
  review_pr: GitPullRequest,
  merge_pr: GitMerge,
  create_tab: LayoutPanelLeft,
  rename_tab: LayoutPanelLeft,
  split_pane: LayoutPanelLeft,
};
const results = new Map<string, string>();

/**
 * Work a bot asked for on your own machine. Only you see it. Anything that instructs a coding
 * agent, merges or interrupts waits here for you to run it; a merge first shows the commit it
 * will merge, read from your machine, and merges only that.
 */
export function ActionCard({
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
  onSettled: () => Promise<void>;
}) {
  const op = action.operation;
  const Icon = icons[op.kind];
  const project = workspace?.projects.find((p) => p.id === action.project);
  const here = !!connection && action.machine === machine && !!project;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(() => results.get(action.id) ?? "");
  const [merge, setMerge] = useState<PullRequestDetail | null>(null);
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (e) {
      setError(describeAuthError(e));
    } finally {
      setBusy(false);
      await onSettled();
    }
  };
  const execute = (sha?: string) =>
    run(async () => {
      if (!connection) return;
      const output = await runPersonalAction(action, machine, connection, sha);
      results.set(action.id, output);
      setResult(output);
      setMerge(null);
    });
  // What this window just ran counts as done before the next refresh says so.
  const state = result && action.status !== "failed" ? "done" : action.status;
  const status =
    state === "pending"
      ? needsConfirmation(op)
        ? "Waiting for you"
        : "Starting"
      : state === "claimed"
        ? "Running"
        : state === "done"
          ? "Done"
          : "Could not finish";
  return (
    <div
      className="w-full max-w-xl overflow-hidden rounded-xl border bg-card"
      data-team-action={op.kind}
    >
      <div className="flex gap-3 px-3.5 py-3">
        <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
          <Icon className="size-3.5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="font-medium">{actionLabel(op)}</div>
          <div className="text-xs text-muted-foreground">
            {project?.name ?? "A workspace on another machine"} · {status}
          </div>
          {"instruction" in op && (
            <blockquote className="mt-2 border-l-2 pl-3 text-ui whitespace-pre-wrap">
              {op.instruction}
            </blockquote>
          )}
          {merge && (
            <div className="mt-2 rounded-lg bg-muted/60 px-3 py-2 text-ui">
              Merge into <code className="font-mono text-xs">{merge.baseBranch}</code> at{" "}
              <code className="font-mono text-xs">{merge.headSha.slice(0, 7)}</code>
              <span className="text-muted-foreground">
                {" "}
                · <span className="text-[#3fb950]">+{merge.additions}</span>{" "}
                <span className="text-destructive">−{merge.deletions}</span> ·{" "}
                {merge.mergeable === "conflicting" ? "has conflicts" : merge.review}
              </span>
            </div>
          )}
          {error && (
            <p role="alert" className="mt-2 text-xs text-destructive">
              {error}
            </p>
          )}
        </div>
      </div>
      {state === "pending" && (
        <div className="flex flex-wrap items-center justify-end gap-2 border-t bg-muted/40 px-3.5 py-2">
          <span className="mr-auto text-xs text-muted-foreground">
            {here
              ? "Runs on your machine, with your own account. Only you can see this."
              : "Open the machine and workspace you sent this from to run it."}
          </span>
          {op.kind === "merge_pr" ? (
            merge ? (
              <>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => setMerge(null)}>
                  Cancel
                </Button>
                <Button
                  size="sm"
                  disabled={busy || !here}
                  onClick={() => void execute(merge.headSha)}
                >
                  Merge
                </Button>
              </>
            ) : (
              <Button
                size="sm"
                disabled={busy || !here}
                onClick={() =>
                  void run(async () => {
                    if (connection) setMerge(await inspectPullRequest(action, connection));
                  })
                }
              >
                Review merge
              </Button>
            )
          ) : (
            <Button size="sm" disabled={busy || !here} onClick={() => void execute()}>
              {busy ? "Running…" : "Run on my machine"}
            </Button>
          )}
        </div>
      )}
      {result && (
        <div className="border-t px-3.5 py-2.5">
          <div className="mb-1 flex items-center gap-2 text-xs text-muted-foreground">
            <span className="flex-1">Result · only you can see this</span>
            <Button size="xs" variant="ghost" onClick={() => onUseResult(result.slice(0, 4000))}>
              Use in message
            </Button>
          </div>
          <pre className="max-h-48 overflow-auto font-mono text-xs whitespace-pre-wrap">
            {result}
          </pre>
        </div>
      )}
    </div>
  );
}
