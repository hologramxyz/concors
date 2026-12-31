import type { AgentItem, McpAppView } from "@concors/protocol";
import type { TimelineEntry } from "./thinking";
import { parseToolTitle, toolDisplayName } from "./tool-label";

/** Tool rows and the activity disclosure are derived from the timeline without changing history. */

export type StepKind =
  "tool" | "command" | "read" | "create" | "edit" | "search" | "web" | "thinking";

const WEB_TOOLS = new Set(["search the web", "websearch", "web_search", "webfetch", "web_fetch"]);

export function stepKind(item: AgentItem): StepKind | undefined {
  if (item.kind !== "tool") return undefined;
  const type = item.presentation?.type;
  if (type === "thinking") return "thinking";
  if (type === "shell") return "command";
  if (type === "files") {
    if (item.presentation?.fileOperation === "read") return "read";
    const files = item.presentation?.files ?? [];
    const created = createdPaths(item);
    return files.length && files.every((file) => created.has(file.path)) ? "create" : "edit";
  }
  if (type === "search")
    return WEB_TOOLS.has(parseToolTitle(item.title).tool.toLowerCase()) ? "web" : "search";
  if (type === "mcp" || type === undefined) return "tool";
  return undefined;
}

const NONE: ReadonlySet<string> = new Set();
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

/**
 * The files an edit call made new. The presentation says only "edit", but the call's details
 * keep what the agent reported: Claude's Write answers with `type: "create"` (or "update" when the
 * file was there), and Codex marks each added file's change `kind: { type: "add" }`. Other agents
 * do not say, so their calls read as edits.
 */
export function createdPaths(item: AgentItem): ReadonlySet<string> {
  const data = item.presentation;
  if (data?.type !== "files" || data.fileOperation === "read") return NONE;
  // Most edits name neither, and their details can be long: skip parsing them.
  if (!/"(?:create|add)"/.test(item.detail)) return NONE;
  let detail: Record<string, unknown>;
  try {
    detail = record(JSON.parse(item.detail));
  } catch {
    return NONE;
  }
  if (record(record(detail["output"])["details"])["type"] === "create")
    return new Set((data.files ?? []).map((file) => file.path));
  const changes = Array.isArray(detail["changes"]) ? detail["changes"].map(record) : [];
  return new Set(
    changes
      .filter((change) => {
        const kind = change["kind"];
        return kind === "add" || record(kind)["type"] === "add";
      })
      .map((change) => change["path"])
      .filter((path): path is string => typeof path === "string"),
  );
}

/** The mark of a request the person turned down, which its step row reads as its verb. */
export const DECLINED = "Declined";

/**
 * "Allowed once" for a permission the user granted, "Declined" for one they turned down (the
 * daemon saves the Decline button's label, or "Dismissed"); nothing for a cancelled turn, which
 * stays a line of its own.
 */
export function approvalMark(item: AgentItem): string | undefined {
  if (item.kind !== "system" || item.title !== "Permission") return undefined;
  const text = item.text.trim();
  const allow = /^Allow\s+(.+)$/i.exec(text);
  if (allow) return `Allowed ${allow[1]}`;
  if (/^(Decline|Dismiss)/i.test(text)) return DECLINED;
  return /^(Approve|Apply)/i.test(text) ? "Approved" : undefined;
}

/** Calls that can stop for a permission. Reads and code searches seldom do. */
const ASKS: ReadonlySet<StepKind> = new Set(["command", "create", "edit", "web", "tool"]);

/**
 * Which step each granted permission was for. A permission line names no call: it is saved when
 * the user answers, after the call it was for, and the agent asks in the order it made its calls.
 * So each answer goes to the oldest call since the last message that still has none, or, when no
 * such call came first, to the next step.
 */
function approvals(items: readonly AgentItem[], waiting: ReadonlySet<string>) {
  const marks = new Map<string, string>();
  const used = new Set<string>();
  let asked: AgentItem[] = [];
  let early: { id: string; mark: string }[] = [];
  let turn: string | undefined;
  for (const item of items) {
    if (item.turnId !== turn || item.kind === "user" || item.kind === "assistant") {
      asked = [];
      early = [];
      turn = item.turnId;
    }
    const mark = approvalMark(item);
    if (mark) {
      const call = asked.shift();
      if (call) {
        marks.set(call.id, mark);
        used.add(item.id);
      } else early.push({ id: item.id, mark });
      continue;
    }
    const kind = stepKind(item);
    if (!kind || kind === "thinking" || waiting.has(item.id)) continue;
    const answer = early.shift();
    if (answer) {
      marks.set(item.id, answer.mark);
      used.add(answer.id);
    } else if (ASKS.has(kind)) asked.push(item);
  }
  return { marks, used };
}

