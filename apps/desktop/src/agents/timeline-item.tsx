import { DiffLines } from "@/agents/pending-input";
import { ChatMessage } from "./chat-message";
import {
  memo,
  useContext,
  useId,
  useLayoutEffect,
  useRef,
  type ReactNode,
  type RefObject,
} from "react";
import { ArrivalsContext } from "@/team/arrivals";
import { usePacedText } from "@/team/paced-text";
import { FileLinkContext } from "@/files/context";
import { formatDuration } from "./duration";
import { extractToolCallFilePath } from "./paseo/extract-tool-call-file-path";
import { useState } from "react";
import { ChevronRight, FileCode, GitFork, Terminal, Wrench, XCircle } from "lucide-react";
import { AgentMarkdown, CopyButton } from "./markdown";
import { PlanProgress } from "./plan-progress";
import { SubAgentCard } from "./sub-agent-card";
import { McpAppCard } from "./mcp-app-card";
import { BrailleSpinner } from "./activity";
import { Collapse } from "@/components/ui/collapse";
import { Reveal } from "@/components/ui/reveal";
import { OverlayScroll } from "./overlay-scrollbar";
import { Brain, Eye, Globe, Search, Pencil } from "lucide-react";
import { resolveToolCallIconName } from "./paseo/tool-call-icon-name";
import type { AgentItem } from "@concors/protocol";
import { buildToolCallDisplayModel } from "./paseo/tool-call-display";
import type { ToolCallDetail } from "./paseo/agent-types";
import { hasMeaningfulToolCallDetail } from "./paseo/tool-call-detail-state";
import { thinkingExpandable, thinkingPreview, thinkingText } from "./thinking";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import type { TimelineEntry } from "./thinking";
import { LIVE_VERBS } from "./turn-status";
import { promptSourceLabel } from "./prompt-source";
import { commandSummary, toolDisplayName, toolSummary } from "./tool-label";
import { useShortPath } from "./short-path";
import { ShellCommand } from "./shell-command";
import { cn } from "@/lib/utils";
import { sameRow } from "./stable-rows";
import type { TurnFile } from "./turn-files";
import { sameSpot, type BubbleSpot } from "./bubble-groups";
import { BubbleMessage } from "./bubble-message";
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

/**
 * A message of an agent's chat. A reply is written out however it came (usePacedText): one that
 * arrives whole at the foot starts from its first word, and its actions wait for the last one.
 * History and your own messages are shown as they are.
 */
