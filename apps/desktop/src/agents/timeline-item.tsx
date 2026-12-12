import { PickLine } from "@/supervisor/pick-line";
import { useSupervisorTint } from "@/supervisor/own-bubble";
import { answerParts } from "@/supervisor/pick-text";
import { copyChips, mentionSegments, splitSupervisorReferences } from "@/supervisor/reference-text";
import { MentionChip } from "@/supervisor/mention-menu";
import { failureWords } from "./failure-words";
import { ApprovalAction, QuickApproval, WatchedApproval } from "@/supervisor/quick-approval";
import { TryAgain } from "@/supervisor/try-again";
import { quickChoices } from "@/supervisor/quick-choices";
import {
  pendingNotice,
  pendingWord,
  queuedWords,
  type PendingNotice,
} from "@/supervisor/pending-notice";
import { useAgents } from "@/agents/context";
import { chatDot } from "@/agents/agent-status";
import { approvalParts } from "@/agents/approval-summary";
import { overviewRows, pendingNeeds } from "@/supervisor/overview-model";
import { GroupIcon } from "@/supervisor/overview-card";
import { NeedsYouCount } from "@/supervisor/nav";
import { OverviewReview } from "@/supervisor/overview-review";
import { requestWords } from "@/supervisor/plain-status";
import { DiffLines } from "@/agents/pending-input";
import { shortPaths } from "@/supervisor/card-path";
import { answeredNotice, answeredSummary, type AnsweredNotice } from "@/supervisor/answered-notice";
import {
  earlierChats,
  earlierResults,
  finishedNotice,
  finishedWord,
  imagesLine,
  quoteImages,
  quotePreview,
  trimClampEnd,
  type FinishedNotice,
} from "@/supervisor/finished-notice";
import {
  pausedNotice,
  pausedWords,
  queueNeedsReview,
  waitingWords,
  type PausedNotice,
} from "@/supervisor/paused-notice";
import { Button } from "@/components/ui/button";
import { SupervisorReferences, type SupervisorReference } from "@/supervisor/reference-context";
import { SessionLinkContext } from "@/supervisor/session-link";
import { OpenOverviewContext } from "@/supervisor/open-overview";
import {
  cardChats,
  cardWorkspace,
  LatestAnswerContext,
  NeedsYouOrderContext,
  ReviewChatContext,
} from "@/supervisor/chat-cards";
import { CompactLayoutContext } from "@/components/compact-layout";
import { SidebarDot } from "@/workspace/sidebar-tabs";
import { SupervisorMark } from "@/supervisor/supervisor-look";
import { useSupervisorName } from "@/supervisor/supervisor-identity";
import { samePlace, SupervisorBubblesContext, type BubblePlace } from "./bubbles";
import { cn } from "cn";
import { ProviderIcon } from "./provider-icon";
import { MessageAttachments } from "./attachment-preview";
import {
  createContext,
  memo,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  type ReactNode,
  type RefObject,
} from "react";
import { FileLinkContext } from "@/files/context";
import { formatDuration } from "./duration";
import { extractToolCallFilePath } from "./paseo/extract-tool-call-file-path";
import { useState } from "react";
import { ChevronRight, FileCode, GitFork, Terminal, Wrench, XCircle } from "lucide-react";
import { AgentMarkdown, CopyButton } from "./markdown";
import { PlanProgress } from "./plan-progress";
import { SubAgentCard } from "./sub-agent-card";
import { BrailleSpinner } from "./activity";
import { Collapse } from "./collapse";
import { OverlayScroll } from "./overlay-scrollbar";
import { Brain, Eye, Globe, Search, Pencil } from "lucide-react";
import { resolveToolCallIconName } from "./paseo/tool-call-icon-name";
import {
  SUPERVISOR_LEFT_TITLE,
  SUPERVISOR_FINISHED_TITLE,
  SUPERVISOR_RESULT_TITLE,
  SUPERVISOR_STATUS_TITLE,
  SupervisorLeftSchema,
  SupervisorStatusSchema,
  type AgentInfo,
  type AgentItem,
  type AgentPending,
  type SupervisorStatusItem,
} from "@concors/protocol";
import { buildToolCallDisplayModel } from "./paseo/tool-call-display";
import type { ToolCallDetail } from "./paseo/agent-types";
import { hasMeaningfulToolCallDetail } from "./paseo/tool-call-detail-state";
import { thinkingExpandable, thinkingPreview, thinkingText } from "./thinking";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import type { TimelineEntry } from "./thinking";
import { LIVE_VERBS } from "./turn-status";
import { promptSourceLabel } from "./prompt-source";
import {
  commandSummary,
  controlStep,
  toolDisplayName,
  toolSummary,
  type NameOf,
} from "./tool-label";
import { useShortPath } from "./short-path";
import { ShellCommand } from "./shell-command";
import { sameRow } from "./stable-rows";
import {
  DECLINED,
  diffStat,
  exitCode,
  firstErrorLine,
  shellOutput,
  stepKind,
  stepTarget,
  type StepKind,
} from "./step-groups";

/** Memoized by value: a streamed delta re-renders one row instead of re-parsing every message's
 * Markdown while the user scrolls, though the timeline rebuilds every row object it passes. */
export const TimelineItem = memo(
  TimelineItemRow,
  (before, next) =>
    sameRow(before.item, next.item) &&
    before.workedFor === next.workedFor &&
    before.live === next.live &&
    before.animate === next.animate &&
    before.final === next.final &&
    before.onFork === next.onFork &&
    before.forkDisabled === next.forkDisabled &&
    samePlace(before.bubble, next.bubble),
);
function TimelineItemRow({
  item,
  workedFor,
  live,
  animate = true,
  final = true,
  onFork,
  forkDisabled = false,
  bubble,
}: {
  item: TimelineEntry;
  workedFor?: string | undefined;
  /** Whether the item's turn is still in progress; a finished turn has nothing left running. */
  live: boolean;
  animate?: boolean;
  /**
   * Whether this is the reply a turn ends with. Only that one gets Copy; the progress lines an
   * agent writes on the way ("Now checking…") are not worth copying, and a button under each
   * crowded the chat.
   */
  final?: boolean;
  /** Set on a turn's last reply when the chat can be forked from there. */
  onFork?: ((turnId: string) => void) | undefined;
  /** The fork button stays in place but can't be used, as during a quick workspace save. */
  forkDisabled?: boolean;
  /** In the Supervisor's chat, one of its messages: drawn as a bubble in its group. */
  bubble?: BubblePlace | undefined;
}) {
  const [open, setOpen] = useState(false);
  // A tool card's summary line, to tell when its command is cut off (set only for a tool card).
  const summary = useRef<HTMLSpanElement>(null);
  const cut = useCutOff(summary, open);
  const nameOf = useNameOf();
  const data = item.presentation;
  const bubbles = useContext(SupervisorBubblesContext);
  const compact = useContext(CompactLayoutContext);
  const tint = useSupervisorTint();
  const running = live && item.status === "running";
  const animated = running && animate;
  if (item.quiet) return <StepRow item={item} live={live} animate={animate} />;
  if (item.group)
    return <ToolGroup first={item} items={item.group} live={live} animate={animate} />;
  if (item.kind === "user" || item.kind === "assistant") {
    const message = item.kind === "user" ? splitSupervisorReferences(item.text) : null;
    // A turn under a second has no time worth showing; the activity row drops "0s" the same way.
    const worked = workedFor === "0s" ? undefined : workedFor;
    const actions = item.kind === "assistant" && !running && (final || onFork || worked) && (
      <div className="mt-2 flex items-center gap-2">
        {final && <CopyButton text={item.text} />}
        {onFork && (
          <SidebarTooltip place="above" content="Fork from here">
            <button
              type="button"
              aria-label="Fork from here"
              disabled={forkDisabled}
              className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
              onClick={() => onFork(item.turnId)}
            >
              <GitFork className="size-3.5" />
            </button>
          </SidebarTooltip>
        )}
        {worked && <span className="text-xs text-muted-foreground">Worked for {worked}</span>}
      </div>
    );
    if (item.kind === "assistant" && bubble)
      return (
        <SupervisorBubble place={bubble} footer={actions}>
          <article className="py-1">
            <div className="chat-markdown break-words">
              <AgentMarkdown item={item}>{item.text}</AgentMarkdown>
            </div>
          </article>
        </SupervisorBubble>
      );
    return (
      <article
        className={
          item.kind === "user"
            ? cn(
                "mobile-user-bubble ml-auto rounded-2xl px-4 py-3",
                // Among the Supervisor's bubbles, it hugs its words, as narrow as they allow, with
                // the smallest radius at the foot of the person's side, tinted with the
                // Supervisor's colour.
                !bubbles
                  ? "max-w-[90%] bg-raised-fill"
                  : compact
                    ? "w-fit max-w-[80%] rounded-br-xs bg-own-bubble"
                    : "w-fit max-w-[70%] rounded-br-xs bg-own-bubble",
              )
            : "py-1"
        }
        style={item.kind === "user" && bubbles ? tint : undefined}
        data-own-bubble={item.kind === "user" && bubbles ? "" : undefined}
      >
        {promptSourceLabel(item) && (
          <p className="mb-1 text-xs text-muted-foreground">{promptSourceLabel(item)}</p>
        )}
        {item.kind === "user" && <MessageAttachments item={item} className="mb-2" />}
        <div className="chat-markdown break-words">
          {item.kind === "user" ? (
            <p className="whitespace-pre-wrap" onCopy={copyChips}>
              {/* A mention is a chip (see `MentionChip`). A screen reader hears "mention" and the
                  name; a copy reads "@Name" as written. The IDs travel with the message. */}
              {mentionSegments(message?.text ?? "", message?.references ?? []).map(
                (part, index) => {
                  const reference =
                    part.mention &&
                    message?.references.find((ref) => `@${ref.label}` === part.text);
                  return reference ? (
                    <MentionChip
                      key={index}
                      data-mention={reference.label}
                      // A long name is cut with an ellipsis; its whole name is its tooltip.
                      title={reference.label}
                      reference={reference}
                      className="before:sr-only before:content-['mention,_']"
                    >
                      <span aria-hidden="true" className="sr-only">
                        @
                      </span>
                      {reference.label}
                    </MentionChip>
                  ) : (
                    part.text
                  );
                },
              )}
            </p>
          ) : (
            <AgentMarkdown item={item}>{item.text}</AgentMarkdown>
          )}
        </div>
        {actions}
      </article>
    );
  }
  if (data?.type === "plan" || item.kind === "plan") return <PlanProgress item={item} />;
  if (data?.type === "thinking")
    return <Thinking item={item} running={running} animate={animate} />;
  if (data?.type === "sub_agent") return <SubAgentCard item={item} running={running} />;
  if (item.answered)
    return (
      <NoticeFold
        label="Answered requests"
        summary={answeredSummary(item.answered)}
        items={item.answered}
      />
    );
  if (item.earlierResults)
    return (
      <NoticeFold
        label="Earlier results"
        summary={earlierResults(item.earlierResults.length)}
        items={item.earlierResults}
        named
      />
    );
  // A lone update row in the Supervisor's chat is drawn as the rows in its folds are: a line, with no
  // answers of its own.
  if (item.lone)
    return (
      <div data-lone-result="">
        <FoldedNotices value>
          <SupervisorNotice item={item} />
        </FoldedNotices>
      </div>
    );
  if (item.kind === "system" && item.origin)
    return bubble ? (
      <SupervisorBubble place={bubble}>
        <SupervisorNotice item={item} />
      </SupervisorBubble>
    ) : (
      <SupervisorNotice item={item} />
    );
  if (item.kind === "system") {
    const worked =
      item.id === `turn:${item.turnId}` && item.status === "completed" && /^\d+s$/.test(item.text)
        ? formatDuration(Number(item.text.slice(0, -1)))
        : null;
    // A turn under a second has no time worth a line; the reply footer drops "0s" the same way.
    if (worked === "0s") return null;
    // A stopped turn with no activity row to say so says only that: its seconds are not a result.
    const stopped = item.id === `turn:${item.turnId}` && item.status === "interrupted";
    return (
      <article
        className={cn(
          "flex items-center gap-2 text-muted-foreground",
          bubbles ? "text-xs" : "text-sm",
        )}
      >
        <span className="min-w-0 break-words whitespace-pre-wrap">
          {worked
            ? `Worked for ${worked}`
            : stopped
              ? item.title
              : `${item.title}${item.text ? `: ${item.text}` : ""}`}
        </span>
      </article>
    );
  }
  const detail = toolDetail(item);
  const display = buildToolCallDisplayModel({
    name: toolDisplayName(item.title),
    status:
      item.status === "interrupted"
        ? "canceled"
        : item.status === "running" && !running
          ? "completed"
          : item.status,
    error: item.status === "failed" ? item.detail : null,
    detail,
  });
  const iconName = resolveToolCallIconName(item.title, detail);
  const Icon =
    data?.type === "search"
      ? Search
      : iconName === "eye"
        ? Eye
        : iconName === "pencil"
          ? Pencil
          : iconName === "globe"
            ? Globe
            : data?.type === "shell"
              ? Terminal
              : data?.type === "files"
                ? FileCode
                : Wrench;
  const hasDetails = hasMeaningfulToolCallDetail(detail);
  return (
    <article
      data-tool-status={item.status}
      aria-busy={running}
      className="overflow-hidden rounded-xl border border-transparent bg-muted/50"
      aria-label="Tool call"
    >
      <button
        type="button"
        disabled={!hasDetails}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left"
      >
        {animated ? (
          <BrailleSpinner />
        ) : item.status === "failed" ? (
          <XCircle className="size-4 shrink-0 text-destructive" />
        ) : (
          <Icon className="size-4 shrink-0 text-muted-foreground" />
        )}
        <span className={`shrink-0 text-sm font-medium ${animated ? "agent-shimmer" : ""}`}>
          {display.displayName}
        </span>
        <span
          ref={summary}
          className={`min-w-0 flex-1 truncate text-sm text-muted-foreground ${animated ? "agent-shimmer" : ""}`}
        >
          {detail.type === "shell"
            ? commandSummary(detail.command)
            : (display.summary ?? toolSummary(item, nameOf))}
        </span>
        {item.status === "failed" || item.status === "interrupted" ? (
          <span className="text-xs text-muted-foreground">{item.status}</span>
        ) : null}
        {hasDetails && (
          <ChevronRight
            className={`size-3 shrink-0 transition-transform ${open ? "rotate-90" : ""}`}
          />
        )}
      </button>
      {open && (
        <StepDetails
          item={item}
          running={running}
          shown={detail.type === "shell" ? commandSummary(detail.command) : null}
          cut={cut}
          className="border-t"
        />
      )}
    </article>
  );
}