/** Keep approval cards in the timeline while annotating the calls whose requests settled. */
export function activitySteps(
  view: readonly TimelineEntry[],
  waiting: ReadonlySet<string>,
  cardOf: (item: AgentItem) => McpAppView | null = () => null,
): TimelineEntry[] {
  const flat = view.flatMap((entry) => entry.group ?? [entry]);
  const { marks, used } = approvals(flat, waiting);
  return flat
    .filter((item) => !used.has(item.id))
    .map((item) => {
      const approval = marks.get(item.id);
      // A call with a card stays in view: the card is its result, not a step on the way to one.
      const card = cardOf(item);
      const kind = stepKind(item);
      const quiet = !card && kind && kind !== "thinking" && !waiting.has(item.id);
      if (!approval && !quiet && !card) return item;
      return {
        ...item,
        ...(approval ? { approval } : {}),
        ...(quiet ? { quiet: true } : {}),
        ...(card ? { card } : {}),
      };
    });
}

export function isActivityStep(item: TimelineEntry): boolean {
  return !!item.quiet || item.presentation?.type === "thinking";
}

/** Whether a run of folded steps shows as one line that sums them ("Ran 2 commands"): two calls up. */
export function summedRun(rows: readonly TimelineEntry[]): boolean {
  return rows.filter((row) => stepKind(row) !== "thinking").length >= 2;
}

/** A call or thought, folded or still waiting on an answer: what an activity row holds. */
function isAction(row: TimelineEntry): boolean {
  return isActivityStep(row) || stepKind(row) !== undefined;
}

/**
 * Keep a turn's calls together, including failures and retries. The span keeps
 * intervening messages and cards in order so the renderer can leave them visible.
 */
export function groupTurnActivity(rows: readonly TimelineEntry[]): TimelineEntry[] {
  const view: TimelineEntry[] = [];
  let start = 0;
  for (let head = rows[start]; head; head = rows[start]) {
    const turnId = head.turnId;
    let end = start;
    let first = -1;
    let anchor: TimelineEntry | undefined;
    let last = -1;
    let called = false;
    for (let row: TimelineEntry | undefined = head; row; row = rows[end]) {
      // Supervisor watches can post a system notice under their own turn while this turn runs.
      if (row.turnId !== turnId && (first === -1 || row.kind !== "system")) break;
      // A call that waits on an answer stays in the span it ran in, so the row keeps naming it.
      if (isAction(row)) {
        if (!anchor) {
          first = end;
          anchor = row;
        }
        last = end;
        called ||= stepKind(row) !== "thinking" && row.presentation?.type !== "thinking";
      }
      end += 1;
    }
    // A turn that has only thought so far has nothing to say it did: its thoughts show as they are.
    if (!anchor || !called) view.push(...rows.slice(start, end));
    else {
      view.push(
        ...rows.slice(start, first),
        { ...anchor, id: `activity:${anchor.id}`, activity: rows.slice(first, last + 1) },
        ...rows.slice(last + 1, end),
      );
    }
    start = end;
  }
  return view;
}

/** A successful answer alone does not resolve a failed tool call. Only match an exact
 * command in the same working directory and turn. Display labels and truncated commands
 * are ambiguous. Count one successful retry even after several attempts. */
export function activityOutcome(rows: readonly TimelineEntry[]) {
  const pending = new Map<string, number>();
  let commands = 0;
  let other = 0;
  let recovered = 0;
  for (const item of rows) {
    if (!item.quiet || item.approval === DECLINED) continue;
    const shell = item.presentation;
    if (shell?.type !== "shell") {
      if (item.status === "failed") other++;
      continue;
    }
    if (item.status !== "failed" && (!pending.size || item.status !== "completed")) continue;
    const command = shell.command;
    const key =
      command?.trim() && command !== "Command" && command.length < 16000
        ? JSON.stringify([item.sessionId, item.turnId, shell.cwd, command])
        : undefined;
    if (item.status === "failed") {
      commands++;
      if (key) pending.set(key, (pending.get(key) ?? 0) + 1);
    } else if (key) {
      const attempts = pending.get(key);
      if (!attempts || (exitCode(item) ?? 0) !== 0) continue;
      commands -= attempts;
      pending.delete(key);
      recovered++;
    }
  }
  const failures = other + commands;
  const noun = other ? "step" : "command";
  return {
    failure: failures ? `${failures} ${noun}${failures === 1 ? "" : "s"} failed` : undefined,
    recovery: recovered
      ? `${recovered} ${recovered === 1 ? "retry" : "retries"} succeeded`
      : undefined,
  };
}

