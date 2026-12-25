import { EmptyState } from "@/components/ui/empty-state";
import { fieldBoxEdge } from "@/components/ui/field";
import { useState, type ReactNode } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  Bot,
  ChevronDown,
  CircleAlert,
  CircleCheck,
  CircleDot,
  CircleX,
  GitMerge,
  GitPullRequest,
  GitPullRequestClosed,
  GitPullRequestDraft,
  LoaderCircle,
} from "lucide-react";
import { cn } from "cn";
import type {
  PullRequestAutomation,
  PullRequestCheck,
  PullRequestDetail,
  PullRequestTimelineEntry,
  WorkspaceSnapshot,
} from "@concors/protocol";
import { AgentMarkdown } from "@/agents/markdown";
import { Button } from "@/components/ui/button";
import { Collapse } from "@/components/ui/collapse";
import { SwitchTrack } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Textarea } from "@/components/ui/textarea";
import { openExternal } from "@/tauri";
import { ProjectImage } from "@/workspace/project-image";
import { projectIconKey } from "@/workspace/project-icons";
import { useProjectIcons } from "@/workspace/use-project-icons";
import { CloseDialog, MergeDialog } from "./actions";
import {
  ageLabel,
  automationStatus,
  automationSwitches,
  mergeReadiness,
  reviewLabel,
  splitChecks,
} from "./labels";
import { usePullRequest } from "./use-pull-request";
import type { PullRequestTarget } from "./view";

/**
 * One pull request, managed without leaving Concors: its state and merge readiness, checks,
 * description and conversation, with Merge, Close and Comment. GitHub is one explicit button.
 */