/**
 * Names for the IDs in Supervisor's own tool calls: its mention list, which holds the chats and
 * workspaces on this machine. Outside Supervisor the list is empty and nothing resolves.
 */
function useNameOf(): NameOf {
  const references = useContext(SupervisorReferences);
  return useMemo(() => {
    const names = new Map(references.map((reference) => [reference.id, reference.label]));
    return (id) => names.get(id);
  }, [references]);
}

/** What a tool call ran on, in the shape the shared display helpers read. */
function toolDetail(item: AgentItem): ToolCallDetail {
  const data = item.presentation;
  if (data?.type === "shell")
    return { type: "shell", command: data.command ?? item.text, output: item.detail };
  if (data?.type === "files")
    return data.fileOperation === "read"
      ? { type: "read", filePath: data.files?.[0]?.path ?? item.text, content: item.detail }
      : { type: "edit", filePath: data.files?.[0]?.path ?? "Files", unifiedDiff: item.detail };
  if (data?.type === "search") return { type: "search", query: item.text };
  return { type: "unknown", input: item.text, output: item.detail };
}

/**
 * Whether a one-line element's text is cut off with an ellipsis, checked while `active` (a step's
 * details are open) and again whenever the element is resized.
 */
function useCutOff(ref: RefObject<HTMLElement | null>, active: boolean): boolean {
  const [cut, setCut] = useState(false);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!active || !element) return;
    const check = () => setCut(element.scrollWidth > element.clientWidth);
    check();
    const observer = new ResizeObserver(check);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, active]);
  return cut;
}

/**
 * A step's opened details in a panel that hugs them, with one copy button floating in its top
 * corner, shown on hover or focus like the app's other row actions. When the step's line did not
 * show its whole command (cut off at the edge, its `cd` dropped, or only its first line), the
 * command leads the panel.
 */
function StepDetails({
  item,
  running,
  shown,
  cut,
  className,
}: {
  item: AgentItem;
  running: boolean;
  /**
   * The command already quoted in the row, or null for other tools. Pass an empty
   * string to repeat the command in full in the output panel.
   */
  shown: string | null;
  /** Whether the step's line is cut off with an ellipsis. */
  cut: boolean;
  /** The panel's frame: a border all round in a list of steps, or above it under a card. */
  className: string;
}) {
  const data = item.presentation;
  const command = (data?.command ?? item.text).trim();
  const diff =
    data?.type === "files" && data.fileOperation !== "read"
      ? (data.files ?? []).map((file) => file.diff).filter(Boolean)
      : [];
  return (
    <div className="group/details relative">
      <OverlayScroll
        className={`chat-scroll max-h-96 overflow-auto p-4 text-ui leading-6 ${className}`}
      >
        {shown !== null && (cut || shown !== command) && (
          <pre className="mb-2 font-mono break-words whitespace-pre-wrap text-muted-foreground">
            {data?.type === "shell" ? <ShellCommand command={command} /> : command}
          </pre>
        )}
        <ToolOutput item={item} running={running} />
      </OverlayScroll>
      <div className="absolute top-2 right-2 rounded-md bg-background opacity-0 transition-opacity group-focus-within/details:opacity-100 group-hover/details:opacity-100 motion-reduce:transition-none [@media(hover:none)]:opacity-100">
        {diff.length ? (
          <CopyButton label="Copy diff" text={diff.join("\n")} />
        ) : (
          <CopyButton label="Copy tool output" text={item.detail || item.text} />
        )}
      </div>
    </div>
  );
}

/**
 * A tool call's opened details: its output, diff or arguments. The step's line above already
 * says what it ran on and how it ended, so an edit's single file and a command's exit code are
 * not repeated here; an edit of several files names each above its diff.
 */
function ToolOutput({ item, running }: { item: AgentItem; running: boolean }) {
  const openFile = useContext(FileLinkContext);
  const short = useShortPath();
  const data = item.presentation;
  const filePath =
    data?.type === "files" && data.fileOperation !== "read"
      ? null
      : extractToolCallFilePath(toolDetail(item));
  const files = data?.type === "files" ? (data.files ?? []) : [];
  return (
    <>
      {filePath && (
        <button
          type="button"
          className="mb-2 block max-w-full truncate font-mono text-muted-foreground hover:underline"
          onClick={() => openFile?.(filePath)?.()}
        >
          {filePath}
        </button>
      )}
      {data?.type === "files" && data.fileOperation === "read" ? (
        <pre className="font-mono break-words whitespace-pre-wrap">
          {item.detail || (running ? "Reading file…" : "No file content returned.")}
        </pre>
      ) : files.length ? (
        <div className="space-y-3">
          {files.map((file) => (
            <div key={file.path}>
              {files.length > 1 && (
                <div className="mb-2 flex min-w-0 font-mono font-medium">
                  <FilePathLink path={file.path} label={short(file.path)} />
                </div>
              )}
              {file.diff ? (
                <DiffLines diff={file.diff} />
              ) : (
                <pre className="font-mono break-words whitespace-pre-wrap">
                  {item.detail || "No diff returned."}
                </pre>
              )}
            </div>
          ))}
        </div>
      ) : data?.type === "mcp" ? (
        <div className="space-y-4">
          <section>
            <h4 className="mb-1 font-medium">Input</h4>
            <pre className="break-words whitespace-pre-wrap">{data.input || "No arguments"}</pre>
          </section>
          <section>
            <h4 className="mb-1 font-medium">{item.status === "failed" ? "Error" : "Result"}</h4>
            <pre className="break-words whitespace-pre-wrap">
              {data.output || (running ? "Waiting for result…" : "No output")}
            </pre>
          </section>
        </div>
      ) : (
        <pre className="font-mono break-words whitespace-pre-wrap">
          {(data?.type === "shell" ? shellOutput(item.detail) : item.detail) ||
            item.text ||
            "Waiting for tool output…"}
        </pre>
      )}
    </>
  );
}

const STEP_ICONS: Record<StepKind, typeof Terminal> = {
  tool: Wrench,
  command: Terminal,
  read: Eye,
  create: Pencil,
  edit: Pencil,
  search: Search,
  web: Globe,
  thinking: Brain,
};

