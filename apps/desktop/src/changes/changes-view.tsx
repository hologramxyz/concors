import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import {
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Ellipsis,
  FileDiff as FileDiffIcon,
  GitBranch,
  GitPullRequest,
  LoaderCircle,
  Plus,
  X,
} from "lucide-react";
import { cn } from "cn";
import { MAX_REVIEW_FILES, type GitReviewFile, type GitReviewScope } from "@concors/protocol";
import { CompactLayoutContext } from "@/components/compact-layout";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { EmptyState } from "@/components/ui/empty-state";
import { Notice } from "@/components/ui/notice";
import { PaneHeaderButton } from "@/components/ui/pane-header";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { SidePanel, SidePanelClose, SidePanelTitle } from "@/components/ui/side-panel";
import { Skeleton } from "@/components/ui/skeleton";
import { SplitButton, SplitButtonAction, SplitButtonMenu } from "@/components/ui/split-button";
import { Textarea } from "@/components/ui/textarea";
import { FileTypeIcon } from "@/files/file-type-icon";
import { CommitDialog, PullRequestDialog, type CommitThen } from "./dialogs";
import { commentsMessage, lineNumber, parseDiff, type DiffLine, type DraftComment } from "./diff";
import { nextStep, pullRequestDraft, stepLabel } from "./next-step";
import type { FileDiff, GitReview } from "./use-git-review";

/** A file with more changed lines than this stays shut until it is opened. */
const OPEN_UP_TO_LINES = 400;
/** Only the first files open by themselves, so a long list is still a list. */
const OPEN_UP_TO_FILES = 10;

const CHANGE = {
  added: { letter: "A", label: "Added", tone: "text-status-success" },
  modified: { letter: "M", label: "Modified", tone: "text-status-warning" },
  deleted: { letter: "D", label: "Deleted", tone: "text-status-danger" },
  renamed: { letter: "R", label: "Renamed", tone: "text-fg-secondary" },
} as const;

interface Problem {
  tone: "danger" | "warning";
  message: string;
  /** Offers to hand Git's message to the agent. */
  toChat?: string;
}

export interface ChangesViewProps {
  review: GitReview;
  scope: GitReviewScope;
  onScope: (scope: GitReviewScope) => void;
  comments: readonly DraftComment[];
  onComments: (comments: readonly DraftComment[]) => void;
  /** The branch's open pull request, once there is one. */
  pullRequest: { number: number } | null;
  /** Fills in the commit message's first line. */
  subject?: string;
  /** Sends one message to the chat's agent, queued when it is busy. */
  onSend: (text: string) => Promise<void>;
  onPullRequestCreated: (pullRequest: { repository: string; number: number; url: string }) => void;
  onOpenPullRequest: () => void;
  onClose: () => void;
}

/**
 * The Changes panel beside a chat: what the agent changed in three scopes, comments on its lines
 * sent to the chat as one message, and one button that names the next step (Commit, Push, Create
 * pull request, then the pull request). It draws what `review` holds and does nothing to Git itself.
 */