export function PullRequestView({
  workspace,
  target,
  onBack,
  onChanged,
  onOpenChat,
}: {
  workspace: WorkspaceSnapshot | null;
  target: PullRequestTarget;
  onBack: () => void;
  /** A merge, close or comment changed what the list shows. */
  onChanged: () => void;
  /** Shows the chat working on this pull request's branch; without it the chat is only named. */
  onOpenChat?: ((sessionId: string) => void) | undefined;
}) {
  const { project, detail, error, loading, reload, run } = usePullRequest(workspace, target);
  const icons = useProjectIcons(workspace);
  const [dialog, setDialog] = useState<"merge" | "close" | null>(null);
  const [comment, setComment] = useState("");
  const [commenting, setCommenting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [switching, setSwitching] = useState<"fixChecks" | "mergeWhenReady" | null>(null);
  const automate = (which: "fixChecks" | "mergeWhenReady", on: boolean) => {
    setSwitching(which);
    setActionError(null);
    setNotice(null);
    void run({ kind: "automate", [which]: on })
      .then(({ detail: after }) => {
        // Turning the switch on can merge at once, when nothing was left to wait for.
        if (after.state === "merged") setNotice(`Merged into ${after.baseBranch}.`);
        if (after.state !== "open") onChanged();
      })
      .catch((cause: unknown) =>
        setActionError(cause instanceof Error ? cause.message : "Could not change this switch."),
      )
      .finally(() => setSwitching(null));
  };
  const icon = project && workspace && icons.get(projectIconKey(workspace.epoch, project));
  const submitComment = () => {
    const body = comment.trim();
    if (!body || commenting) return;
    setCommenting(true);
    setActionError(null);
    run({ kind: "comment", body })
      .then(() => {
        setComment("");
        onChanged();
      })
      .catch((cause: unknown) =>
        setActionError(cause instanceof Error ? cause.message : "Could not comment."),
      )
      .finally(() => setCommenting(false));
  };
  return (
    <div className="mx-auto flex min-h-full w-full max-w-ds-reading flex-col py-ds-gutter">
      <Button variant="ghost" onClick={onBack} className="-ml-2 self-start">
        <ArrowLeft />
        Pull requests
      </Button>
      {!detail ? (
        <div className="my-16 flex flex-col items-center gap-3 text-center text-ui">
          {error ? (
            <>
              <p role="alert" className="text-status-danger">
                {error}
              </p>
              <Button variant="outline" disabled={loading} onClick={reload}>
                Try again
              </Button>
            </>
          ) : (
            <p role="status" className="text-muted-foreground">
              {project ? "Loading pull request…" : "This project is no longer open."}
            </p>
          )}
        </div>
      ) : (
        <article aria-label={`Pull request #${detail.number}`} className="mt-3 min-w-0">
          <header>
            <p className="flex min-w-0 items-center gap-2 text-ui text-muted-foreground">
              {project && (
                <ProjectImage
                  key={icon?.source ?? "fallback"}
                  source={icon?.source ?? null}
                  isGit={icon?.isGit ?? false}
                  name={project.name}
                  size={16}
                />
              )}
              <span className="min-w-0 truncate">
                {detail.repository} #{detail.number}
              </span>
            </p>
            <div className="mt-ds-1 flex flex-col gap-ds-3 sm:flex-row sm:items-start sm:justify-between sm:gap-ds-6">
              <h2 className="min-w-0 text-xl font-semibold break-words">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      onClick={() => void openExternal(detail.url)}
                      className="group/title -mx-ds-2 max-w-[calc(100%+var(--ds-space-4))] rounded-ds-sm px-ds-2 text-left outline-none hover:bg-fill-hover focus-visible:ring-1 focus-visible:ring-focus"
                    >
                      {detail.title}
                      <span className="sr-only">, open on GitHub</span>
                      {/* After the last word, and never alone on a line of its own. */}
                      <span aria-hidden="true" className="whitespace-nowrap">
                        &nbsp;
                        <ArrowUpRight className="inline size-ds-icon-md align-baseline text-fg-secondary group-hover/title:text-fg-primary" />
                      </span>
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">Open on GitHub</TooltipContent>
                </Tooltip>
              </h2>
              {detail.state === "open" && (detail.canClose || detail.canMerge) && (
                <div className="flex shrink-0 items-center gap-ds-2">
                  {detail.canClose && (
                    <Button variant="outline" onClick={() => setDialog("close")}>
                      <GitPullRequestClosed />
                      Close
                    </Button>
                  )}
                  {/* Without write access there is nothing to press; the merge status says why. */}
                  {detail.canMerge && (
                    <Button
                      disabled={!mergeReadiness(detail).allowed || !detail.mergeMethods.length}
                      onClick={() => setDialog("merge")}
                    >
                      <GitMerge />
                      Merge
                    </Button>
                  )}
                </div>
              )}
            </div>
            <div className="mt-ds-3 flex flex-wrap items-center gap-ds-2 text-xs text-fg-secondary">
              <StateBadge detail={detail} />
              <Branch>{detail.headBranch}</Branch>
              into
              <Branch>{detail.baseBranch}</Branch>
            </div>
            <p className="mt-ds-2 flex flex-wrap gap-x-ds-3 gap-y-ds-1 text-xs text-fg-secondary tabular-nums">
              <span className="text-fg-primary">{detail.author ?? "Someone"}</span>
              <span>
                {detail.commits} commit{detail.commits === 1 ? "" : "s"}
              </span>
              <span>
                {detail.changedFiles} file{detail.changedFiles === 1 ? "" : "s"}
              </span>
              <span>
                <span className="text-status-success">+{detail.additions}</span>{" "}
                <span className="text-status-danger">−{detail.deletions}</span>
              </span>
              <span>Updated {ageLabel(detail.updatedAt)}</span>
              {detail.automation?.chat && (
                <ChatLink chat={detail.automation.chat} onOpen={onOpenChat} />
              )}
            </p>
            {detail.labels.length > 0 && (
              <ul aria-label="Labels" className="mt-ds-3 flex flex-wrap gap-ds-2">
                {detail.labels.map((label) => (
                  <li
                    key={label.name}
                    className="flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs"
                  >
                    <span
                      className="size-2 rounded-full"
                      style={{ backgroundColor: `#${label.color}` }}
                      aria-hidden="true"
                    />
                    {label.name}
                  </li>
                ))}
              </ul>
            )}
          </header>
          {notice && (
            <p role="status" className="mt-4 text-ui text-muted-foreground">
              {notice}
            </p>
          )}
          {actionError && (
            <p role="alert" className="mt-4 text-ui text-status-danger">
              {actionError}
            </p>
          )}
          {detail.state === "open" && (
            <MergeStatus
              detail={detail}
              switching={switching}
              onAutomate={automate}
              onOpenChat={onOpenChat}
            />
          )}
          <section aria-label="Description" className="mt-ds-6 rounded-ds-lg bg-surface-raised">
            <h3 className="px-ds-4 py-ds-3 text-ui font-normal text-fg-secondary">
              <span className="font-medium text-fg-primary">{detail.author ?? "Someone"}</span>{" "}
              opened this {ageLabel(detail.createdAt)}
            </h3>
            <div className="pull-request-text px-ds-4 pb-ds-4 text-ui">
              {detail.body ? (
                <AgentMarkdown>{detail.body}</AgentMarkdown>
              ) : (
                <EmptyState compact title="No description" inset="flush" />
              )}
              {detail.bodyTruncated && <Truncated />}
            </div>
          </section>
          <section aria-label="Conversation" className="mt-6">
            <h3 className="text-ui font-medium">
              Conversation
              {detail.commentCount > 0 && (
                <span className="ml-2 text-xs font-normal text-muted-foreground tabular-nums">
                  {detail.commentCount} comment{detail.commentCount === 1 ? "" : "s"}
                </span>
              )}
            </h3>
            {detail.timeline.length ? (
              <ol className="mt-3 space-y-3">
                {detail.timeline.map((entry) => (
                  <TimelineEntry key={entry.id} entry={entry} />
                ))}
              </ol>
            ) : (
              <EmptyState compact title="No comments yet" inset="flush" />
            )}
            <div className={cn(fieldBoxEdge, "mt-4 rounded-ds-sm p-3")}>
              <Textarea
                aria-label="Comment"
                placeholder="Leave a comment"
                value={comment}
                disabled={commenting}
                onChange={(event) => setComment(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                    event.preventDefault();
                    submitComment();
                  }
                }}
                className="min-h-20 border-0 bg-transparent p-1 disabled:opacity-100"
              />
              <div className="mt-2 flex justify-end">
                <Button disabled={!comment.trim() || commenting} onClick={submitComment}>
                  {commenting ? "Commenting…" : "Comment"}
                </Button>
              </div>
            </div>
          </section>
          <MergeDialog
            key={`merge-${detail.headSha}`}
            number={detail.number}
            detail={detail}
            open={dialog === "merge"}
            onOpenChange={(open) => setDialog(open ? "merge" : null)}
            onMerge={async (method, expectedHeadSha) => {
              setActionError(null);
              await run({ kind: "merge", method, expectedHeadSha });
              setNotice(`Merged into ${detail.baseBranch}.`);
              onChanged();
            }}
          />
          <CloseDialog
            key={`close-${dialog === "close"}`}
            number={detail.number}
            open={dialog === "close"}
            initialComment={comment}
            onOpenChange={(open) => setDialog(open ? "close" : null)}
            onClose={async (closing) => {
              setActionError(null);
              await run({ kind: "close", ...(closing ? { comment: closing } : {}) });
              setComment("");
              setNotice("Closed without merging.");
              onChanged();
            }}
          />
        </article>
      )}
    </div>
  );
}