const STEP_VERBS: Record<StepKind, string> = {
  tool: "Used",
  command: "Ran",
  read: "Read",
  create: "Created",
  edit: "Edited",
  search: "Searched for",
  web: "Searched the web for",
  thinking: "Thought",
};

/** A file step's paths in full, one a line, for the tooltip of its shortened target. */
function stepPaths(item: AgentItem, kind: StepKind): string | undefined {
  if (kind !== "read" && kind !== "edit" && kind !== "create") return undefined;
  const files = item.presentation?.files ?? [];
  return files.length ? files.map((file) => file.path).join("\n") : item.text;
}

/**
 * A path a step row can open: in the row's own ink, so a list of steps stays quiet, and
 * underlined only under the pointer or keyboard focus, as the path inside a step's details was.
 */
const FILE_LINK = "cursor-pointer hover:underline focus-visible:underline";

/**
 * A file a step touched, opening as a file link in a chat message does, through the same handler
 * and with its full path. One the chat cannot open (outside the workspace) reads as such a link
 * does there: dotted, and saying so, but not clickable.
 */
function FilePathLink({ path, label }: { path: string; label: string }) {
  const openFile = useContext(FileLinkContext);
  const open = openFile?.(path) ?? null;
  if (!open)
    return (
      <span
        className="min-w-0 truncate underline decoration-dotted underline-offset-2"
        title={`Outside this project: ${path}`}
      >
        {label}
      </span>
    );
  return (
    <button
      type="button"
      title={path}
      onClick={open}
      // Above a row's own toggle, which lies under the whole line.
      className={`relative min-w-0 truncate rounded-sm text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${FILE_LINK}`}
    >
      {label}
    </button>
  );
}

/**
 * One step of a finished turn as a line of text, not a card: icon and verb in muted ink, what it
 * acted on in normal ink, and a chevron to today's details. A failed step also shows its exit
 * code and the line that says what went wrong, since it is shown outside any summary.
 */
function StepRow({
  item,
  live,
  animate,
}: {
  item: TimelineEntry;
  live: boolean;
  animate: boolean;
}) {
  const [open, setOpen] = useState(false);
  const kind = stepKind(item) ?? "tool";
  const Icon = STEP_ICONS[kind];
  const short = useShortPath();
  // A request the person turned down did not run: the row says so in its verb ("Declined a
  // command"), in the row's quiet ink, and leaves out what only a call that ran has (an exit code,
  // a diff's counts, a file to open). It still opens to what was asked for.
  const declined = item.approval === DECLINED;
  const failed = item.status === "failed" && !declined;
  // Running only while its turn is: a finished turn has nothing left running, even when the
  // client's copy of a call never heard it end (it would read "Editing" for good).
  const running = live && item.status === "running";
  const animated = running && animate;
  const hasDetails = hasMeaningfulToolCallDetail(toolDetail(item));
  const stat =
    !declined && (kind === "edit" || kind === "create")
      ? (item.presentation?.files ?? []).reduce(
          (sum, file) => {
            const { added, removed } = diffStat(file.diff);
            return { added: sum.added + added, removed: sum.removed + removed };
          },
          { added: 0, removed: 0 },
        )
      : null;
  const code = failed ? exitCode(item) : undefined;
  const error = failed ? firstErrorLine(item) : "";
  const nameOf = useNameOf();
  // Supervisor's own calls read as what they did to which chat, in place of "Used Concors control".
  const control = kind === "tool" ? controlStep(item, nameOf, running) : undefined;
  const extra = kind === "tool" && !control ? toolSummary(item, nameOf) : "";
  const target = useRef<HTMLSpanElement>(null);
  const cut = useCutOff(target, open);
  const openFile = useContext(FileLinkContext);
  const id = useId();
  // An edit's file opens from its row once the step is done, as a file link in the chat does.
  const files = kind === "edit" || kind === "create" ? (item.presentation?.files ?? []) : [];
  const file = !running && !declined ? files[0]?.path : undefined;
  const opens = !!file && !!openFile?.(file);
  const more = files.length > 1 && (
    <span className="shrink-0" title={stepPaths(item, kind)}>
      {` and ${files.length - 1} more`}
    </span>
  );
  const lead = (
    <>
      {failed ? (
        <XCircle className="size-3.5 shrink-0 text-destructive" />
      ) : (
        <Icon className="size-3.5 shrink-0 text-muted-foreground" />
      )}
      <span className={`shrink-0 text-muted-foreground ${animated ? "agent-shimmer" : ""}`}>
        {declined ? DECLINED : (control?.verb ?? (running ? LIVE_VERBS : STEP_VERBS)[kind])}
      </span>
    </>
  );
  const rest = (
    <>
      {extra && <span className="min-w-0 truncate text-muted-foreground">{extra}</span>}
      {item.approval && !declined && (
        <span className="shrink-0 text-xs text-muted-foreground">{item.approval}</span>
      )}
      {/* A side with nothing to count is left out: a new file reads "+4", not "+4 −0". */}
      {stat && (stat.added > 0 || stat.removed > 0) && (
        <span className="flex shrink-0 gap-1 text-xs tabular-nums">
          {stat.added > 0 && <span className="text-emerald-600">+{stat.added}</span>}
          {stat.removed > 0 && <span className="text-red-500">−{stat.removed}</span>}
        </span>
      )}
      {failed && (
        <span className="shrink-0 text-xs text-destructive">
          {code === undefined ? "Failed" : `Exit code ${code}`}
        </span>
      )}
      {item.status === "interrupted" && !declined && (
        <span className="shrink-0 text-xs text-muted-foreground">Stopped</span>
      )}
    </>
  );
  // Right after the words it opens, with no gap of its own: the icon's box already holds a few
  // pixels of empty space before its stroke, so a gap would set it apart from the row it belongs to.
  const chevron = hasDetails && (
    <ChevronRight
      className={`size-3 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none ${open ? "rotate-90" : ""}`}
    />
  );
  return (
    <article aria-label="Tool call" data-tool-status={item.status} className="text-sm">
      {file && opens ? (
        // A button cannot hold another, so the row's toggle lies under the whole line and the
        // path sits above it: a click on the path opens the file, anywhere else opens the step.
        // The toggle keeps the line's words as its name; the words beside it are not read twice.
        <div className="relative flex w-full min-w-0 items-center gap-2 py-0.5">
          <button
            type="button"
            disabled={!hasDetails}
            onClick={() => setOpen((v) => !v)}
            aria-expanded={hasDetails ? open : undefined}
            aria-labelledby={`${id}-lead ${id}-path ${id}-rest`}
            className="absolute inset-0 rounded-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          />
          <span id={`${id}-lead`} aria-hidden className="contents">
            {lead}
          </span>
          <span className="flex min-w-0 items-center">
            <span className="flex min-w-0 items-center gap-2">
              <span id={`${id}-path`} className="contents">
                <FilePathLink path={file} label={short(file)} />
                {more}
              </span>
              <span id={`${id}-rest`} aria-hidden className="contents">
                {rest}
              </span>
            </span>
            {chevron}
          </span>
        </div>
      ) : (
        <button
          type="button"
          disabled={!hasDetails}
          onClick={() => setOpen((v) => !v)}
          aria-expanded={hasDetails ? open : undefined}
          className="flex w-full min-w-0 items-center gap-2 py-0.5 text-left"
        >
          {lead}
          <span className="flex min-w-0 items-center">
            <span className="flex min-w-0 items-center gap-2">
              {file ? (
                // Outside the workspace: as a chat message shows a file it cannot open.
                <>
                  <FilePathLink path={file} label={short(file)} />
                  {more}
                </>
              ) : (
                <span
                  ref={target}
                  className={`min-w-0 truncate ${kind === "command" ? "font-mono text-muted-foreground" : ""} ${animated ? "agent-shimmer" : ""}`}
                  title={stepPaths(item, kind)}
                >
                  {control ? control.target : stepTarget(item, kind, short)}
                </span>
              )}
              {rest}
            </span>
            {chevron}
          </span>
        </button>
      )}
      {error && !open && (
        <p className="ml-[22px] truncate font-mono text-xs text-muted-foreground">{error}</p>
      )}
      <Collapse open={open}>
        <div className="pt-1 pb-2">
          <StepDetails
            item={item}
            running={running}
            shown={kind === "command" ? "" : null}
            cut={cut}
            className="rounded-lg border"
          />
        </div>
      </Collapse>
    </article>
  );
}

/**
 * One of the Supervisor's messages in its chat: a bubble on the raised surface at the left, at most
 * about two thirds of the column wide (the phone's whole width). The first of a group has the
 * Supervisor's name and the time above it; the last has its small character beside it, at its
 * foot. Its own controls, as a reply's Copy, sit under it.
 */