function WrittenMessage({
  item,
  running,
  copy,
  actions,
  children,
}: {
  item: TimelineEntry;
  running: boolean;
  copy: boolean;
  actions: ReactNode;
  children: ReactNode;
}) {
  const arrivals = useContext(ArrivalsContext);
  const reply = item.kind === "assistant";
  const arriving =
    (reply &&
      arrivals?.arrives({
        id: item.id,
        createdAt: item.createdAt,
        text: item.text,
        fromBot: true,
      })) ??
    false;
  const written = usePacedText(item.text, arriving, reply ? item.id : undefined);
  return (
    <ChatMessage
      kind={item.kind === "user" ? "user" : "assistant"}
      text={reply ? written.text : item.text}
      item={item}
      copy={copy && !written.writing}
      written={reply}
      writing={reply && (running || written.writing)}
      actions={!written.writing && actions}
    >
      {children}
    </ChatMessage>
  );
}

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
    sameSpot(before.spot, next.spot) &&
    before.onFork === next.onFork &&
    before.forkDisabled === next.forkDisabled &&
    before.files === next.files,
);
function sentTime(at: string) {
  return new Date(at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

const SHOWN_FILES = 3;
/** The files a turn edited, under its last reply: each opens the file, as a path in the reply does. */
function TurnFileChips({ files }: { files: readonly TurnFile[] }) {
  const openFile = useContext(FileLinkContext);
  const short = useShortPath();
  const more = files.length - SHOWN_FILES;
  return (
    <ul
      aria-label="Files changed"
      className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-1"
    >
      {files.slice(0, SHOWN_FILES).map((file) => {
        const open = openFile?.(file.path) ?? null;
        const name = file.path.split(/[\\/]/).pop() || file.path;
        const label = (
          <>
            <FileCode className="size-ds-icon-xs shrink-0 text-fg-secondary" aria-hidden="true" />
            <span className="truncate">{name}</span>
            {file.added > 0 && <span className="text-status-success">+{file.added}</span>}
            {file.removed > 0 && <span className="text-status-danger">−{file.removed}</span>}
          </>
        );
        const chip =
          "inline-flex h-6 max-w-48 items-center gap-1 rounded-ds-pill bg-fill-control px-2 text-xs";
        return (
          <li key={file.path} className="min-w-0" title={short(file.path)}>
            {open ? (
              <button type="button" className={cn(chip, "hover:bg-fill-active")} onClick={open}>
                {label}
              </button>
            ) : (
              <span className={chip}>{label}</span>
            )}
          </li>
        );
      })}
      {more > 0 && <li className="text-xs text-muted-foreground">+{more} more</li>}
    </ul>
  );
}

function TimelineItemRow({
  item,
  workedFor,
  live,
  animate = true,
  final = true,
  spot,
  onFork,
  forkDisabled = false,
  files,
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
  /** Set in a bot's conversation, whose messages are bubbles: where this one sits among them. */
  spot?: BubbleSpot | undefined;
  /** Set on a turn's last reply when the chat can be forked from there. */
  onFork?: ((turnId: string) => void) | undefined;
  /** The fork button stays in place but can't be used, as during a quick workspace save. */
  forkDisabled?: boolean;
  /** On a turn's last reply: the files the turn edited. */
  files?: readonly TurnFile[] | undefined;
}) {
  const [open, setOpen] = useState(false);
  // A tool card's summary line, to tell when its command is cut off (set only for a tool card).
  const summary = useRef<HTMLSpanElement>(null);
  const cut = useCutOff(summary, open);
  const data = item.presentation;
  const running = live && item.status === "running";
  const animated = running && animate;
  if (item.quiet) return <StepRow item={item} live={live} animate={animate} />;
  if (item.group)
    return <ToolGroup first={item} items={item.group} live={live} animate={animate} />;
  if (item.kind === "user" || item.kind === "assistant") {
    // A turn under a second has no time worth showing; the activity row drops "0s" the same way.
    const worked = workedFor === "0s" ? undefined : workedFor;
    if (spot)
      return (
        <BubbleMessage
          item={item}
          spot={spot}
          working={live}
          worked={worked}
          running={running}
          final={final}
          onFork={onFork}
          forkDisabled={forkDisabled}
        />
      );
    return (
      <WrittenMessage
        item={item}
        running={running}
        copy={item.kind === "assistant" && !running && final}
        actions={
          item.kind === "assistant" &&
          !running &&
          (onFork || worked || final) && (
            <>
              {onFork && (
                <SidebarTooltip place="above" content="Fork from here">
                  <button
                    type="button"
                    aria-label="Fork from here"
                    disabled={forkDisabled}
                    className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                    onClick={() => onFork(item.turnId)}
                  >
                    <GitFork className="size-ds-icon-xs" />
                  </button>
                </SidebarTooltip>
              )}
              {worked && <span className="text-xs text-muted-foreground">Worked for {worked}</span>}
              {final && (
                <time dateTime={item.createdAt} className="text-xs text-muted-foreground">
                  {sentTime(item.createdAt)}
                </time>
              )}
              {final && files && files.length > 0 && <TurnFileChips files={files} />}
            </>
          )
        }
      >
        {promptSourceLabel(item) && (
          <p className="mb-1 flex flex-wrap gap-x-ds-2 text-xs text-fg-secondary">
            {promptSourceLabel(item)?.map((part) => (
              <span key={part}>{part}</span>
            ))}
          </p>
        )}
      </WrittenMessage>
    );
  }
  if (data?.type === "plan" || item.kind === "plan") return <PlanProgress item={item} />;
  if (data?.type === "thinking")
    return <Thinking item={item} running={running} animate={animate} />;
  if (data?.type === "sub_agent") return <SubAgentCard item={item} running={running} />;
  if (item.card) return <McpAppCard item={item} view={item.card} running={running} />;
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
      <article className="flex items-center gap-2 text-sm text-muted-foreground">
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
          <XCircle className="size-ds-icon-sm shrink-0 text-status-danger-mark" />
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
            : (display.summary ?? toolSummary(item))}
        </span>
        {item.status === "failed" || item.status === "interrupted" ? (
          <span className="text-xs text-muted-foreground">{item.status}</span>
        ) : null}
        {hasDetails && (
          <ChevronRight
            className={`size-ds-icon-xs shrink-0 transition-transform duration-(--ds-motion-duration-quick) ease-ds-move motion-reduce:transition-none ${open ? "rotate-90" : ""}`}
          />
        )}
      </button>
      <Reveal show={open}>
        <StepDetails
          item={item}
          running={running}
          shown={detail.type === "shell" ? commandSummary(detail.command) : null}
          cut={cut}
          className="border-t"
        />
      </Reveal>
    </article>
  );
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
      className={`relative min-w-0 truncate rounded-sm text-left focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-none ${FILE_LINK}`}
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
  const extra =
    kind === "tool"
      ? toolSummary(item)
      : kind === "command" && !declined
        ? item.presentation?.description?.trim()
        : "";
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
        <XCircle className="size-ds-icon-sm shrink-0 text-status-danger-mark" />
      ) : (
        <Icon className="size-ds-icon-sm shrink-0 text-fg-secondary" />
      )}
      <span className={`shrink-0 text-muted-foreground ${animated ? "agent-shimmer" : ""}`}>
        {declined ? DECLINED : (running ? LIVE_VERBS : STEP_VERBS)[kind]}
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
          {stat.added > 0 && <span className="text-status-success">+{stat.added}</span>}
          {stat.removed > 0 && <span className="text-status-danger">−{stat.removed}</span>}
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
      className={`size-ds-icon-xs shrink-0 text-fg-secondary transition-transform duration-(--ds-motion-duration-quick) ease-ds-move motion-reduce:transition-none ${open ? "rotate-90" : ""}`}
    />
  );
  return (
    <article
      aria-label="Tool call"
      data-tool-status={item.status}
      className="text-xs leading-[16px]"
    >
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
            className="absolute inset-0 rounded-sm focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-none"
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
                  {stepTarget(item, kind, short)}
                </span>
              )}
              {rest}
            </span>
            {chevron}
          </span>
        </button>
      )}
      <Reveal show={!!error && !open}>
        <p className="ml-[22px] truncate font-mono text-xs text-muted-foreground">{error}</p>
      </Reveal>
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
          {open ? "" : toolSummary(latest)}
        </span>
        {failed > 0 && <span className="text-xs text-muted-foreground">{failed} failed</span>}
        <ChevronRight
          className={`size-ds-icon-xs shrink-0 transition-transform duration-(--ds-motion-duration-quick) ease-ds-move motion-reduce:transition-none ${open ? "rotate-90" : ""}`}
        />
      </button>
      <Reveal show={open}>
        <div className="space-y-1.5 border-t p-1.5">
          {items.map((item) => (
            <TimelineItem key={item.id} item={item} live={live} animate={animate} />
          ))}
        </div>
      </Reveal>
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
        className="flex max-w-full items-center py-0.5 pr-ds-2 text-left text-xs leading-[16px] transition-colors enabled:hover:text-fg-primary"
      >
        {/* The chevron right after the words, as on a step row (see StepRow); the button's end
            padding keeps the gap it gave up clickable. */}
        <span className="flex min-w-0 items-center gap-2">
          <Brain className="size-ds-icon-sm shrink-0" />
          <span className={`shrink-0 ${running && animate ? "agent-shimmer" : ""}`}>
            {running ? "Thinking" : "Thought"}
          </span>
          {!open && preview && <span className="min-w-0 truncate opacity-75">{preview}</span>}
        </span>
        {expandable && (
          <ChevronRight
            className={`size-ds-icon-xs shrink-0 transition-transform duration-(--ds-motion-duration-quick) ease-ds-move motion-reduce:transition-none ${open ? "rotate-90" : ""}`}
          />
        )}
      </button>
      <Reveal show={open && expandable}>
        <div className="mt-1 ml-[7px] border-l pl-4">
          <AgentMarkdown>{thinkingText(item.text)}</AgentMarkdown>
        </div>
      </Reveal>
    </article>
  );
}