function Branch({ children }: { children: ReactNode }) {
  return (
    <code className="min-w-0 truncate rounded-ds-sm bg-fill-control px-ds-2 py-0.5 font-mono text-xs text-fg-primary">
      {children}
    </code>
  );
}

function StateBadge({ detail }: { detail: PullRequestDetail }) {
  const [label, Icon, tone] =
    detail.state === "merged"
      ? (["Merged", GitMerge, "bg-status-success-bg text-status-success"] as const)
      : detail.state === "closed"
        ? (["Closed", GitPullRequestClosed, "bg-status-danger-bg text-status-danger"] as const)
        : detail.draft
          ? (["Draft", GitPullRequestDraft, "bg-fill-control text-fg-secondary"] as const)
          : (["Open", GitPullRequest, "bg-status-info-bg text-status-info"] as const);
  return (
    <span
      data-pull-request-state={detail.state}
      className={cn(
        "inline-flex items-center gap-ds-1 rounded-ds-pill px-ds-2 py-0.5 text-xs font-medium",
        tone,
      )}
    >
      <Icon className="size-3.5" aria-hidden="true" />
      {label}
    </span>
  );
}

const checkIcon = {
  passing: [CircleCheck, "text-status-success"],
  failing: [CircleX, "text-status-danger"],
  pending: [CircleDot, "text-status-warning"],
  skipped: [CircleDot, "text-muted-foreground"],
} as const;