function SupervisorBubble({
  place,
  footer,
  children,
}: {
  place: BubblePlace;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const compact = useContext(CompactLayoutContext);
  return (
    <div
      data-supervisor-bubble=""
      data-bubble-first={place.first ? "" : undefined}
      data-bubble-last={place.last ? "" : undefined}
    >
      <div className="flex items-end gap-2">
        <span aria-hidden="true" className="flex w-5 shrink-0 justify-center">
          {place.last && <SupervisorMark size={20} className="text-foreground" />}
        </span>
        <div className={cn("min-w-0", compact ? "flex-1" : "max-w-[70%]")}>
          {place.named && <BubbleName at={place.at} />}
          {/* The person's bubbles' radius, with the smallest at the foot of the Supervisor's side. */}
          <div className="rounded-2xl rounded-bl-xs bg-card px-3.5 py-1.5">{children}</div>
        </div>
      </div>
      {footer && <div className="pl-7">{footer}</div>}
    </div>
  );
}

/** Over a group of the Supervisor's bubbles: its name and the group's time, small and muted. */
export function BubbleName({ at }: { at: string }) {
  const name = useSupervisorName();
  return (
    <p data-bubble-name="" className="mb-1 flex gap-2 text-xs text-muted-foreground">
      <span>{name}</span>
      <time dateTime={at}>{bubbleTime(at)}</time>
    </p>
  );
}

/** A bubble group's time: the clock today, the day and the clock before. */
function bubbleTime(at: string) {
  const date = new Date(at);
  const clock = date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return date.toDateString() === new Date().toDateString()
    ? clock
    : `${date.toLocaleDateString([], { month: "short", day: "numeric" })} ${clock}`;
}

/**
 * Supervisor's notice about a chat it watches, as the daemon wrote it. A request still open, one
 * answered since, a turn that ended, or a paused queue reads as one block or row instead, when its
 * chat and its shape can be read (see `pendingNotice`, `answeredNotice`, `finishedNotice` and
 * `pausedNotice`).
 */
function SupervisorNotice({ item }: { item: TimelineEntry }) {
  if (item.title === SUPERVISOR_STATUS_TITLE) return <StatusMessage item={item} />;
  if (item.title === SUPERVISOR_LEFT_TITLE) return <LeftForYou item={item} />;
  if (item.title === SUPERVISOR_RESULT_TITLE) return <SupervisorResult item={item} />;
  if (item.title === SUPERVISOR_FINISHED_TITLE) return <FinishedSentence item={item} />;
  return <WatchNotice item={item} />;
}

/**
 * What chats the Supervisor watches finished with, in its own one plain sentence ("Game QA
 * finished: the tests pass."), set as its answers are: no card, no list, no pick.
 */
function FinishedSentence({ item }: { item: TimelineEntry }) {
  return (
    <article aria-label="Supervisor update" data-supervisor-finished="" className="py-1">
      <p className="chat-markdown break-words">{item.text}</p>
    </article>
  );
}

function WatchNotice({ item }: { item: TimelineEntry }) {
  const folded = useContext(FoldedNotices);
  const references = useContext(SupervisorReferences);
  const agents = useAgents();
  // There is one Supervisor: a chat a hidden bot owns reads as any other. Notices about a bot's own
  // conversation, and hand-offs, never reach here (see `useTimelineRows`).
  const chatOf = (sessionId: string) =>
    agents.find((agent) => agent.id === sessionId)?.supervisor
      ? null
      : answeredChat(references, sessionId);
  const notice = answeredNotice(item);
  const answered = notice && chatOf(notice.sessionId);
  if (notice && answered)
    return (
      <AnsweredRow
        itemId={item.id}
        notice={notice}
        word={notice.outcome ?? "Answered"}
        chat={answered}
      />
    );
  const finished = finishedNotice(item);
  const finishedChat = finished && chatOf(finished.sessionId);
  // A failure tried again shrinks to one line, as an answered request does.
  if (finished?.retried && finishedChat)
    return (
      <AnsweredRow
        itemId={item.id}
        notice={{
          sessionId: finished.sessionId,
          kind: "request",
          action: failureWords(finished.quote),
          command: false,
          outcome: null,
          // The dialog titles a failure by these same plain words.
          title: null,
        }}
        word="Retried"
        chat={finishedChat}
      />
    );
  if (finished && finishedChat)
    return (
      <FinishedRow
        itemId={item.id}
        notice={finished}
        chat={finishedChat}
        latest={!item.finishedLater}
      />
    );
  const pending = pendingNotice(item);
  const pendingChat = pending && chatOf(pending.sessionId);
  if (pending && pendingChat)
    return <PendingBlock itemId={item.id} notice={pending} chat={pendingChat} />;
  const paused = pausedNotice(item);
  const pausedChat = paused && chatOf(paused.sessionId);
  if (paused && pausedChat)
    return <PausedRow notice={paused} chat={pausedChat} latest={!item.pausedLater} />;
  return (
    <article className="text-ui text-muted-foreground">
      <AgentMarkdown>{item.text}</AgentMarkdown>
      {/* Only a report of a request still open can be answered; the rest never look it up. */}
      {!folded &&
        item.title === "Agent needs your input" &&
        item.id.startsWith("supervisor-watch:") && <WatchedApproval itemId={item.id} outline />}
    </article>
  );
}

/**
 * The Supervisor's answer to "what's going on": what needs the person as one "Needs you N" block,
 * a line per waiting item that opens the Needs you dialog on it, then what finished and what is
 * still running in a few plain words (written by the daemon from its fixed rules). With nothing
 * waiting, its words alone.
 */
function StatusMessage({ item }: { item: TimelineEntry }) {
  const status = useMemo(() => {
    try {
      return SupervisorStatusSchema.parse(JSON.parse(item.detail));
    } catch {
      return null;
    }
  }, [item.detail]);
  const waiting = (status?.items ?? []).filter(
    (entry) => entry.group === "need-you" || entry.group === "your-call",
  );
  // The block says what waits; the words keep only what finished and what is still running. Every
  // sentence about a waiting item starts with its chat's name, and a pick has its own paragraph.
  const rest = waiting.length
    ? answerParts(item.text)
        .filter((part) => !part.pick)
        .flatMap((part) => part.text.split(/\n\s*\n/))
        .filter(
          (paragraph) =>
            paragraph.trim() &&
            !waiting.some((entry) => paragraph.trim().startsWith(`${entry.chat} `)),
        )
    : [];
  return (
    <article aria-label="Supervisor status" data-status-message="" className="space-y-2.5 py-1">
      {waiting.length ? (
        <>
          <NeedsYouMessage itemId={item.id} at={item.createdAt} items={waiting} />
          {rest.length > 0 && (
            <div data-answer-text="" className="chat-markdown break-words">
              <AgentMarkdown>{rest.join("\n\n")}</AgentMarkdown>
            </div>
          )}
        </>
      ) : (
        <div data-answer-text="" className="chat-markdown break-words">
          {answerParts(item.text).map((part, index) =>
            part.pick ? (
              <PickLine key={index} pick={part.pick} />
            ) : (
              <AgentMarkdown key={index}>{part.text}</AgentMarkdown>
            ),
          )}
        </div>
      )}
    </article>
  );
}

/**
 * What waits on the person, as the popup's header and the sidebar count say it: "Needs you" with
 * its count, then one line per item, its provider's mark and a short sentence starting with its
 * chat ("Workspace / Chat", the workspace muted, when the items come from more than one). Each
 * line is one button, tinted on hover and focus as a List row is: it opens the Needs you dialog on
 * that item, or its chat once it no longer waits, and on a phone, which has no dialog.
 */
function NeedsYouMessage({
  itemId,
  at,
  items,
}: {
  itemId: string;
  at: string;
  items: readonly SupervisorStatusItem[];
}) {
  // An answered line has its outcome, set in place by the daemon.
  const several = new Set(items.map((entry) => entry.workspace)).size > 1;
  const open = items.filter((entry) => !entry.outcome);
  // Done once every line is answered.
  const done = items.every((entry) => entry.outcome);
  // Its open chats in its order: the dialog steps through them so, and the page's pill follows the
  // newest message still listing something.
  const sessions = open.map((entry) => entry.sessionId);
  const sessionKey = sessions.join(" ");
  const register = useContext(NeedsYouOrderContext);
  useEffect(() => {
    register?.(itemId, at, sessionKey ? sessionKey.split(" ") : null);
    return () => register?.(itemId, at, null);
  }, [register, itemId, at, sessionKey]);
  return (
    <section
      aria-label={done ? "Done" : "Needs you"}
      data-needs-you-message=""
      data-needs-you-done={done ? "" : undefined}
      className="text-sm"
    >
      {/* Once every line is answered, "Done" in the success colour, with no count. */}
      <h3 className="mb-1 flex items-center gap-1.5 text-xs font-medium text-foreground">
        {done ? (
          <span className="text-success">Done</span>
        ) : (
          <>
            <SidebarDot dot="attention" />
            <span>Needs you</span>
            {open.length > 0 && <NeedsYouCount count={open.length} />}
          </>
        )}
      </h3>
      <ul className="-mx-2">
        {items.map((entry) => (
          <NeedsYouLine
            key={entry.id}
            entry={entry}
            order={sessions}
            workspace={several ? entry.workspace : ""}
          />
        ))}
      </ul>
    </section>
  );
}

/** A waiting item's sentence after its chat's name, without its full stop: "asks "Which color?"". */
const lineWords = (entry: SupervisorStatusItem) =>
  (entry.plain ?? entry.text).trim().replace(/\.$/, "");

function NeedsYouLine({
  entry,
  order,
  workspace,
}: {
  entry: SupervisorStatusItem;
  order: readonly string[];
  workspace: string;
}) {
  const agent = useAgents().find((a) => a.id === entry.sessionId);
  const review = useContext(ReviewChatContext);
  const openChat = useContext(SessionLinkContext);
  const compact = useContext(CompactLayoutContext);
  // Answered: muted with its request crossed out, its chat's name not, and it opens its chat,
  // never the dialog.
  const done = !!entry.outcome;
  const words = `${workspace ? `${workspace} / ` : ""}${entry.chat} ${lineWords(entry)}`;
  return (
    <li data-needs-you-line={entry.sessionId} data-needs-you-outcome={entry.outcome}>
      <button
        type="button"
        aria-haspopup={review && !done ? "dialog" : undefined}
        aria-label={done ? `${words}, ${entry.outcome}` : undefined}
        onClick={() => {
          if (done || !review?.(entry.sessionId, order)) openChat?.(entry.sessionId);
        }}
        className={cn(
          "mobile-tap-target flex w-full min-w-0 items-start gap-2 rounded-md px-2 py-1.5 text-left outline-none",
          compact
            ? "hover:bg-sidebar-accent/70 focus-visible:bg-sidebar-accent/70"
            : "hover:bg-sidebar-accent focus-visible:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring",
        )}
      >
        <span aria-hidden="true" className="flex h-lh shrink-0 items-center">
          <ProviderIcon provider={agent?.provider ?? "codex"} />
        </span>
        <span
          className={cn(
            "min-w-0 flex-1 break-words",
            done ? "text-muted-foreground" : "text-foreground",
          )}
        >
          {workspace && (
            <>
              <span data-needs-you-workspace="" className="text-muted-foreground">
                {workspace}
              </span>
              <span aria-hidden="true" className="px-1 text-muted-foreground">
                /
              </span>
            </>
          )}
          <span className="font-medium">{entry.chat}</span>{" "}
          <span data-needs-you-request="" className={done ? "line-through" : undefined}>
            {lineWords(entry)}
          </span>
        </span>
      </button>
    </li>
  );
}

/**
 * What an accepted "Allow…" or "Decline…" did, as the Supervisor says it ("Allowed 2. The push to
 * main is still waiting for you."), with a card for each chat still waiting.
 */
function SupervisorResult({ item }: { item: TimelineEntry }) {
  const latest = useContext(LatestAnswerContext) === item.id;
  const left = useMemo(() => {
    try {
      return SupervisorLeftSchema.parse(JSON.parse(item.detail));
    } catch {
      return null;
    }
  }, [item.detail]);
  return (
    <article aria-label="Supervisor result" data-supervisor-result="" className="space-y-2.5 py-1">
      <div data-answer-text="" className="chat-markdown break-words">
        <AgentMarkdown>{item.text}</AgentMarkdown>
      </div>
      {left && latest && <ChatCards items={left.items} />}
    </article>
  );
}

/** One card per chat an answer mentions, five at most, then "and N more", which opens Overview. */
function ChatCards({ items }: { items: readonly SupervisorStatusItem[] }) {
  const openOverview = useContext(OpenOverviewContext);
  const { shown, more } = cardChats(items);
  if (!shown.length) return null;
  return (
    <div data-chat-cards="" className="space-y-1.5">
      {shown.map((entry) => (
        <ChatCard key={entry.id} entry={entry} workspace={cardWorkspace(entry, shown)} />
      ))}
      {more > 0 && (
        <button
          type="button"
          data-chat-cards-more=""
          onClick={openOverview ?? undefined}
          disabled={!openOverview}
          className="mobile-tap-target text-xs text-muted-foreground transition-colors hover:text-foreground motion-reduce:transition-none"
        >
          and {more} more
        </button>
      )}
    </div>
  );
}

/**
 * A chat an answer mentions, as a compact card in the sub-agent card's style: its provider's mark,
 * its name, where it stands in muted words ("Needs you", "Working", "Finished", with the files it
 * changed), and Overview's mark for it at the right. One that waits on the person opens in place,
 * as an open Overview row does (why, what it asks shown at once, its answers); pressed again, it
 * shuts. Any other opens its chat.
 */
function ChatCard({
  entry,
  workspace,
}: {
  entry: SupervisorStatusItem;
  /** Named before the chat ("Workspace / Chat") when another card has the same chat name. */
  workspace: string | null;
}) {
  const agent = useAgents().find((a) => a.id === entry.sessionId);
  const openChat = useContext(SessionLinkContext);
  const [open, setOpen] = useState(false);
  const panel = useId();
  const request = entry.pendingId
    ? agent?.pending.find((p) => p.id === entry.pendingId)
    : agent?.pending[0];
  const row = useMemo(() => (agent ? overviewRows([agent], [])[0] : undefined), [agent]);
  const group =
    row?.group ??
    (entry.group === "working"
      ? "Working"
      : entry.group === "finished"
        ? "Ready for review"
        : "Needs you");
  const failed = agent?.status === "failed";
  const stopped = agent?.status === "interrupted";
  const answerable = group === "Needs you" && !!agent;
  const state = group === "Needs you" ? "Needs you" : group === "Working" ? "Working" : "Finished";
  const files = entry.files ?? row?.files;
  const line = files ? `${state}, ${files} ${files === 1 ? "file" : "files"} changed` : state;
  return (
    <article
      aria-label={workspace ? `${entry.chat}, ${workspace}` : entry.chat}
      data-chat-card={entry.sessionId}
      data-chat-card-group={entry.group}
      data-chat-card-open={open || undefined}
      className="overflow-hidden rounded-xl border border-transparent bg-muted/50"
    >
      <button
        type="button"
        onClick={() => (answerable ? setOpen((v) => !v) : openChat?.(entry.sessionId))}
        aria-expanded={answerable ? open : undefined}
        aria-controls={answerable ? panel : undefined}
        className="mobile-tap-target flex w-full min-w-0 items-center gap-2.5 px-3 py-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span aria-hidden="true" className="flex size-5 shrink-0 items-center justify-center">
          <ProviderIcon provider={agent?.provider ?? "codex"} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          {/* The chat's name, then its workspace, muted and giving way first, when another card
              has the same name. */}
          <span data-chat-card-name="" className="flex min-w-0 gap-2 text-ui">
            <span className="max-w-full shrink-0 truncate font-medium text-foreground">
              {entry.chat}
            </span>
            {workspace && (
              <span data-chat-card-workspace="" className="min-w-0 truncate text-muted-foreground">
                {workspace}
              </span>
            )}
          </span>
          <span data-chat-card-state="" className="truncate text-xs text-muted-foreground">
            {line}
          </span>
        </span>
        <GroupIcon group={group} failed={failed} stopped={stopped} />
      </button>
      {answerable && agent && (
        <div id={panel}>
          <Collapse open={open}>
            <div className="px-3 pb-3">
              <StatusEntryBody entry={entry} agent={agent} request={request} />
            </div>
          </Collapse>
        </div>
      )}
    </article>
  );
}

/**
 * A status message's heading, as an Overview List group header: medium, in the foreground colour,
 * at the body size; the count before its words, "need you"'s in the yellow pill and the others
 * muted, as the List has them. 8px under it to its first item.
 */
function StatusHeading({
  count,
  needsYou = false,
  words,
}: {
  count: number | null;
  needsYou?: boolean;
  words: string;
}) {
  return (
    <h3 className="mb-2 flex items-center gap-1.5 text-ui font-medium text-foreground">
      {count !== null &&
        (needsYou ? (
          <NeedsYouCount count={count} />
        ) : (
          <span className="font-normal text-muted-foreground tabular-nums">{count}</span>
        ))}{" "}
      <span>{words}</span>
    </h3>
  );
}

/**
 * What "Allow all" left for the person: under "Left for you", one compact row per risky item, the
 * waiting mark and "Workspace / Chat", then what it asks and why, muted.
 */
function LeftForYou({ item }: { item: TimelineEntry }) {
  const left = useMemo(() => {
    try {
      return SupervisorLeftSchema.parse(JSON.parse(item.detail));
    } catch {
      return null;
    }
  }, [item.detail]);
  if (!left)
    return (
      <article className="text-ui text-muted-foreground">
        <AgentMarkdown>{item.text}</AgentMarkdown>
      </article>
    );
  return (
    <article aria-label="Left for you" data-left-for-you="" className="text-ui">
      <StatusHeading count={null} words="Left for you" />
      <div className="space-y-3.5">
        {left.items.map((entry) => (
          <div key={entry.id} data-status-session={entry.sessionId}>
            <NoticeRow
              label={`${entry.chat} ${entry.text}`}
              mark={<NoticeMark state={entry.kind === "failure" ? "failed" : "waiting"} />}
              chat={{
                id: entry.sessionId,
                kind: "Agent",
                label: entry.chat,
                ...(entry.workspace ? { workspace: entry.workspace } : {}),
              }}
              sessionId={entry.sessionId}
            >
              <p data-left-line="" className="text-xs break-words text-muted-foreground">
                {[shortRequest(entry.text), entry.why].filter(Boolean).join(" ")}
              </p>
            </NoticeRow>
          </div>
        ))}
      </div>
    </article>
  );
}

/** What an item asks, short: "git push origin main." for "wants to run git push origin main." */
function shortRequest(text: string) {
  const command = /^wants to run (.+)$/i.exec(text)?.[1];
  // A command keeps its own case.
  return stop(command ?? sentence(text));
}

/** A sentence's full stop, unless it has one. */
const stop = (text: string) => (/[.!?…"”]$/.test(text) ? text : `${text}.`);

const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** An item opened: its open Overview row's body and answers (outline, and 44pt on a phone). */
function StatusEntryBody({
  entry,
  agent,
  request,
}: {
  entry: SupervisorStatusItem;
  agent: AgentInfo;
  request: AgentPending | undefined;
}) {
  const short = shortPaths(null, agent);
  const row = useMemo(() => {
    const about = request
      ? { ...agent, pending: [request, ...agent.pending.filter((p) => p.id !== request.id)] }
      : agent;
    const [built] = overviewRows([about], []);
    return built?.group === "Needs you" ? built : undefined;
  }, [agent, request]);
  return (
    <div data-status-body="" className="flex min-w-0 flex-col gap-2.5">
      {row && (
        <OverviewReview
          inline
          quiet
          showPick={false}
          row={row}
          short={short}
          onOpen={() => undefined}
        />
      )}
      {request?.kind === "approval" ? (
        quickChoices(request) ? (
          <QuickApproval agent={agent} pending={request} outline />
        ) : (
          <OpenChatAction sessionId={entry.sessionId} label="Open chat" />
        )
      ) : entry.kind === "failure" ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <TryAgain agent={agent} outline />
        </div>
      ) : entry.kind === "paused" ? (
        <OpenChatAction sessionId={entry.sessionId} label="Review queue" />
      ) : null}
    </div>
  );
}

function answeredChat(references: readonly SupervisorReference[], sessionId: string) {
  return references.find((ref) => ref.kind === "Agent" && ref.id === sessionId);
}

/**
 * Inside an "earlier results" fold: a row waiting on the person has no answers of its own there; it
 * is answered from an answer's card, the reply box's suggestion, or Overview.
 */
const FoldedNotices = createContext(false);

/** Notice rows drawn as a block that needs the person, so their answered line can fade in. */
const liveBlocks = new Set<string>();

/**
 * The chat a notice is about, as Supervisor's notice links it: "Workspace / Chat", the chat's name
 * opening it.
 *
 * Overview's rows lead with the same line, as `title`, filling the room their line gives it: there
 * the whole row opens the chat, so the name is plain text in the stronger weight, followed by
 * `children` (how the chat ended, what is queued). There, and in a phone's chat rows, the name keeps
 * its width while the workspace gives way first (see `useFittedWorkspace`), so the row still says
 * which workspace the icon before it is.
 */
export function NoticeChat({
  chat,
  sessionId,
  className,
  title = false,
  onOpen,
  children,
}: {
  chat: Pick<SupervisorReference, "workspace" | "label">;
  sessionId: string;
  className: string;
  title?: boolean;
  /**
   * Overview's title only: makes the chat's name its own way to the chat, in a row whose own
   * target is something else. It reads as the notice rows' link once hovered or focused.
   */
  onOpen?: (() => void) | undefined;
  children?: React.ReactNode;
}) {
  const openSession = useContext(SessionLinkContext);
  // Everywhere, the workspace is cut to the room the chat's whole name leaves it, or left out.
  const { line, name, rest, workspace } = useFittedWorkspace(
    chat,
    true,
    title,
    children != null && children !== false,
  );
  // Overview's line is trimmed to its capitals, as the workspace's letter tile is, so the row
  // centres them on the icon rather than the line, whose baseline the font sets a little high. The
  // name's padding keeps descenders inside its clip and leaves its centre where it is.
  const capitals = title ? "[text-box:trim-both_cap_alphabetic]" : "";
  return (
    <span ref={line} className={`flex min-w-0 items-center text-muted-foreground ${className}`}>
      {workspace && (
        <span className={`shrink-0 whitespace-pre ${capitals}`}>
          {workspace}
          {" / "}
        </span>
      )}
      {title && onOpen ? (
        <button
          ref={name as RefObject<HTMLButtonElement>}
          type="button"
          role="link"
          onClick={onOpen}
          className={`text-link pointer-events-auto relative min-w-0 truncate rounded-sm py-1 text-left font-medium text-sidebar-foreground underline-offset-2 hover:underline focus-visible:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${capitals}`}
        >
          {chat.label}
        </button>
      ) : title ? (
        <span
          ref={name as RefObject<HTMLSpanElement>}
          className={`min-w-0 truncate py-1 font-medium text-sidebar-foreground ${capitals}`}
        >
          {chat.label}
        </span>
      ) : openSession ? (
        <button
          ref={name as RefObject<HTMLButtonElement>}
          type="button"
          onClick={() => openSession(sessionId)}
          // Its name as Overview's rows give it, underlined only while it is pointed at or focused.
          className="mobile-hit-area relative min-w-0 truncate rounded-sm text-left font-medium text-foreground underline-offset-2 hover:underline focus-visible:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          {chat.label}
        </button>
      ) : (
        <span
          ref={name as RefObject<HTMLSpanElement>}
          className="min-w-0 truncate font-medium text-foreground"
        >
          {chat.label}
        </span>
      )}
      {children && (
        <span ref={rest} className="ml-2 flex shrink-0 items-center gap-2">
          {children}
        </span>
      )}
    </span>
  );
}

/**
 * The workspace's name cut to the room its line leaves it beside the whole chat name, with the
 * ellipsis right after the last letter kept. CSS's own ellipsis keeps a trailing space and the
 * unused end of its box, which would widen the gap before " / " only when the name is cut. The room
 * comes from the row, never from the cut text, so cutting cannot change it: Overview's line fills
 * its row (`fills`); a chat row's line is as wide as its text, so its room is the row's width less
 * what else sits there at full width (the icon, the state word), within the line's own max-width. A
 * neighbour that gives way itself, as an answered row's action does, takes none of it. Null when not
 * even one letter fits: the workspace and its slash give way whole.
 */
function useFittedWorkspace(
  chat: Pick<SupervisorReference, "workspace" | "label">,
  active: boolean,
  fills: boolean,
  /** Whether anything follows the name, which the line must also leave room for. */
  followed: boolean,
) {
  const line = useRef<HTMLSpanElement>(null);
  const name = useRef<HTMLElement>(null);
  const rest = useRef<HTMLSpanElement>(null);
  // The cut, with the name it was cut from, so a renamed workspace never shows the old one's cut.
  const [fitted, setFitted] = useState<{ full: string; shown: string | null } | null>(null);
  useLayoutEffect(() => {
    const element = line.current;
    const full = chat.workspace;
    if (!active || !element || !full) return;
    const context = document.createElement("canvas").getContext("2d");
    if (!context) return;
    const setWorkspace = (shown: string | null) => setFitted({ full, shown });
    const fit = () => {
      // Built from its parts: the computed shorthand can be empty.
      const style = getComputedStyle(element);
      context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const width = (text: string) => context.measureText(text).width;
      // A little to spare, as the canvas and the page round text widths apart.
      const room =
        lineWidth(element, fills) -
        (name.current?.scrollWidth ?? 0) -
        (rest.current ? rest.current.offsetWidth + 8 : 0) -
        width(" / ") -
        2;
      if (width(full) <= room) return setWorkspace(full);
      let kept = 0;
      for (let high = full.length - 1; kept < high;) {
        const mid = Math.ceil((kept + high) / 2);
        if (width(`${full.slice(0, mid).trimEnd()}…`) <= room) kept = mid;
        else high = mid - 1;
      }
      const cut = full.slice(0, kept).trimEnd();
      setWorkspace(cut ? `${cut}…` : null);
    };
    fit();
    const observer = new ResizeObserver(fit);
    for (const part of [element, element.parentElement, name.current, rest.current])
      if (part) observer.observe(part);
    void document.fonts.ready.then(fit);
    return () => observer.disconnect();
  }, [active, fills, followed, chat.workspace, chat.label]);
  const workspace =
    active && fitted && fitted.full === chat.workspace ? fitted.shown : chat.workspace || null;
  return { line, name, rest, workspace };
}

/** The width a fitted line may take: see `useFittedWorkspace`. */
function lineWidth(line: HTMLElement, fills: boolean) {
  const row = line.parentElement;
  if (fills || !row) return line.clientWidth;
  const style = getComputedStyle(row);
  const others = [...row.children].filter(
    (child) => child !== line && getComputedStyle(child).position !== "absolute",
  );
  let width =
    row.clientWidth -
    parseFloat(style.paddingLeft) -
    parseFloat(style.paddingRight) -
    (parseFloat(style.columnGap) || 0) * others.length;
  for (const other of others) {
    const own = getComputedStyle(other);
    if (parseFloat(own.flexShrink) > 0 && own.minWidth === "0px") continue;
    width -= other.getBoundingClientRect().width;
  }
  const max = getComputedStyle(line).maxWidth;
  if (max.endsWith("%")) width = Math.min(width, (row.clientWidth * parseFloat(max)) / 100);
  else if (max.endsWith("px")) width = Math.min(width, parseFloat(max));
  return width;
}

/**
 * One Supervisor update, laid out as an Overview row: on its first line the mark Overview gives the
 * chat's state, "Workspace / Chat" (the workspace muted and cut first, the chat's name opening it),
 * and how it ended at the right, small and muted; under the chat's name, what it said or what it
 * needs. A row that opens does so from anywhere on it: its first line, its state word included, is
 * its button, its text opens it, and so does the room around them. On a phone the whole update is
 * the tap target, at least 44pt tall, so its two lines keep desktop's 4px between them. Its copy
 * button shows while it is hovered or focused, and always on a touch screen.
 */
function NoticeRow({
  label,
  mark,
  chat,
  sessionId,
  word,
  toggle,
  copy,
  enters = false,
  answered,
  children,
}: {
  label: string;
  mark: React.ReactNode;
  chat: SupervisorReference;
  sessionId: string;
  word?: string | undefined;
  toggle?: { open: boolean; onToggle: () => void } | null | undefined;
  /** What its copy button copies. */
  copy?: string | null | undefined;
  /** Fades in, taking the place of a block that was on screen. */
  enters?: boolean;
  /** An answered request's answer, which its tests and its fold look it up by. */
  answered?: string | undefined;
  children?: React.ReactNode;
}) {
  const id = useId();
  return (
    <article
      aria-label={label}
      data-notice=""
      data-answered={answered}
      className={`group/notice mobile-tap-target text-ui ${toggle ? "cursor-pointer" : ""} ${enters ? "animate-in duration-200 fade-in-0 motion-reduce:animate-none" : ""}`}
      onClick={(event) => {
        // Its text and its controls answer taps themselves; the room around them opens the row.
        const target = event.target as Element;
        if (!toggle || target.closest("a, button, [data-notice-body]")) return;
        if (!window.getSelection()?.isCollapsed) return;
        toggle.onToggle();
      }}
    >
      <div className="relative flex w-full min-w-0 items-center gap-2">
        {toggle && (
          <button
            type="button"
            onClick={toggle.onToggle}
            aria-expanded={toggle.open}
            aria-labelledby={word ? `${id}-mark` : undefined}
            aria-label={word ? undefined : label}
            className="absolute inset-0 rounded-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          />
        )}
        {mark}
        <NoticeChat chat={chat} sessionId={sessionId} className="min-w-0 flex-1" />
        {word && (
          <span id={`${id}-mark`} className="shrink-0 text-xs text-muted-foreground">
            {word}
          </span>
        )}
      </div>
      {(children || copy) && (
        <div className="mt-1.25 flex min-w-0 items-start gap-2">
          {/* The mark's slot, so what follows starts where "Workspace / Chat" does. */}
          <span aria-hidden="true" className="w-[20px] shrink-0" />
          <div data-notice-body="" className="min-w-0 flex-1">
            {children}
          </div>
          {copy && (
            <span
              data-notice-copy=""
              className="opacity-0 transition-opacity group-focus-within/notice:opacity-100 group-hover/notice:opacity-100 motion-reduce:transition-none [@media(hover:none)]:opacity-100"
            >
              <CopyButton label="Copy quote" text={copy} />
            </span>
          )}
        </div>
      )}
    </article>
  );
}

/**
 * The mark Overview gives a chat in each state: the yellow dot while it waits on the person, red
 * for a failure; the spinner while it works; the review dot for a finish nobody has opened; the
 * check once seen; nothing, its slot kept, for a turn stopped before it finished.
 */
function NoticeMark({
  state,
}: {
  state: "waiting" | "failed" | "working" | "review" | "done" | "stopped";
}) {
  return state === "waiting" || state === "failed" ? (
    <GroupIcon group="Needs you" failed={state === "failed"} />
  ) : (
    <GroupIcon
      group={state === "working" ? "Working" : state === "review" ? "Ready for review" : "Done"}
      stopped={state === "stopped"}
    />
  );
}

/** The mark for a chat's latest update: as Overview has the chat now; an older one is done. */
function finishedMark(
  agent: AgentInfo | undefined,
  latest: boolean,
  failed: boolean,
  stopped: boolean,
) {
  if (failed) return "failed" as const;
  if (latest && agent?.status === "working") return "working" as const;
  // A turn stopped before it finished never shows the finished check.
  if (stopped) return "stopped" as const;
  return latest && agent && chatDot(agent) === "done" ? ("review" as const) : ("done" as const);
}

/**
 * An answered request: its chat, how it was answered at the right, then, muted, what it asked for
 * in plain words ("Run the test suite"). A command reads as Claude Code's words for it, or "Run a
 * command"; the command itself, and the action in full when the line cuts it short, open from the
 * row.
 */
function AnsweredRow({
  itemId,
  notice,
  word,
  chat,
}: {
  itemId: string;
  notice: AnsweredNotice;
  /** How it was answered: "Allowed once", "Declined", "Answered" or "Retried". */
  word: string;
  chat: SupervisorReference;
}) {
  // Taking the place of a block that was on screen, it fades in as a dialog does; one read from
  // history appears as it is.
  const [enters] = useState(() => liveBlocks.delete(itemId));
  const [open, setOpen] = useState(false);
  const { action, title } = notice;
  // Named as the Needs you dialog titles it, in words, when the notice keeps the request; the
  // action in full opens under it.
  const line = title ?? (notice.command ? "Run a command" : action);
  const target = useRef<HTMLSpanElement>(null);
  // Measured while closed: open, nothing is clamped, and the row must still close.
  const cut = useClamped(target, !open);
  const expandable = cut || line !== action;
  return (
    <NoticeRow
      label="Answered request"
      answered={word}
      mark={<NoticeMark state="done" />}
      chat={chat}
      sessionId={notice.sessionId}
      word={word}
      enters={enters}
      toggle={expandable ? { open, onToggle: () => setOpen((v) => !v) } : null}
    >
      <span
        ref={target}
        className={`block break-words text-muted-foreground ${expandable ? "cursor-pointer" : ""} ${open ? "" : "line-clamp-3"}`}
        onClick={() => expandable && window.getSelection()?.isCollapsed && setOpen((v) => !v)}
      >
        {line}
      </span>
      <Collapse open={open}>
        <div className="pt-2">
          <div className="group/details relative">
            <OverlayScroll className="chat-scroll max-h-96 overflow-auto rounded-lg border p-4 text-ui leading-6">
              {/* Room on the right for the copy button, so the first line wraps before it. */}
              <pre
                className={`pr-7 break-words whitespace-pre-wrap text-muted-foreground ${notice.command ? "font-mono" : "font-sans"}`}
              >
                {action}
              </pre>
            </OverlayScroll>
            <div className="absolute top-2 right-2 rounded-md bg-background opacity-0 transition-opacity group-focus-within/details:opacity-100 group-hover/details:opacity-100 motion-reduce:transition-none [@media(hover:none)]:opacity-100">
              <CopyButton label="Copy" text={action} />
            </div>
          </div>
        </div>
      </Collapse>
    </NoticeRow>
  );
}

/** Whether an element's line clamp cuts its text short, measured again as it resizes. */
function useClamped(ref: RefObject<HTMLElement | null>, active = true) {
  const [cut, setCut] = useState(false);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!active || !element) return;
    const check = () => setCut(element.scrollHeight > element.clientHeight + 1);
    check();
    const observer = new ResizeObserver(check);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, active]);
  return cut;
}

