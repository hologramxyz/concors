import { useContext, useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronRight,
  GitCommitHorizontal,
  GitCompare,
  GitPullRequest,
  X,
} from "lucide-react";
import {
  changedFilesLabel,
  type AgentInfo,
  type SessionChangeFile,
  type SessionChanges,
  type SessionChangesOperation,
  type SessionChangesResult,
} from "@concors/protocol";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FileTypeIcon } from "@/files/file-type-icon";
import { openExternal } from "@/tauri";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { chatName } from "./chat-actions";
import { DiffLines } from "./pending-input";
import {
  diffKeptForAdmins,
  firstLine,
  lineStat,
  onDefaultBranch,
  pullRequestBranch,
} from "./review-changes";
import { FilePathLink } from "./timeline-item";

type Done =
  | { kind: "committed"; files: number; branch: string | null }
  | {
      kind: "pull-request";
      number: number;
      url: string;
      created: boolean;
      branch: string;
      /** Built behind the scenes: the edits stay in the folder until it is merged. */
      kept: boolean;
    }
  | { kind: "cleared"; files: number; kept: number; base: string };

/**
 * Review changes: only this chat's changed files, each with its diff, and the two ways to keep
 * them. Commit stages exactly these files, with a message that starts as the chat's title. Open
 * PR, from the folder's own feature branch, commits there the same way and pushes it; from the
 * default branch it sends the files on a new branch built behind the scenes, and the folder stays
 * as it is: the edits remain, marked "In PR #N", until the pull request is merged and "Clear edits
 * that are already in main" puts them back. Other chats in the folder keep their changes always.
 */