/** The chat working on the pull request's branch, beside the other facts about it. */
function ChatLink({
  chat,
  onOpen,
}: {
  chat: NonNullable<PullRequestAutomation["chat"]>;
  onOpen?: ((sessionId: string) => void) | undefined;
}) {
  const content = (
    <>
      <Bot aria-hidden="true" className="size-ds-icon-sm shrink-0" />
      <span className="truncate">{chat.name}</span>
    </>
  );
  const shape =
    "inline-flex max-w-full min-w-0 items-center gap-ds-1 rounded-ds-pill bg-fill-control px-ds-2 text-fg-primary";
  if (!onOpen)
    return (
      <span className={shape} title={chat.name}>
        {content}
      </span>
    );
  return (
    <button
      type="button"
      title={chat.name}
      onClick={() => onOpen(chat.sessionId)}
      className={cn(
        shape,
        "outline-none hover:bg-fill-hover focus-visible:ring-1 focus-visible:ring-focus",
      )}
    >
      {content}
      <span className="sr-only">, open chat</span>
    </button>
  );
}

export function MergeStatus({
  detail,
  switching,
  onAutomate,
  onOpenChat,
}: {
  detail: PullRequestDetail;
  switching: "fixChecks" | "mergeWhenReady" | null;
  onAutomate: (which: "fixChecks" | "mergeWhenReady", on: boolean) => void;
  onOpenChat?: ((sessionId: string) => void) | undefined;
}) {
  const automation = detail.automation;
  const readiness = automationStatus(detail) ?? mergeReadiness(detail);
  const stopped = automation?.fixing?.state === "stopped" ? automation.chat : null;
  const [expanded, setExpanded] = useState(false);
  const Icon =
    readiness.tone === "ready"
      ? CircleCheck
      : readiness.tone === "pending"
        ? LoaderCircle
        : readiness.tone === "warning"
          ? CircleAlert
          : CircleX;
  const { failing, others, summary } = splitChecks(detail);
  return (
    <section
      aria-label="Merge status"
      className="mt-ds-6 overflow-hidden rounded-ds-lg bg-surface-raised text-ui"
    >
      <div className="flex items-start gap-ds-3 px-ds-4 py-ds-3">
        {/* Without write access nothing is wrong with the pull request, so no icon says there is. */}
        {detail.canMerge && (
          <Icon
            aria-hidden="true"
            className={cn(
              "mt-0.5 size-ds-icon-sm shrink-0",
              readiness.tone === "ready" && "text-status-success",
              readiness.tone === "pending" && "animate-spin text-fg-secondary",
              readiness.tone === "warning" && "text-status-warning",
              readiness.tone === "blocked" && "text-status-danger",
            )}
          />
        )}
        <div className="min-w-0 flex-1">
          <p className="font-medium">{readiness.title}</p>
          <p className="text-muted-foreground">{readiness.description}</p>
          {detail.review && !readiness.review && (
            <p className="mt-1 text-muted-foreground">{reviewLabel[detail.review]}</p>
          )}
        </div>
        {stopped && onOpenChat && (
          <Button variant="outline" size="sm" onClick={() => onOpenChat(stopped.sessionId)}>
            Open chat
          </Button>
        )}
      </div>
      {failing.length > 0 && (
        <ul aria-label="Failing checks" className="px-ds-1 pb-ds-1">
          {failing.map((check, index) => (
            <CheckRow key={`${check.name}-${index}`} check={check} />
          ))}
        </ul>
      )}
      {others.length > 0 && (
        <div className="px-ds-1 pb-ds-1">
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
            className={cn(checkRow, checkButton, "text-fg-secondary")}
          >
            <ChevronDown
              aria-hidden="true"
              className={cn(
                "size-ds-icon-sm shrink-0 transition-transform duration-(--ds-motion-duration-quick) ease-ds-move motion-reduce:transition-none",
                !expanded && "-rotate-90",
              )}
            />
            {summary}
          </button>
          <Collapse open={expanded}>
            <ul>
              {others.map((check, index) => (
                <CheckRow key={`${check.name}-${index}`} check={check} />
              ))}
            </ul>
          </Collapse>
        </div>
      )}
      {automation && (
        <div className="px-ds-1 pb-ds-1">
          <SwitchRow
            {...automationSwitches(automation).fixChecks}
            checked={automation.fixChecks}
            // Without a chat on the branch there is nobody to send them to.
            disabled={switching !== null || (!automation.fixChecks && !automation.chat)}
            onChange={(on) => onAutomate("fixChecks", on)}
          />
          {detail.canMerge && (
            <SwitchRow
              {...automationSwitches(automation).mergeWhenReady}
              checked={automation.mergeWhenReady}
              // It can always be turned off: a draft marked ready would otherwise merge unasked.
              disabled={
                switching !== null ||
                (!automation.mergeWhenReady && (detail.draft || !detail.mergeMethods.length))
              }
              onChange={(on) => onAutomate("mergeWhenReady", on)}
            />
          )}
          {automation.message && (
            <p role="status" className="px-ds-3 py-ds-2 text-fg-secondary">
              {automation.message}
            </p>
          )}
        </div>
      )}
    </section>
  );
}