/**
 * A chat that waits on the person, laid out as an open Overview row: its line with the yellow mark
 * (red for a failure); under the chat's name, the to-do in one sentence in full ink; the written
 * explanation, muted; what it asks shown at once, in the open row's boxes (a command and where it
 * runs, a change, an error, what is queued, a question's choices); then the answers, in the outline
 * style every Supervisor update uses.
 */
function WaitingBlock({
  label,
  chat,
  sessionId,
  failed = false,
  todo,
  note,
  short,
  answers,
  request,
}: {
  label: string;
  chat: SupervisorReference;
  sessionId: string;
  failed?: boolean;
  /**
   * The request it reports, which its body shows; null once the chat no longer holds it, and then
   * there is nothing to show. Absent for a failure or a paused queue.
   */
  request?: AgentPending | null | undefined;
  /** What it needs, in one sentence. */
  todo: React.ReactNode;
  /** Small and muted under the to-do: what waits behind it. */
  note?: React.ReactNode;
  short: (path: string) => string;
  answers: React.ReactNode;
}) {
  const agent = useAgents().find((a) => a.id === sessionId);
  // Its Overview row, for the open row's body: the explanation and the request as Overview has them,
  // about the request this update reports, which leads.
  const row = useMemo(() => {
    if (!agent || request === null) return undefined;
    const about = request
      ? { ...agent, pending: [request, ...agent.pending.filter((p) => p.id !== request.id)] }
      : agent;
    const [built] = overviewRows([about], []);
    return built?.group === "Needs you" ? built : undefined;
  }, [agent, request]);
  return (
    <NoticeRow
      label={label}
      mark={<NoticeMark state={failed ? "failed" : "waiting"} />}
      chat={chat}
      sessionId={sessionId}
    >
      <div className="flex min-w-0 flex-col gap-2.5">
        <div>
          <div data-pending-action="" className="break-words text-foreground">
            {todo}
          </div>
          {note}
        </div>
        {row && <OverviewReview inline quiet row={row} short={short} onOpen={() => undefined} />}
        {answers}
      </div>
    </NoticeRow>
  );
}