export function ChangesView({
  review,
  scope,
  onScope,
  comments,
  onComments,
  pullRequest,
  subject = "",
  onSend,
  onPullRequestCreated,
  onOpenPullRequest,
  onClose,
}: ChangesViewProps) {
  const compact = useContext(CompactLayoutContext);
  const { files } = review;
  // Git counts a file whose edit is staged and no longer on disk; the review has no row for it,
  // and Commit leaves it staged. The list is what can be committed, so the count follows it.
  const stagedOnly =
    scope === "uncommitted" &&
    review.phase === "ready" &&
    !review.error &&
    !review.truncated &&
    files.length === 0 &&
    !!review.state?.uncommitted;
  const state = stagedOnly && review.state ? { ...review.state, uncommitted: 0 } : review.state;
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const [writing, setWriting] = useState<{ path: string; line: DiffLine } | null>(null);
  const [commit, setCommit] = useState<CommitThen | null>(null);
  const [creating, setCreating] = useState<{ title: string; body: string } | null>(null);
  const [busy, setBusy] = useState<"commit" | "push" | "pull-request" | "send" | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [unsent, setUnsent] = useState<string | null>(null);

  const step = nextStep(state, pullRequest);
  const drafting = comments.length > 0;
  const isOpen = (file: GitReviewFile, index: number) =>
    (Object.hasOwn(toggled, file.path) ? toggled[file.path] : undefined) ??
    (!compact &&
      index < OPEN_UP_TO_FILES &&
      !file.binary &&
      file.additions + file.deletions <= OPEN_UP_TO_LINES);
  const additions = files.reduce((sum, file) => sum + file.additions, 0);
  const deletions = files.reduce((sum, file) => sum + file.deletions, 0);

  const failed = (cause: unknown, fallback: string) =>
    cause instanceof Error ? cause.message : fallback;

  const push = async (): Promise<boolean> => {
    setBusy("push");
    try {
      const outcome = await review.run({ kind: "push" });
      if (outcome.status === "pushed") return true;
      const message = "message" in outcome ? outcome.message : "Couldn't push";
      setProblem({ tone: "warning", message: `Push failed: ${message}`, toChat: message });
    } catch (cause) {
      setProblem({ tone: "danger", message: failed(cause, "Couldn't push") });
    } finally {
      setBusy(null);
    }
    return false;
  };

  const runCommit = async (
    message: string,
    paths: string[] | undefined,
    branch: string | undefined,
    then: CommitThen,
  ) => {
    setBusy("commit");
    setProblem(null);
    try {
      const outcome = await review.run({
        kind: "commit",
        message,
        ...(paths ? { paths } : {}),
        ...(branch ? { branch } : {}),
      });
      setCommit(null);
      if (outcome.status !== "committed") {
        const text = "message" in outcome ? outcome.message : "Couldn't commit";
        setProblem({ tone: "danger", message: `Commit failed: ${text}`, toChat: text });
        return;
      }
      // What was just committed stays in view: it is the branch's change now.
      if (scope === "uncommitted" && !outcome.state.uncommitted && outcome.state.baseBranch)
        onScope("branch");
    } catch (cause) {
      setCommit(null);
      setProblem({ tone: "danger", message: failed(cause, "Couldn't commit") });
      return;
    } finally {
      setBusy(null);
    }
    if (then === "commit") return;
    if ((await push()) && then === "pull-request") setCreating(pullRequestDraft(message));
  };

  const createPullRequest = async (title: string, body: string, draft: boolean) => {
    setBusy("pull-request");
    setProblem(null);
    try {
      const outcome = await review.run({
        kind: "create-pull-request",
        title,
        ...(body.trim() ? { body } : {}),
        ...(draft ? { draft } : {}),
        // The branch the dialog names, not whichever GitHub would pick.
        ...(state?.baseBranch ? { base: state.baseBranch } : {}),
      });
      setCreating(null);
      if (outcome.status === "pull-request-created") onPullRequestCreated(outcome);
      else if (outcome.status === "signed-out")
        setProblem({ tone: "warning", message: outcome.message });
      else if ("message" in outcome)
        setProblem({
          tone: "danger",
          message: `Couldn't create the pull request: ${outcome.message}`,
        });
    } catch (cause) {
      setCreating(null);
      setProblem({ tone: "danger", message: failed(cause, "Couldn't create the pull request") });
    } finally {
      setBusy(null);
    }
  };

  const send = async (text: string, after?: () => void) => {
    setBusy("send");
    setUnsent(null);
    try {
      await onSend(text);
      after?.();
    } catch (cause) {
      setUnsent(failed(cause, "Couldn't send to the chat"));
    } finally {
      setBusy(null);
    }
  };

  // Only what was sent is cleared: a comment added while sending is still a draft.
  const latest = useRef(comments);
  useEffect(() => {
    latest.current = comments;
  }, [comments]);
  const sendComments = () => {
    const sent = new Set(comments.map((comment) => comment.id));
    return send(commentsMessage(comments), () =>
      onComments(latest.current.filter((comment) => !sent.has(comment.id))),
    );
  };

  const act = () => {
    if (step.kind === "commit") setCommit("commit");
    else if (step.kind === "push") void push();
    else if (step.kind === "create-pull-request") setCreating({ title: subject, body: "" });
    else if (step.kind === "pull-request") onOpenPullRequest();
  };

  // While comments wait, sending them is the one primary button and the step is quieter.
  const variant = drafting ? "secondary" : "default";
  const working = busy === "commit" || busy === "push" || busy === "pull-request";
  const stepButton = (size: "md" | "xl") =>
    step.kind === "commit" ? (
      <SplitButton variant={variant} size={size} className={size === "xl" ? "w-full" : undefined}>
        <SplitButtonAction
          className={size === "xl" ? "flex-1" : undefined}
          disabled={working}
          onClick={act}
        >
          {busy === "commit" && <LoaderCircle className="animate-spin" />}
          Commit
        </SplitButtonAction>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SplitButtonMenu aria-label="More ways to commit" disabled={working}>
              <ChevronDown />
            </SplitButtonMenu>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-64">
            <DropdownMenuItem onSelect={() => setCommit("commit")}>Commit</DropdownMenuItem>
            <DropdownMenuItem disabled={!state?.remote} onSelect={() => setCommit("push")}>
              Commit and push
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={!state?.remote || !state.gitHub}
              onSelect={() => setCommit("pull-request")}
            >
              Commit, push and create pull request
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SplitButton>
    ) : (
      <Button
        variant={step.kind === "pull-request" ? "secondary" : variant}
        size={size}
        className={size === "xl" ? "w-full" : undefined}
        disabled={step.kind === "off" || working}
        onClick={act}
      >
        {working ? (
          <LoaderCircle className="animate-spin" />
        ) : (
          step.kind === "pull-request" && <GitPullRequest />
        )}
        {stepLabel(step)}
      </Button>
    );

  const repository = review.phase === "ready" || review.phase === "loading";
  const scopes: { value: GitReviewScope; label: ReactNode }[] = [
    { value: "last-turn", label: "Last turn" },
    {
      value: "uncommitted",
      label: (
        <>
          Uncommitted{" "}
          {state && (
            <span className="tabular-nums">
              {state.uncommitted >= MAX_REVIEW_FILES
                ? `${MAX_REVIEW_FILES.toLocaleString("en-US")}+`
                : state.uncommitted}
            </span>
          )}
        </>
      ),
    },
    { value: "branch", label: "Branch" },
  ];

  const editor = writing && (
    <CommentForm
      key={`${writing.path}:${lineNumber(writing.line)}`}
      onCancel={() => setWriting(null)}
      onAdd={(text) => {
        onComments([
          ...comments,
          {
            id: crypto.randomUUID(),
            path: writing.path,
            line: lineNumber(writing.line),
            quote: writing.line.text,
            text,
          },
        ]);
        setWriting(null);
      }}
    />
  );

  return (
    <SidePanel
      label="Changes"
      className="changes-panel min-h-0 min-w-0 bg-background"
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.defaultPrevented) {
          event.stopPropagation();
          if (writing) setWriting(null);
          else onClose();
        }
      }}
      header={
        <>
          <SidePanelTitle icon={<FileDiffIcon />} detail={state?.branch ?? undefined}>
            Changes
          </SidePanelTitle>
          {repository && !compact && (
            // Quieter beside Send to chat, and still pressable: say what pressing it leaves.
            <SidebarTooltip
              place="title-bar"
              content={drafting && step.kind !== "off" ? "Comments stay as drafts" : null}
            >
              {stepButton("md")}
            </SidebarTooltip>
          )}
          {repository && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <PaneHeaderButton aria-label="More actions for changes">
                  <Ellipsis />
                </PaneHeaderButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={review.refresh}>Refresh</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <SidePanelClose label="Close changes" keys="Esc" onClick={onClose} />
        </>
      }
    >
      {review.phase === "no-repository" ? (
        <EmptyState
          icon={<GitBranch />}
          title="Not a Git repository"
          description="Changes shows what Git reports for this project."
        />
      ) : review.phase === "unsupported" ? (
        <EmptyState
          icon={<FileDiffIcon />}
          title="Update this machine"
          description="Its Concors is too old to show changes."
        />
      ) : review.phase === "offline" ? (
        <EmptyState
          icon={<FileDiffIcon />}
          title="Machine is away"
          description="Changes show when it reconnects."
        />
      ) : (
        <>
          <div className="flex shrink-0 flex-wrap items-center gap-ds-2 px-ds-3 pt-ds-1 pb-ds-2">
            <div className="max-w-full min-w-0 overflow-x-auto">
              <SegmentedControl
                className="w-max"
                aria-label="Which changes"
                options={scopes}
                value={scope}
                onValueChange={onScope}
              />
            </div>
            {files.length > 0 && (
              <span className="ml-auto shrink-0 text-xs tabular-nums">
                <span className="text-status-success">+{additions}</span>{" "}
                <span className="text-status-danger">−{deletions}</span>
              </span>
            )}
          </div>
          <div
            tabIndex={-1}
            data-changes-scroll=""
            className="changes-list flex min-h-0 flex-1 flex-col gap-ds-2 overflow-y-auto px-ds-3 pb-ds-3 outline-none"
          >
            {review.error && (
              <Notice
                tone="danger"
                action={
                  <Button variant="secondary" size="sm" onClick={review.refresh}>
                    Retry
                  </Button>
                }
              >
                Couldn't read changes
              </Notice>
            )}
            {(state?.conflicted || state?.operation) && (
              <Notice
                tone="warning"
                action={
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={busy === "send"}
                    onClick={() =>
                      void send(
                        state.operation
                          ? `Finish the ${state.operation} in this folder and resolve its conflicts.`
                          : "Resolve the conflicts in this folder.",
                      )
                    }
                  >
                    Resolve in chat
                  </Button>
                }
              >
                {state.conflicted ? "Files conflict" : `A ${state.operation} is not finished`}
              </Notice>
            )}
            {/* An earlier failure is not the news while a merge or rebase waits. */}
            {problem && !state?.conflicted && !state?.operation && (
              <Notice
                tone={problem.tone}
                className="[overflow-wrap:anywhere]"
                action={
                  problem.toChat ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={busy === "send"}
                      onClick={() => {
                        const text = `${problem.message}\n\nFix this so the change can ship.`;
                        void send(text, () => setProblem(null));
                      }}
                    >
                      Send to chat
                    </Button>
                  ) : (
                    <Button variant="ghost" size="sm" onClick={() => setProblem(null)}>
                      Dismiss
                    </Button>
                  )
                }
              >
                {problem.message}
              </Notice>
            )}
            {review.phase === "loading" ? (
              <LoadingFiles />
            ) : files.length === 0 ? (
              scope === "last-turn" ? (
                <EmptyState
                  icon={<FileDiffIcon />}
                  title={review.noTurn ? "No turn yet" : "No changes in the last turn"}
                  action={
                    state && state.uncommitted > 0 ? (
                      <Button size="xl" onClick={() => onScope("uncommitted")}>
                        Show uncommitted
                      </Button>
                    ) : undefined
                  }
                />
              ) : (
                <EmptyState
                  icon={<FileDiffIcon />}
                  title={stagedOnly ? "Nothing to commit" : "No changes"}
                  description={
                    stagedOnly
                      ? "An edit staged in Git is not on disk. It stays staged."
                      : "What the agent edits shows here."
                  }
                />
              )
            ) : (
              <ul className="m-0 flex list-none flex-col gap-ds-2 p-0">
                {files.map((file, index) => (
                  <FileChanges
                    key={file.path}
                    file={file}
                    open={isOpen(file, index)}
                    onToggle={() =>
                      setToggled((current) => ({
                        ...current,
                        [file.path]: !isOpen(file, index),
                      }))
                    }
                    diff={
                      Object.hasOwn(review.diffs, file.path) ? review.diffs[file.path] : undefined
                    }
                    onLoad={review.loadDiff}
                    comments={comments.filter((comment) => comment.path === file.path)}
                    onRemoveComment={(id) =>
                      onComments(comments.filter((comment) => comment.id !== id))
                    }
                    writing={writing?.path === file.path ? writing.line : null}
                    onWrite={(line) => setWriting({ path: file.path, line })}
                    editor={compact ? null : editor}
                  />
                ))}
              </ul>
            )}
            {review.truncated && (
              <p className="px-ds-1 text-xs text-fg-secondary">
                Showing the first {files.length.toLocaleString("en-US")} files
              </p>
            )}
          </div>
          {(drafting || compact) && (
            // The Bots launcher floats over this corner of the page: end where it starts.
            <div className="changes-footer flex shrink-0 flex-col gap-ds-2 pr-[var(--bot-dock-gutter,var(--ds-space-3))] pb-ds-3 pl-ds-3">
              {unsent && (
                <Notice
                  tone="danger"
                  action={
                    <Button variant="secondary" size="sm" onClick={() => void sendComments()}>
                      Retry
                    </Button>
                  }
                >
                  {drafting ? "Couldn't send to the chat" : unsent}
                </Notice>
              )}
              {drafting ? (
                // Too narrow for one row, the buttons go under the count, not past the edge.
                <div className="flex flex-wrap items-center justify-end gap-ds-2">
                  {!compact && (
                    <span
                      className="mr-auto text-ui whitespace-nowrap text-fg-secondary"
                      role="status"
                    >
                      {comments.length} {comments.length === 1 ? "comment" : "comments"}
                    </span>
                  )}
                  <div className={cn("flex flex-wrap justify-end gap-ds-2", compact && "flex-1")}>
                    <Button
                      variant={compact ? "secondary" : "ghost"}
                      size={compact ? "xl" : "md"}
                      className={compact ? "shrink-0" : undefined}
                      onClick={() => onComments([])}
                    >
                      Discard
                    </Button>
                    <Button
                      size={compact ? "xl" : "md"}
                      className={compact ? "flex-1" : undefined}
                      disabled={busy === "send"}
                      onClick={() => void sendComments()}
                    >
                      {busy === "send" ? <LoaderCircle className="animate-spin" /> : <ArrowUp />}
                      {compact
                        ? `Send ${comments.length} ${comments.length === 1 ? "comment" : "comments"}`
                        : "Send to chat"}
                    </Button>
                  </div>
                </div>
              ) : null}
              {/* On a phone the next step stays under the comments, where it always is. */}
              {compact && stepButton("xl")}
            </div>
          )}
        </>
      )}
      {compact && (
        <Dialog open={!!writing} onOpenChange={(open) => !open && setWriting(null)}>
          <DialogContent aria-describedby={undefined}>
            <DialogHeader>
              <DialogTitle>
                Comment on {writing?.path.split("/").pop()} line{" "}
                {writing && lineNumber(writing.line)}
              </DialogTitle>
            </DialogHeader>
            {writing && (
              <pre className="overflow-x-auto rounded-ds-sm bg-fill-control px-ds-2 py-ds-1 font-mono text-xs">
                {writing.line.text || " "}
              </pre>
            )}
            {editor}
          </DialogContent>
        </Dialog>
      )}
      {commit && (
        <CommitDialog
          then={commit}
          // A cut list cannot say which files a commit takes, so it takes them all, by count.
          files={scope === "uncommitted" && !review.truncated ? files : null}
          count={state?.uncommitted ?? 0}
          subject={subject}
          onBaseBranch={!!state && (!state.branch || state.branch === state.baseBranch)}
          canPush={!!state?.remote}
          canCreatePullRequest={!!state?.remote && !!state.gitHub}
          busy={busy === "commit" || busy === "push"}
          onCancel={() => setCommit(null)}
          onCommit={(message, paths, branch, then) => void runCommit(message, paths, branch, then)}
        />
      )}
      {creating && state && (
        <PullRequestDialog
          branch={state.branch ?? ""}
          base={state.baseBranch}
          draft={creating}
          busy={busy === "pull-request"}
          onCancel={() => setCreating(null)}
          onCreate={(title, body, draft) => void createPullRequest(title, body, draft)}
        />
      )}
    </SidePanel>
  );
}