/** The whole row is the switch, so it is as easy to hit on a phone as a check's row. */
function SwitchRow({
  label,
  description,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        checkRow,
        checkButton,
        "justify-between disabled:cursor-not-allowed disabled:opacity-(--ds-opacity-40) disabled:hover:bg-transparent",
      )}
    >
      {/* The label carries a chat's name, so it wraps rather than cutting off what the switch does. */}
      <span className="min-w-0 py-ds-2 break-words">
        {label}
        <span className="block text-xs text-fg-secondary">{description}</span>
      </span>
      <SwitchTrack checked={checked} />
    </button>
  );
}

const checkResult = {
  passing: "Passing",
  failing: "Failing",
  pending: "Running",
  skipped: "Skipped",
} as const;
const checkRow =
  "flex min-h-(--ds-size-row) w-full items-center gap-ds-3 rounded-ds-md px-ds-3 text-left";
const checkButton =
  "outline-none hover:bg-fill-hover focus-visible:ring-1 focus-visible:ring-focus pointer-coarse:min-h-(--ds-size-touch)";

/** A check, which opens its log when the machine says where that is. */
function CheckRow({ check }: { check: PullRequestCheck }) {
  const { url } = check;
  const [Icon, tone] = checkIcon[check.state];
  const content = (
    <>
      <Icon className={cn("size-ds-icon-sm shrink-0", tone)} aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate" title={check.name}>
        {check.name}
      </span>
      <span
        className={cn(
          "shrink-0 text-xs",
          check.state === "failing" ? "text-status-danger" : "text-fg-secondary",
        )}
      >
        {checkResult[check.state]}
      </span>
    </>
  );
  return (
    <li>
      {url ? (
        <button
          type="button"
          onClick={() => void openExternal(url)}
          className={cn(checkRow, checkButton)}
        >
          {content}
          <ArrowUpRight className="size-ds-icon-sm shrink-0 text-fg-secondary" aria-hidden="true" />
        </button>
      ) : (
        <div className={checkRow}>{content}</div>
      )}
    </li>
  );
}

const reviewTone = {
  approved: ["approved", "text-status-success"],
  "changes-requested": ["requested changes", "text-status-danger"],
  commented: ["reviewed", "text-muted-foreground"],
  dismissed: ["review was dismissed", "text-muted-foreground"],
} as const;

function TimelineEntry({ entry }: { entry: PullRequestTimelineEntry }) {
  const review = entry.review ? reviewTone[entry.review] : null;
  return (
    <li className="rounded-ds-lg bg-surface-raised text-ui">
      <p className="px-ds-4 py-ds-3 text-fg-secondary">
        <span className="font-medium text-fg-primary">{entry.author ?? "Someone"}</span>{" "}
        <span className={review?.[1]}>{review ? review[0] : "commented"}</span>{" "}
        {ageLabel(entry.createdAt)}
      </p>
      {entry.body && (
        <div className="pull-request-text px-ds-4 pb-ds-4">
          <AgentMarkdown>{entry.body}</AgentMarkdown>
          {entry.truncated && <Truncated />}
        </div>
      )}
    </li>
  );
}

function Truncated() {
  return (
    <p className="mt-2 text-xs text-muted-foreground">
      This is long, so only the beginning is shown. The rest is on GitHub.
    </p>
  );
}