/** "Open chat" or "Review queue" under a chat that waits: it opens the chat, as its name does. */
function OpenChatAction({ sessionId, label }: { sessionId: string; label: string }) {
  const openSession = useContext(SessionLinkContext);
  if (!openSession) return null;
  return (
    <div className="flex">
      <Button size="xs" variant="outline" onClick={() => openSession(sessionId)}>
        {label}
      </Button>
    </div>
  );
}

/**
 * A chat's ended turn: its chat, how it ended at the right ("Finished", "Stopped", "Failed"), then
 * its last reply under the chat's name, muted, cut at three lines with its line breaks kept; the row
 * opens it whole. A failure reads in plain words, its reply or raw error behind the row. A chat's
 * most recent failure, while that chat is still failed and unseen (its sidebar dot, see `chatDot`),
 * needs a person, so it waits as an open Overview row does (see `WaitingBlock`), with "Open chat".
 * Without a reply the row stands alone, since its link already opens the chat.
 */
/**
 * Which Finished rows are open, by notice ID: a row moves into a run's fold and out of it as rows
 * arrive, which draws it anew, and it keeps being open across the move.
 */
const openFinished = new Set<string>();

function useKeptOpen(itemId: string) {
  const [open, setOpen] = useState(() => openFinished.has(itemId));
  useEffect(() => {
    if (open) openFinished.add(itemId);
    else openFinished.delete(itemId);
  }, [itemId, open]);
  return [open, setOpen] as const;
}