function LoadingFiles() {
  return (
    <div role="status" aria-label="Loading changes" className="flex flex-col gap-ds-2">
      {[0, 1].map((card) => (
        <div key={card} className="flex flex-col gap-ds-3 rounded-ds-md bg-surface p-ds-3">
          <Skeleton className="h-ds-3 w-2/5" />
          <Skeleton className="h-ds-3 w-4/5" />
          <Skeleton className="h-ds-3 w-3/5" />
        </div>
      ))}
    </div>
  );
}

function CommentForm({ onCancel, onAdd }: { onCancel: () => void; onAdd: (text: string) => void }) {
  const [text, setText] = useState("");
  const add = () => text.trim() && onAdd(text.trim());
  return (
    <form
      className="flex flex-col gap-ds-2"
      onSubmit={(event) => {
        event.preventDefault();
        add();
      }}
    >
      <Textarea
        autoFocus
        aria-label="Comment"
        placeholder="Tell the agent what to change"
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            add();
          }
        }}
      />
      <div className="flex justify-end gap-ds-2">
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" variant="secondary" disabled={!text.trim()}>
          Add comment
        </Button>
      </div>
    </form>
  );
}

function FileChanges({
  file,
  open,
  onToggle,
  diff,
  onLoad,
  comments,
  onRemoveComment,
  writing,
  onWrite,
  editor,
}: {
  file: GitReviewFile;
  open: boolean;
  onToggle: () => void;
  diff: FileDiff | undefined;
  onLoad: (path: string) => void;
  comments: readonly DraftComment[];
  onRemoveComment: (id: string) => void;
  writing: DiffLine | null;
  onWrite: (line: DiffLine) => void;
  /** The comment box, under the line it is about; null where a sheet holds it. */
  editor: ReactNode;
}) {
  useEffect(() => {
    if (open && !diff) onLoad(file.path);
  }, [open, diff, file.path, onLoad]);
  const slash = file.path.lastIndexOf("/");
  const name = file.path.slice(slash + 1);
  const folder = slash > 0 ? file.path.slice(0, slash) : "";
  const change = CHANGE[file.change];
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <li className="overflow-clip rounded-ds-md bg-surface" data-changed-file={file.path}>
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex w-full items-center gap-ds-2 px-ds-2 py-ds-2 text-left text-ui outline-none hover:bg-fill-hover focus-visible:ring-1 focus-visible:ring-focus focus-visible:ring-inset"
      >
        <Chevron aria-hidden="true" className="size-ds-icon-sm shrink-0 text-fg-secondary" />
        <FileTypeIcon path={file.path} className="size-ds-icon-md" />
        <span
          className={cn(
            "min-w-0 truncate font-medium",
            file.change === "deleted" && "line-through",
          )}
          title={file.from ? `${file.from} → ${file.path}` : file.path}
        >
          {name}
        </span>
        {folder && (
          <span className="min-w-0 flex-1 truncate text-xs text-fg-secondary">{folder}</span>
        )}
        <span className="ml-auto flex shrink-0 items-center gap-ds-2 text-xs tabular-nums">
          {comments.length > 0 && !open && (
            <span className="text-fg-secondary">
              {comments.length} {comments.length === 1 ? "comment" : "comments"}
            </span>
          )}
          {!file.binary && (
            <span>
              <span className="text-status-success">+{file.additions}</span>{" "}
              <span className="text-status-danger">−{file.deletions}</span>
            </span>
          )}
          <span className={cn("w-ds-3 text-center font-medium", change.tone)} title={change.label}>
            <span aria-hidden="true">{change.letter}</span>
            <span className="sr-only">{change.label}</span>
          </span>
        </span>
      </button>
      {open &&
        (file.binary || (diff?.status === "ready" && diff.binary) ? (
          <p className="px-ds-3 pb-ds-3 text-xs text-fg-secondary">Binary file</p>
        ) : !diff || diff.status === "loading" ? (
          <div
            className="flex flex-col gap-ds-2 px-ds-3 pb-ds-3"
            role="status"
            aria-label="Loading"
          >
            <Skeleton className="h-ds-3 w-4/5" />
            <Skeleton className="h-ds-3 w-3/5" />
          </div>
        ) : diff.status === "error" ? (
          <div className="px-ds-2 pb-ds-2">
            <Notice
              tone="danger"
              action={
                <Button variant="secondary" size="sm" onClick={() => onLoad(file.path)}>
                  Retry
                </Button>
              }
            >
              {diff.message}
            </Notice>
          </div>
        ) : (
          <>
            <DiffRows
              path={file.path}
              patch={diff.patch}
              comments={comments}
              onRemoveComment={onRemoveComment}
              writing={writing}
              onWrite={onWrite}
              editor={editor}
            />
            {diff.truncated && (
              <p className="px-ds-3 py-ds-2 text-xs text-fg-secondary">
                This file's changes are too long to show in full
              </p>
            )}
          </>
        ))}
    </li>
  );
}