export function ReviewChangesPanel({
  agent,
  canEdit,
  onClose,
}: {
  agent: AgentInfo;
  canEdit: boolean;
  onClose: () => void;
}) {
  const connection = useContext(TerminalConnectionContext);
  const [changes, setChanges] = useState<SessionChanges | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [message, setMessage] = useState<string | null>(null);
  const [step, setStep] = useState<"review" | "pull-request">("review");
  const [title, setTitle] = useState("");
  const [branch, setBranch] = useState("");
  const [busy, setBusy] = useState<"commit" | "pull-request" | "clear" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const version = `${agent.changes?.files ?? 0}:${agent.changes?.added ?? 0}:${agent.changes?.removed ?? 0}:${agent.changes?.lineCountsUnavailable ?? false}:${agent.changes?.updatedAt ?? ""}:${agent.changes?.inPullRequest ?? 0}`;
  const loads = useRef(0);

  const request = async (operation: SessionChangesOperation) => {
    if (!connection) throw new Error("Machine is disconnected");
    const result = await connection.requestChanges(operation, crypto.randomUUID());
    if (result.outcome.status === "error") throw new Error(result.outcome.message);
    return result.outcome;
  };

  // Read again whenever the chat's summary moves: a new edit, a commit made elsewhere.
  useEffect(() => {
    if (!connection || connection.state.status !== "ready") return;
    const load = ++loads.current;
    void request({ kind: "list", sessionId: agent.id }).then(
      (outcome) => {
        if (load !== loads.current || outcome.status !== "listed") return;
        setChanges(outcome.changes);
        setLoadError(null);
        setMessage((current) => current ?? outcome.changes.message);
        // New changes since the last commit or pull request: that result is old news.
        if (outcome.changes.files.some((file) => !file.pullRequest)) setDone(null);
      },
      (cause: unknown) => {
        if (load === loads.current)
          setLoadError(cause instanceof Error ? cause.message : "Could not list the changes");
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connection, connection?.state.status, agent.id, version]);

  const files = changes?.files ?? [];
  // Files already sent in a pull request wait there; Commit and Open PR take the rest.
  const paths = files.filter((file) => !file.pullRequest).map((file) => file.path);
  const sent = files.some((file) => file.pullRequest);
  const main = changes?.defaultBranch ?? "main";
  const added = files.reduce((sum, file) => sum + file.added, 0);
  const removed = files.reduce((sum, file) => sum + file.removed, 0);
  const stat = lineStat(added, removed);
  const name = chatName(agent);
  const ready = canEdit && connection?.state.status === "ready" && !busy;
  const behind = !!changes && (branch.trim() !== changes.branch || onDefaultBranch(changes));

  const commit = async () => {
    const text = (message ?? "").trim();
    if (!text) return setError("Write a commit message first");
    setBusy("commit");
    setError(null);
    try {
      const outcome = await request({ kind: "commit", sessionId: agent.id, paths, message: text });
      if (outcome.status === "committed")
        setDone({ kind: "committed", files: outcome.files, branch: outcome.branch });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not commit");
    } finally {
      setBusy(null);
    }
  };

  const openPullRequest = async () => {
    const text = (message ?? "").trim();
    if (!text) return setError("Write a commit message first");
    setBusy("pull-request");
    setError(null);
    try {
      const outcome: SessionChangesResult["outcome"] = await request({
        kind: "open-pr",
        sessionId: agent.id,
        paths,
        message: text,
        title: title.trim() || firstLine(text),
        body: text.split("\n").slice(1).join("\n").trim(),
        branch: branch.trim(),
      });
      setStep("review");
      if (outcome.status === "pull-request")
        setDone({
          kind: "pull-request",
          number: outcome.number,
          url: outcome.url,
          created: outcome.created,
          branch: outcome.branch,
          kept: !!outcome.folderUnchanged,
        });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not open the pull request");
    } finally {
      setBusy(null);
    }
  };

  const clearMerged = async () => {
    setBusy("clear");
    setError(null);
    try {
      const outcome = await request({ kind: "clear-merged", sessionId: agent.id });
      if (outcome.status === "cleared")
        setDone({ kind: "cleared", files: outcome.files, kept: outcome.kept, base: outcome.base });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : `Could not compare with ${main}`);
    } finally {
      setBusy(null);
    }
  };

  const startPullRequest = () => {
    const nextTitle = firstLine(message ?? "") || name;
    setTitle(nextTitle);
    if (changes) setBranch(pullRequestBranch(changes, nextTitle).branch);
    setError(null);
    setStep("pull-request");
  };

  return (
    <aside
      aria-label="Review changes"
      className="sub-agent-panel flex min-h-0 min-w-0 flex-col border-l bg-background"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <header className="flex min-w-0 shrink-0 items-center gap-2.5 border-b px-3 py-2">
        <GitCompare className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <h2 className="min-w-0 flex-1 truncate text-sm font-medium" title={name}>
          Review changes: {name}
        </h2>
        <SidebarTooltip place="title-bar" content="Close" keys="Esc">
          <Button variant="ghost" size="icon" aria-label="Close review" onClick={onClose}>
            <X className="size-4" />
          </Button>
        </SidebarTooltip>
      </header>
      <div className="chat-scroll selectable min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3 text-sm">
        {done && <DoneNotice done={done} />}
        {loadError && !changes && (
          <p role="alert" className="text-xs text-destructive">
            {loadError}
          </p>
        )}
        {!changes && !loadError && (
          <p role="status" className="text-muted-foreground">
            Reading changes…
          </p>
        )}
        {changes && !changes.root && (
          <p className="text-muted-foreground">
            This chat’s folder is not a Git repository, so its changes are not tracked.
          </p>
        )}
        {changes?.root && !files.length && !done && (
          <p className="text-muted-foreground">
            Nothing to review. This chat has no changes that are not committed.
          </p>
        )}
        {!!files.length && (
          <>
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate">
                Only this chat’s edits. Other chats here keep theirs.
              </span>
              <span className="flex shrink-0 gap-1 tabular-nums">
                <span className="text-muted-foreground">{changedFilesLabel(files.length)}</span>
                {files.some((file) => file.lineCountsUnavailable) && (
                  <span className="text-muted-foreground">Partial line counts</span>
                )}
                {stat.added && <span className="text-emerald-600">{stat.added}</span>}
                {stat.removed && <span className="text-red-500">{stat.removed}</span>}
              </span>
            </div>
            <ul aria-label="Changed files" className="divide-y overflow-hidden rounded-xl border">
              {files.map((file) => (
                <FileRow
                  key={file.path}
                  file={file}
                  root={changes?.root ?? ""}
                  expanded={open.has(file.path)}
                  onToggle={() =>
                    setOpen((current) => {
                      const next = new Set(current);
                      if (!next.delete(file.path)) next.add(file.path);
                      return next;
                    })
                  }
                />
              ))}
            </ul>
            {!!changes?.more && (
              <p className="text-muted-foreground">
                {changes.more} more {changes.more === 1 ? "file is" : "files are"} changed but not
                listed. Commit includes them only once they are listed.
              </p>
            )}
          </>
        )}
      </div>
      {sent && changes?.root && step === "review" && (
        <div className="shrink-0 space-y-2 border-t px-3 py-3 text-sm">
          <p className="text-muted-foreground">
            Edits in a pull request stay in this folder until it is merged. Then clear the ones{" "}
            {main} already has, so updating {main} is not refused.
          </p>
          {!paths.length && error && (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          )}
          <Button variant="outline" disabled={!ready} onClick={() => void clearMerged()}>
            {busy === "clear" ? "Checking…" : `Clear edits that are already in ${main}`}
          </Button>
        </div>
      )}
      {!!paths.length && changes?.root && (
        <div className="shrink-0 space-y-2 border-t px-3 py-3 text-sm">
          {step === "review" ? (
            <>
              <label className="block space-y-1">
                <span className="font-medium">Commit message</span>
                <Textarea
                  aria-label="Commit message"
                  value={message ?? ""}
                  disabled={!ready}
                  onChange={(event) => setMessage(event.target.value)}
                  className="max-h-40"
                />
              </label>
              {changes.branch && (
                <p className="text-muted-foreground">Commits to {changes.branch}.</p>
              )}
              {error && (
                <p role="alert" className="text-xs text-destructive">
                  {error}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button disabled={!ready} onClick={() => void commit()}>
                  <GitCommitHorizontal />
                  {busy === "commit" ? "Committing…" : "Commit"}
                </Button>
                {changes.gitHub && (
                  <Button variant="outline" disabled={!ready} onClick={startPullRequest}>
                    <GitPullRequest />
                    Open PR
                  </Button>
                )}
              </div>
            </>
          ) : (
            <>
              <label className="block space-y-1">
                <span className="font-medium">Pull request title</span>
                <Input
                  aria-label="Pull request title"
                  value={title}
                  disabled={!ready}
                  onChange={(event) => setTitle(event.target.value)}
                />
              </label>
              <label className="block space-y-1">
                <span className="font-medium">Branch</span>
                <Input
                  aria-label="Branch"
                  value={branch}
                  disabled={!ready}
                  onChange={(event) => setBranch(event.target.value)}
                  className="font-mono"
                />
              </label>
              <p className="text-muted-foreground">
                {behind
                  ? `Sends only these files on ${branch.trim() || "a new branch"} and opens a pull request into ${main}. This folder stays on ${changes.branch ?? "its commit"}, and the edits stay here until the pull request is merged.`
                  : `Adds the commit to ${branch.trim()}, pushes it and opens a pull request into ${main}.`}
              </p>
              {error && (
                <p role="alert" className="text-xs text-destructive">
                  {error}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button
                  disabled={!ready || !branch.trim() || !title.trim()}
                  onClick={() => void openPullRequest()}
                >
                  <GitPullRequest />
                  {busy === "pull-request" ? "Opening…" : "Open pull request"}
                </Button>
                <Button
                  variant="ghost"
                  disabled={!!busy}
                  onClick={() => {
                    setError(null);
                    setStep("review");
                  }}
                >
                  Back
                </Button>
              </div>
            </>
          )}
        </div>
      )}
    </aside>
  );
}

function FileRow({
  file,
  root,
  expanded,
  onToggle,
}: {
  file: SessionChangeFile;
  root: string;
  expanded: boolean;
  onToggle: () => void;
}) {
  const stat = lineStat(file.added, file.removed);
  const Chevron = expanded ? ChevronDown : ChevronRight;
  return (
    <li>
      <div className="flex min-w-0 items-center gap-2 px-2.5 py-2">
        <button
          type="button"
          aria-expanded={expanded}
          aria-label={`${expanded ? "Hide" : "Show"} changes in ${file.path}`}
          className="flex shrink-0 rounded-sm text-muted-foreground hover:text-foreground"
          onClick={onToggle}
        >
          <Chevron className="size-4" />
        </button>
        <FileTypeIcon path={file.path} className="size-4" />
        <span className="flex min-w-0 flex-1 font-mono text-xs">
          <FilePathLink path={`${root}/${file.path}`} label={file.path} />
        </span>
        {file.pullRequest ? (
          <span className="shrink-0 text-xs text-muted-foreground">
            In PR #{file.pullRequest.number}
          </span>
        ) : (
          file.status !== "modified" && (
            <span className="shrink-0 text-xs text-muted-foreground">
              {file.status === "added" ? "New" : "Deleted"}
            </span>
          )
        )}
        {file.lineCountsUnavailable && (
          <span className="shrink-0 text-xs text-muted-foreground">Line counts unavailable</span>
        )}
        <span className="flex shrink-0 gap-1 font-mono text-xs tabular-nums">
          {stat.added && <span className="text-emerald-600">{stat.added}</span>}
          {stat.removed && <span className="text-red-500">{stat.removed}</span>}
        </span>
      </div>
      {expanded && (
        <div className="max-h-80 overflow-auto border-t bg-muted/30 px-2.5 py-2 text-xs leading-5">
          {file.binary ? (
            <p className="text-muted-foreground">A binary file. Its changes cannot be shown.</p>
          ) : file.diff ? (
            <DiffLines diff={file.diff} />
          ) : diffKeptForAdmins(file) ? (
            <p className="text-muted-foreground">Only Admins can see changes to secret files.</p>
          ) : (
            <p className="text-muted-foreground">No line changes.</p>
          )}
          {file.truncated && (
            <p className="mt-2 text-muted-foreground">Only the start of this diff is shown.</p>
          )}
        </div>
      )}
    </li>
  );
}

function DoneNotice({ done }: { done: Done }) {
  return (
    <section
      role="status"
      aria-label="Review result"
      className="rounded-xl border bg-muted/50 p-3 text-sm"
    >
      <div className="flex items-center gap-2">
        <Check className="size-4 shrink-0" />
        <p className="min-w-0 flex-1 font-medium">
          {done.kind === "committed"
            ? `Committed ${done.files === 1 ? "1 file" : `${done.files} files`}${done.branch ? ` to ${done.branch}` : ""}.`
            : done.kind === "cleared"
              ? done.files
                ? `Cleared ${done.files === 1 ? "1 edit" : `${done.files} edits`} that ${done.base} already has.`
                : `None of these edits are in ${done.base} yet.`
              : done.created
                ? `Opened pull request #${done.number} from ${done.branch}.${done.kept ? " The edits stay here until it is merged." : ""}`
                : `Pushed to pull request #${done.number} on ${done.branch}.`}
        </p>
        {done.kind === "pull-request" && (
          <Button variant="ghost" onClick={() => void openExternal(done.url)}>
            <ArrowUpRight />
            Open on GitHub
          </Button>
        )}
      </div>
    </section>
  );
}