function FinishedRow({
  itemId,
  notice,
  chat,
  latest,
  word: shownWord,
}: {
  itemId: string;
  notice: FinishedNotice;
  chat: SupervisorReference;
  latest: boolean;
  /** In place of how it ended. */
  word?: string | undefined;
}) {
  const agent = useAgents().find((a) => a.id === notice.sessionId);
  // A path in its request as its open Overview row shows it.
  const short = shortPaths(null, agent);
  const failed = notice.state === "failed";
  const needed = failed && latest && agent?.status === "failed" && chatDot(agent) === "attention";
  useEffect(() => {
    if (needed) liveBlocks.add(itemId);
  }, [itemId, needed]);
  const [open, setOpen] = useKeptOpen(itemId);
  const [clamped, setClamped] = useState(false);
  const quote = useRef<HTMLDivElement>(null);
  // Whether the closed quote is cut short at three lines, measured again as the chat or the text
  // changes. Its "…" follows a word, never a stop.
  useLayoutEffect(() => {
    const element = quote.current;
    if (!element || open) return;
    let restore: (() => void) | null = null;
    const check = () => {
      restore?.();
      const cut = element.scrollHeight > element.clientHeight + 1;
      setClamped(cut);
      restore = cut ? trimClampEnd(element, 3) : null;
    };
    check();
    const observer = new ResizeObserver(check);
    observer.observe(element);
    return () => {
      observer.disconnect();
      restore?.();
    };
  }, [open, notice.quote]);
  const shown = useMemo(
    () => (notice.quote === null ? null : quoteImages(notice.quote)),
    [notice.quote],
  );
  // What a closed row shows: the reply's text as one paragraph, then its images' count.
  const preview = useMemo(
    () =>
      [quotePreview(shown?.text ?? ""), shown?.images ? imagesLine(shown.images) : ""]
        .filter(Boolean)
        .join("  \n"),
    [shown],
  );
  const word = shownWord ?? finishedWord(notice.state);
  // A failure in plain words; what it said, or its raw error, opens from the row.
  const plain = failed
    ? failureWords(
        notice.error ? notice.quote : agent?.status === "failed" ? agent.error : notice.quote,
      )
    : null;
  if (needed)
    return (
      <WaitingBlock
        label={`${chat.label} failed`}
        chat={chat}
        sessionId={notice.sessionId}
        failed
        todo={<span data-failure-words="">{plain}</span>}
        short={short}
        answers={<OpenChatAction sessionId={notice.sessionId} label="Open chat" />}
      />
    );
  // The reply as the agent wrote it, each line as written: Markdown would run a quote's lines
  // together. Images stay in the chat, which the row links to: counted here, never shown missing.
  const full = notice.quote !== null && (
    <div className="min-w-0 text-muted-foreground">
      {shown?.text && (
        <div data-finished-quote="" className="[&_p]:whitespace-pre-line">
          <AgentMarkdown>{shown.text}</AgentMarkdown>
        </div>
      )}
      {!!shown?.images && (
        <p className={shown.text ? "mt-2" : undefined}>{imagesLine(shown.images)}</p>
      )}
      {notice.cut && <p className="mt-2">Read the original chat for the full reply.</p>}
    </div>
  );
  const expandable = notice.quote !== null && (clamped || open || notice.cut || failed);
  const folded = notice.quote !== null && !open && (
    <div
      ref={quote}
      data-finished-quote={shown?.text ? "" : undefined}
      className={`line-clamp-3 min-w-0 text-muted-foreground ${expandable ? "cursor-pointer" : ""}`}
      onClick={(event) => {
        // A link in the text, or a selection being made, is not a request to open the row.
        if (!expandable || (event.target as Element).closest("a, button")) return;
        if (!window.getSelection()?.isCollapsed) return;
        setOpen(true);
      }}
    >
      <AgentMarkdown>{preview}</AgentMarkdown>
    </div>
  );
  return (
    <NoticeRow
      label={`${chat.label} ${word.toLowerCase()}`}
      mark={
        <NoticeMark state={finishedMark(agent, latest, failed, notice.state === "interrupted")} />
      }
      chat={chat}
      sessionId={notice.sessionId}
      word={word}
      toggle={expandable ? { open, onToggle: () => setOpen((v) => !v) } : null}
      copy={notice.quote}
    >
      {failed ? (
        <>
          <p data-failure-words="" className="text-muted-foreground">
            {plain}
          </p>
          {open && <div className="mt-2">{full}</div>}
        </>
      ) : open ? (
        full
      ) : (
        folded
      )}
    </NoticeRow>
  );
}

/**
 * A chat's paused queue. A chat's most recent paused notice, while the app still holds that chat's
 * queue paused with something in it, waits on the person (see `WaitingBlock`): how many
 * instructions wait, the chat's error in plain words when the daemon gave one, what is queued, and
 * "Review queue", which opens the chat where the queue is resumed. Every other paused notice, and
 * this one once the queue is resumed or emptied, is one quiet row: its chat, then "1 instruction
 * paused" (or "Queue paused" when the daemon's number cannot be read) at the right.
 */