const ROW = {
  hunk: "text-fg-secondary",
  context: "",
  added: "bg-status-success-bg",
  removed: "bg-status-danger-bg",
  conflict: "bg-status-warning-bg",
} as const;
const SIGN = { hunk: "", context: "", added: "+", removed: "−", conflict: "+" } as const;

function DiffRows({
  path,
  patch,
  comments,
  onRemoveComment,
  writing,
  onWrite,
  editor,
}: {
  path: string;
  patch: string;
  comments: readonly DraftComment[];
  onRemoveComment: (id: string) => void;
  writing: DiffLine | null;
  onWrite: (line: DiffLine) => void;
  editor: ReactNode;
}) {
  const compact = useContext(CompactLayoutContext);
  const lines = parseDiff(patch);
  if (!lines.length) return <EmptyState compact title="No lines changed" />;
  return (
    <div
      role="group"
      aria-label={`Changes to ${path}`}
      // A long line scrolls sideways on a desktop and wraps on a phone, where sideways is the tabs'.
      className={cn("font-mono text-xs leading-ds-5", !compact && "overflow-x-auto")}
    >
      <div className={compact ? undefined : "w-max min-w-full"}>
        {lines.map((line, index) => {
          const number = lineNumber(line);
          const here = comments.filter(
            (comment) =>
              line.kind !== "hunk" && comment.line === number && comment.quote === line.text,
          );
          const isWriting =
            !!writing &&
            writing.kind === line.kind &&
            lineNumber(writing) === number &&
            writing.text === line.text;
          const label = `Comment on line ${number}`;
          return (
            <div key={index}>
              <div
                className={cn(
                  "group/line flex",
                  ROW[line.kind],
                  compact && line.kind !== "hunk" && "cursor-pointer",
                )}
                onClick={compact && line.kind !== "hunk" ? () => onWrite(line) : undefined}
              >
                {line.kind === "hunk" ? (
                  <span className="truncate px-ds-3 py-ds-1">{line.text}</span>
                ) : (
                  <>
                    <span className="relative flex shrink-0 text-fg-tertiary select-none">
                      {!compact && (
                        <span className="w-ds-8 pr-ds-1 text-right tabular-nums">
                          {line.before}
                        </span>
                      )}
                      <span className="w-ds-8 pr-ds-1 text-right tabular-nums">
                        {compact ? number : line.after}
                      </span>
                      <button
                        type="button"
                        aria-label={label}
                        title={label}
                        onClick={(event) => {
                          event.stopPropagation();
                          onWrite(line);
                        }}
                        className={cn(
                          "absolute inset-y-0 left-0 flex w-ds-5 items-center justify-center rounded-ds-sm bg-action text-on-action opacity-0 outline-none focus-visible:opacity-100 focus-visible:ring-1 focus-visible:ring-focus",
                          !compact && "group-hover/line:opacity-100",
                          compact && "sr-only",
                        )}
                      >
                        <Plus className="size-ds-icon-xs" />
                      </button>
                    </span>
                    <span aria-hidden="true" className="w-ds-4 shrink-0 text-center select-none">
                      {SIGN[line.kind]}
                    </span>
                    <span
                      className={cn(
                        "min-w-0 flex-1 pr-ds-3",
                        compact ? "break-all whitespace-pre-wrap" : "whitespace-pre",
                      )}
                    >
                      {line.text || " "}
                    </span>
                  </>
                )}
              </div>
              {(here.length > 0 || isWriting) && (
                <div className="sticky left-0 flex flex-col gap-ds-2 p-ds-2 font-sans">
                  {here.map((comment) => (
                    <div
                      key={comment.id}
                      className="flex items-start gap-ds-2 rounded-ds-md bg-fill-control px-ds-3 py-ds-2 text-ui"
                    >
                      <span className="shrink-0 text-xs leading-ds-5 text-fg-secondary">Draft</span>
                      <p className="min-w-0 flex-1 [overflow-wrap:anywhere] whitespace-pre-wrap">
                        {comment.text}
                      </p>
                      <button
                        type="button"
                        aria-label="Remove comment"
                        onClick={() => onRemoveComment(comment.id)}
                        className="shrink-0 rounded p-1 text-fg-secondary outline-none hover:bg-fill-hover focus-visible:ring-1 focus-visible:ring-focus"
                      >
                        <X className="size-ds-icon-sm" />
                      </button>
                    </div>
                  ))}
                  {isWriting && editor}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