/** Whether every call in `rows` is a command and every one failed, so the failure says it all. */
export function onlyFailedCommands(rows: readonly TimelineEntry[]): boolean {
  const calls = rows.filter((row) => {
    const kind = stepKind(row);
    return !!kind && kind !== "thinking";
  });
  return (
    calls.length > 0 &&
    calls.every(
      (call) =>
        stepKind(call) === "command" && call.status === "failed" && call.approval !== DECLINED,
    )
  );
}

/**
 * Distinct files for reads, new files and edits, calls for the rest; reasoning is not counted.
 * A file the run made new counts as created even when a later call edits it. An edit that failed
 * or was stopped changed nothing, so it is not counted.
 */
export function stepCounts(steps: readonly AgentItem[]): Map<StepKind, number> {
  const files = new Map<StepKind, Set<string>>();
  const counts = new Map<StepKind, number>();
  const add = (kind: StepKind, path: string) =>
    files.set(kind, (files.get(kind) ?? new Set<string>()).add(path));
  for (const item of steps) {
    const kind = stepKind(item);
    if (!kind || kind === "thinking") continue;
    if (kind === "read" || kind === "edit" || kind === "create") {
      if (kind !== "read" && (item.status === "failed" || item.status === "interrupted")) continue;
      const created = createdPaths(item);
      const paths = item.presentation?.files?.map((file) => file.path) ?? [];
      for (const path of paths.length ? paths : [item.text])
        add(kind === "read" ? "read" : created.has(path) ? "create" : "edit", path);
    } else counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  const created = files.get("create");
  if (created) for (const path of created) files.get("edit")?.delete(path);
  for (const [kind, set] of files) if (set.size) counts.set(kind, set.size);
  return counts;
}

const ORDER: StepKind[] = ["tool", "command", "read", "create", "edit", "search", "web"];

function phrase(kind: StepKind, n: number, first: boolean): string {
  const plural = (one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const verb = (word: string) => (first ? word : word.toLowerCase());
  switch (kind) {
    case "command":
      return `${verb("Ran")} ${plural("command", "commands")}`;
    case "read":
      return `${verb("Read")} ${plural("file", "files")}`;
    case "create":
      return `${verb("Created")} ${plural("file", "files")}`;
    case "edit":
      return `${verb("Edited")} ${plural("file", "files")}`;
    case "web":
      return `${verb("Searched")} the web ${plural("time", "times")}`;
    case "search":
      return `${verb("Searched")} the code ${plural("time", "times")}`;
    default:
      return `${verb("Used")} ${plural("tool", "tools")}`;
  }
}

function list(parts: string[]): string {
  return parts.length < 2
    ? (parts[0] ?? "")
    : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}

/**
 * "Ran 2 commands and edited 1 file". Up to three kinds are named; past that, the two largest,
 * then the rest as a count: "Edited 2 files, searched the web 2 times and 4 more".
 */
export function stepSummary(steps: readonly AgentItem[]): string {
  const counts = stepCounts(steps);
  const kinds = ORDER.filter((kind) => counts.get(kind));
  const count = (kind: StepKind) => counts.get(kind) ?? 0;
  if (kinds.length <= 3) return list(kinds.map((kind, i) => phrase(kind, count(kind), i === 0)));
  // A stable sort keeps the fixed order between kinds of the same size.
  const sorted = [...kinds].sort((x, y) => count(y) - count(x));
  const more = sorted.slice(2).reduce((sum, kind) => sum + count(kind), 0);
  const named = sorted.slice(0, 2).map((kind, i) => phrase(kind, count(kind), i === 0));
  return list([...named, `${more} more`]);
}

/** "+12 −3" for an edit, from its unified diff. */
export function diffStat(diff: string): { added: number; removed: number } {
  let added = 0;
  let removed = 0;
  for (const line of diff.split("\n")) {
    if (line.startsWith("+") && !line.startsWith("+++")) added++;
    else if (line.startsWith("-") && !line.startsWith("---")) removed++;
  }
  return { added, removed };
}

/** A failed command's exit code: as the daemon reported it, else from the output's own line. */
export function exitCode(item: AgentItem): number | undefined {
  const code = item.presentation?.exitCode;
  if (typeof code === "number") return code;
  const line = /^Exit code:?\s*(-?\d+)\s*$/im.exec(item.detail);
  return line ? Number(line[1]) : undefined;
}

const EXIT_LINE = /^Exit code:?\s*-?\d+$/i;
/** Test runners' totals ("ℹ fail 1", "# fail 1", "Tests: 1 failed") and headers say no more. */
const TALLY =
  /^(?:[ℹ#]\s*)?(?:tests?|test files|suites?|pass(?:ed)?|fail(?:ed|ures)?|cancelled|skipped|todo|duration_ms)\b[\s:]*\d/i;
const HEADER = /^[✖✗×]?\s*failing tests:?$/i;
const ASSERTION = /\bassert|\bexpected\b|\breceived\b|!==/i;
const FAILURE =
  /error|fail|✗|✖|×|no such file|not found|cannot|can't|denied|not permitted|unknown option/i;
/**
 * A program's own complaint, as it prints it on stderr: "cat: a.json: No such file or
 * directory", "ls: cannot access 'x'". stdout and stderr reach the app as one text, so this is
 * how a line from stderr is told apart.
 */
const COMPLAINT = /^[\w.-]+: .+: \S/;
/** A listing's lines, which a command prints on success: "total 16", "drwxr-xr-x  3 me  staff". */
const LISTING = /^total \d+$|^[bcdlps-][rwxsStT-]{9}[@+.]?\s/;

/**
 * The line of a failed call's output that says what went wrong. A program's complaint on stderr
 * comes first; then a test's assertion (what it expected and got); then the first line that names
 * an error or failure; then the first line of output. The folder a command ran in, its exit code,
 * stack frames, a listing and a test runner's totals never say what failed. A line that only
 * introduces the next ("Expected values to be strictly equal:") is read together with it.
 */
export function firstErrorLine(item: AgentItem): string {
  const cwd = item.presentation?.cwd?.trim();
  const lines = item.detail
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && line !== cwd && !EXIT_LINE.test(line));
  const useful = lines.filter(
    (line) => !TALLY.test(line) && !HEADER.test(line) && !LISTING.test(line) && !/^at\s/.test(line),
  );
  const at = [
    useful.findIndex((line) => COMPLAINT.test(line) && FAILURE.test(line)),
    useful.findIndex((line) => ASSERTION.test(line)),
    useful.findIndex((line) => FAILURE.test(line)),
  ].find((index) => index >= 0);
  if (at === undefined) return useful[0] ?? lines.find((line) => !LISTING.test(line)) ?? "";
  const line = useful[at] ?? "";
  const next = useful[at + 1];
  if (!line.endsWith(":") || !next) return line;
  // Node's "AssertionError [ERR_ASSERTION]: " only names the kind; what follows says what failed.
  return `${line.replace(/^AssertionError(?: \[\w+\])?: /, "")} ${next}`;
}

/**
 * A command's output as its opened details show it: without the "Exit code N" line agents put
 * first (Claude) or last (Codex), since the step's line already shows how it ended.
 */
export function shellOutput(detail: string): string {
  const lines = detail.split("\n");
  if (EXIT_LINE.test(lines[0]?.trim() ?? "")) lines.shift();
  if (EXIT_LINE.test(lines.at(-1)?.trim() ?? "")) lines.pop();
  return lines.join("\n");
}

/** A command's first line, with "…" when more follow (a heredoc, a script): the rest is in its details. */
export function commandLine(command: string): string {
  const [first = "", ...rest] = command.trim().split("\n");
  return rest.length ? `${first.trimEnd()} …` : first;
}

/** The command preview, file, query or tool name displayed next to the verb. */
export function stepTarget(
  item: AgentItem,
  kind: StepKind,
  short: (path: string) => string = (path) => path,
): string {
  if (kind === "command")
    return commandLine(item.presentation?.command ?? item.text) || "a command";
  if (kind === "read" || kind === "edit" || kind === "create") {
    const files = item.presentation?.files ?? [];
    if (files.length > 1) return `${short(files[0]?.path ?? "")} and ${files.length - 1} more`;
    return short(files[0]?.path ?? item.text);
  }
  if (kind === "tool") return toolDisplayName(item.title);
  return item.text;
}