function PausedRow({
  notice,
  chat,
  latest,
}: {
  notice: PausedNotice;
  chat: SupervisorReference;
  latest: boolean;
}) {
  const agent = useAgents().find((a) => a.id === notice.sessionId);
  // A path in its request as its open Overview row shows it.
  const short = shortPaths(null, agent);
  if (latest && queueNeedsReview(agent))
    return (
      <WaitingBlock
        label={`${chat.label} queue paused`}
        chat={chat}
        sessionId={notice.sessionId}
        todo={notice.count !== null ? waitingWords(notice.count) : "Queue paused"}
        note={
          notice.error && (
            <p data-failure-words="" className="text-muted-foreground">
              {failureWords(notice.error)}
            </p>
          )
        }
        short={short}
        answers={<OpenChatAction sessionId={notice.sessionId} label="Review queue" />}
      />
    );
  const word = pausedWords(notice.count);
  return (
    <NoticeRow
      label={`${chat.label} ${word.toLowerCase()}`}
      mark={<NoticeMark state="done" />}
      chat={chat}
      sessionId={notice.sessionId}
      word={word}
    />
  );
}

/**
 * A request a chat is waiting on (see `WaitingBlock`): what it is for in plain words, in full ink:
 * for a command, what Claude Code says it is for, else "Run a command"; a file request as its tool
 * beside the shortened path; a question as itself. Then how many instructions are queued behind it,
 * small and muted; what it asks, shown at once; and Allow once and Decline where it can be answered
 * here, a question's own answer under its choices, or "Open chat". Once answered, the daemon
 * rewrites the same item, and it becomes an answered row in the same place.
 */
function PendingBlock({
  itemId,
  notice,
  chat,
}: {
  itemId: string;
  notice: PendingNotice;
  chat: SupervisorReference;
}) {
  const folded = useContext(FoldedNotices);
  useEffect(() => {
    liveBlocks.add(itemId);
  }, [itemId]);
  const agent = useAgents().find((a) => a.id === notice.sessionId);
  // A path in its request as its open Overview row shows it.
  const short = shortPaths(null, agent);
  const request = agent?.pending.find((p) => p.id === notice.requestId);
  // The notice names a file by its name alone; the open request holds its path.
  const parts = notice.file && request?.kind === "approval" ? approvalParts(request) : null;
  const needs = notice.command
    ? { text: notice.action, code: true }
    : notice.file
      ? parts?.tool && parts.target && parts.path
        ? { verb: parts.tool, text: parts.target, path: true }
        : { verb: notice.file.tool, text: notice.file.name }
      : { text: notice.action };
  const word = pendingWord(notice.kind);
  // An approval leads in the same plain words as its Overview row and the Needs you dialog ("Wants
  // to run a command", or Claude Code's own words for it).
  const approval = notice.command || !!notice.file;
  const engine = agent?.engine ?? agent?.provider ?? "";
  const asked = useMemo(() => (request ? pendingNeeds(request, engine) : null), [request, engine]);
  const plain = approval ? requestWords(asked || { action: "Approve", ...needs }) : undefined;
  // In a fold, one quiet row: what it waits for, and no answers.
  if (folded)
    return (
      <NoticeRow
        label={`${chat.label} ${word.toLowerCase()}`}
        mark={<NoticeMark state="waiting" />}
        chat={chat}
        sessionId={notice.sessionId}
        word={word}
      >
        <p data-folded-waiting="" className="break-words text-foreground">
          {plain ?? notice.action}
        </p>
      </NoticeRow>
    );
  return (
    <WaitingBlock
      label={`${chat.label} ${word.toLowerCase()}`}
      chat={chat}
      sessionId={notice.sessionId}
      request={request ?? null}
      todo={plain ?? <ApprovalAction needs={needs} short={short} ink="text-foreground" />}
      note={
        notice.queued && (
          <p className="text-xs text-muted-foreground">{queuedWords(notice.queued)}</p>
        )
      }
      short={short}
      answers={
        notice.answerable ? (
          <WatchedApproval itemId={itemId} className="" outline />
        ) : request?.kind === "questions" ? null : (
          <OpenChatAction sessionId={notice.sessionId} label="Open chat" />
        )
      }
    />
  );
}

/**
 * The rows open folds hold, by notice ID. A run can also grow at its start (a paused queue above it
 * is resumed, or older messages load), which draws its fold anew under another first row; the new
 * fold starts open if the old one was. Closing a fold or leaving the chat forgets its rows.
 */
const openFolded = new Set<string>();

/**
 * A run of Supervisor's updates as one small muted line, folded and opened as a run of steps is:
 * answered requests ("3 approvals answered"), or the result rows a run holds above its latest ("8
 * earlier results", then, `named`, the chats they are from, cut where the line ends). Opened, its
 * rows are the timeline's own, at its edge. It keeps its first notice's id, and any row it held while
 * open, so it stays open as more join it.
 */
function NoticeFold({
  label,
  summary,
  items,
  named = false,
}: {
  label: string;
  summary: string;
  items: TimelineEntry[];
  named?: boolean;
}) {
  const references = useContext(SupervisorReferences);
  const chats = named ? earlierChats(items, (id) => answeredChat(references, id)?.label) : "";
  const [open, setOpen] = useState(() => items.some((item) => openFolded.has(item.id)));
  useEffect(() => {
    if (!open) return;
    for (const item of items) openFolded.add(item.id);
    return () => {
      for (const item of items) openFolded.delete(item.id);
    };
  }, [open, items]);
  return (
    <article aria-label={label} className="text-ui">
      <button
        type="button"
        onClick={() => {
          // Kept at once, not after the render: the Supervisor's answers can redraw the fold's row
          // in between, and it must come back open.
          for (const item of items) {
            if (open) openFolded.delete(item.id);
            else openFolded.add(item.id);
          }
          setOpen(!open);
        }}
        aria-expanded={open}
        className="mobile-tap-target flex max-w-full items-center gap-1 text-left text-xs text-muted-foreground transition-colors hover:text-foreground motion-reduce:transition-none"
      >
        <span className={chats ? "shrink-0" : "min-w-0 truncate"}>{summary}</span>
        {chats && (
          <>
            {" "}
            <span className="ml-1 min-w-0 truncate">{chats}</span>
          </>
        )}
        <ChevronRight
          className={`size-3 shrink-0 transition-transform motion-reduce:transition-none ${open ? "rotate-90" : ""}`}
        />
      </button>
      <Collapse open={open}>
        <div className="pt-3.5">
          <div data-collapse-rows className="space-y-3.5">
            <FoldedNotices value={true}>
              {items.map((item) => (
                <SupervisorNotice key={item.id} item={item} />
              ))}
            </FoldedNotices>
          </div>
        </div>
      </Collapse>
    </article>
  );
}

/**
 * A run of the same tool called back to back, as one row: its name, how many calls, and the
 * latest one's summary. Opening it lists the calls, each its usual row.
 */
function ToolGroup({
  first,
  items,
  live,
  animate,
}: {
  first: AgentItem;
  items: AgentItem[];
  live: boolean;
  animate: boolean;
}) {
  const [open, setOpen] = useState(false);
  const nameOf = useNameOf();
  const latest = items.at(-1) ?? first;
  const running = live && items.some((item) => item.status === "running");
  const animated = running && animate;
  const failed = items.filter((item) => item.status === "failed").length;
  const read = first.presentation?.type === "files";
  const Icon = first.presentation?.type === "search" ? Search : read ? Eye : Wrench;
  return (
    <article
      aria-label="Tool calls"
      aria-busy={running}
      className="overflow-hidden rounded-xl border border-transparent bg-muted/50"
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left"
      >
        {animated ? <BrailleSpinner /> : <Icon className="size-4 shrink-0 text-muted-foreground" />}
        <span className={`shrink-0 text-sm font-medium ${animated ? "agent-shimmer" : ""}`}>
          {read ? "Read" : toolDisplayName(first.title)}
        </span>
        <span className="shrink-0 text-sm text-muted-foreground tabular-nums">
          {items.length} {read ? "files" : "calls"}
        </span>
        <span
          className={`min-w-0 flex-1 truncate text-sm text-muted-foreground ${animated ? "agent-shimmer" : ""}`}
        >
          {open ? "" : toolSummary(latest, nameOf)}
        </span>
        {failed > 0 && <span className="text-xs text-muted-foreground">{failed} failed</span>}
        <ChevronRight
          className={`size-3 shrink-0 transition-transform ${open ? "rotate-90" : ""}`}
        />
      </button>
      {open && (
        <div className="space-y-1.5 border-t p-1.5">
          {items.map((item) => (
            <TimelineItem key={item.id} item={item} live={live} animate={animate} />
          ))}
        </div>
      )}
    </article>
  );
}

/** Reasoning is context, not output: one quiet line that opens to the full summary. */
function Thinking({
  item,
  running,
  animate,
}: {
  item: AgentItem;
  running: boolean;
  animate: boolean;
}) {
  const [open, setOpen] = useState(false);
  const preview = thinkingPreview(item.text);
  const expandable = thinkingExpandable(item.text);
  return (
    <article
      aria-label="Thinking summary"
      aria-busy={running}
      data-tool-status={item.status}
      className="agent-thinking text-sm text-muted-foreground"
    >
      <button
        type="button"
        disabled={!expandable}
        onClick={() => setOpen((value) => !value)}
        aria-expanded={expandable ? open : undefined}
        className="flex max-w-full items-center py-0.5 pr-2 text-left transition-colors enabled:hover:text-foreground"
      >
        {/* The chevron right after the words, as on a step row (see StepRow); the button's end
            padding keeps the gap it gave up clickable. */}
        <span className="flex min-w-0 items-center gap-2">
          <Brain className="size-3.5 shrink-0" />
          <span className={`shrink-0 ${running && animate ? "agent-shimmer" : ""}`}>
            {running ? "Thinking" : "Thought"}
          </span>
          {!open && preview && <span className="min-w-0 truncate opacity-75">{preview}</span>}
        </span>
        {expandable && (
          <ChevronRight
            className={`size-3 shrink-0 transition-transform ${open ? "rotate-90" : ""}`}
          />
        )}
      </button>
      {open && expandable && (
        <div className="mt-1 ml-[7px] border-l pl-4">
          <AgentMarkdown>{thinkingText(item.text)}</AgentMarkdown>
        </div>
      )}
    </article>
  );
}
