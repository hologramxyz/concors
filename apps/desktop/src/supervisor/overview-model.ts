import {
  roleAtLeast,
  sessionRole,
  type AccessGrant,
  type AgentInfo,
  type Person,
  type SupervisorBrief,
  type SupervisorDelivery,
  type WorkspaceSnapshot,
} from "@concors/protocol";
import { approvalDetails } from "@/agents/approval-details";
import { approvalParts, approvalSummary, field } from "@/agents/approval-summary";
import { closedChatIds } from "@/agents/closed-chats";
import { chatState } from "@/workspace/sidebar-rows";
import { briefLine } from "./brief";
import { shortenPaths } from "./card-path";
import { waitingWords } from "./paused-notice";

/**
 * Overview lists sessions, not tasks: one row each, under the group a person acts on, saying what
 * it needs and what it last said, so nobody has to open sessions one by one to triage them. A
 * question, approval, unseen failure or paused queue with instructions waiting needs you, as the
 * Supervisor chat marks them; a reply in progress or queued work is working; a finished session
 * that left files changed and not yet committed is ready for review; everything else that has
 * replied, in an open tab or sent work by Supervisor, is done. Chats that never replied stay out,
 * and so do closed chats (no open pane shows them) unless they need you or Supervisor sent them
 * work: someone who closed a chat is done with it, but an agent waiting on a person must not be
 * left stuck where nobody looks.
 */
export type OverviewGroup = "Needs you" | "Working" | "Ready for review" | "Done";
export const overviewGroups: readonly OverviewGroup[] = [
  "Needs you",
  "Working",
  "Ready for review",
  "Done",
];
/** Done is history: the most recent rows are what is worth a glance beside the chat. */
export const DONE_LIMIT = 20;
/**
 * How long a finish stays in Done's view. Older ones fold under Earlier, so sessions from past
 * days do not pile up over today's, while one nobody has opened yet stays in view however old.
 */
export const RECENT_MS = 24 * 60 * 60 * 1000;

export interface OverviewRow {
  agent: AgentInfo;
  group: OverviewGroup;
  /**
   * What the person must do, in full: approve a request, answer a question, look at a failure.
   * `code` marks a command, shown as code rather than prose. A request a tool makes on a file or
   * address has `verb` (the tool) apart from `text` (what it acts on, in full), so the two can be
   * set side by side without a separator; `path` says `text` is a file, which the row shortens.
   */
  needs: {
    action: string;
    text: string;
    code?: boolean;
    verb?: string;
    path?: boolean;
    description?: string;
  } | null;
  /** The gist of its latest reply: progress while it works, the outcome once it is done. */
  update: string;
  /**
   * The current turn's last reply as the agent wrote it, from its brief, cut at the brief's limit:
   * what it said before it asked or failed. Empty until the brief arrives or when it said nothing.
   */
  reply: string;
  /**
   * What the current turn was asked. Supervisor's latest instruction stands in until the turn's
   * brief arrives, or on a daemon without briefs, though it may belong to an earlier turn.
   */
  task: string;
  /** Follow-ups waiting behind the current turn. */
  queued: number;
  /** A seen finish from before the last day, folded under Earlier in Done. */
  earlier: boolean;
  updatedAt: string;
}

export function reviewKey(row: OverviewRow) {
  return row.agent.pending[0]?.id ?? `${row.agent.id}:${row.agent.turnId ?? ""}`;
}

/**
 * An approval's review card title: the short form of what it asks. The request's own words when it
 * has them, else its tool and the file's name alone ("Write CHECKLIST.md") or the command it would
 * run ("Run pnpm test"). Never the row's "Approve:" or a full path: the request box under it shows
 * where. Null for anything but an approval, whose title stays the row's.
 */
export function reviewTitle(row: OverviewRow, roots: readonly string[]): string | null {
  const { needs } = row;
  if (!needs || row.agent.pending[0]?.kind !== "approval") return null;
  // Codex can give the tool's name as the reason, which is no words of its own.
  if (needs.description && needs.description !== needs.verb)
    return shortenPaths(needs.description, roots);
  const name = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;
  if (needs.verb)
    return `${needs.verb} ${needs.path ? name(needs.text) : shortenPaths(needs.text, roots)}`;
  if (needs.code) return `Run ${shortenPaths(needs.text, roots)}`;
  return shortenPaths(needs.text, roots) || null;
}

/**
 * Every Needs you row has a review card, so the card's count is always the group's: a request, a
 * failure and a paused queue each show what they can, and any of them opens its chat.
 */
export function canReview(row: OverviewRow) {
  return row.group === "Needs you";
}

/** Sessions in the machine's workspaces, open or closed: what Overview lists and its button counts. */
export function workspaceAgents(agents: readonly AgentInfo[], workspace: WorkspaceSnapshot | null) {
  const projects = new Set(
    [...(workspace?.projects ?? []), ...(workspace?.closedProjects ?? [])].map((p) => p.id),
  );
  return agents.filter((agent) => projects.has(agent.projectId));
}

/**
 * Which sessions an open tab shows as a chat, and which are closed: no open pane shows them, as
 * the sidebar's Closed fold means it.
 */
export function overviewChats(workspace: WorkspaceSnapshot | null, agents: readonly AgentInfo[]) {
  const shown = new Set(
    (workspace?.projects ?? []).flatMap((project) =>
      project.tabs.flatMap((tab) =>
        tab.nodes.flatMap((node) =>
          node.kind === "pane" && node.profile === "chat" && node.sessionId ? [node.sessionId] : [],
        ),
      ),
    ),
  );
  return { shown, closed: closedChatIds(workspace, agents) };
}

/**
 * How many files a session changed and has not committed. Daemons that track each session's edits
 * report it on the session as `changes`; older ones leave it out, so nothing is ever ready for
 * review there and finished sessions stay under Done as before.
 */
export function changedFiles(agent: AgentInfo): number {
  const changes = (agent as AgentInfo & { changes?: { files?: unknown } | null }).changes;
  const files = changes?.files;
  return typeof files === "number" && Number.isFinite(files) && files > 0 ? files : 0;
}

const firstLine = (text: string) => text.trim().split("\n")[0]?.trim() ?? "";

/** A queue held paused with instructions in it, which waits on someone to resume it. */
export const queuePaused = (agent: AgentInfo) => !!agent.queuePaused && !!agent.queue?.length;

/** Whether a session belongs under Needs you, which the Overview button also counts. */
export const needsYou = (agent: AgentInfo) =>
  !agent.supervisor &&
  (agent.pending.length > 0 || chatState(agent) === "attention" || queuePaused(agent));

function needs(agent: AgentInfo): OverviewRow["needs"] {
  const pending = agent.pending[0];
  if (pending?.kind === "approval") {
    const engine = agent.engine ?? agent.provider;
    const description =
      approvalDetails(pending)?.description ||
      (engine === "codex" &&
        (field(pending.detail, "description") ||
          field(pending.detail, "title") ||
          field(pending.detail, "reason"))) ||
      "";
    const prose = description.trim() ? { description: description.trim() } : {};
    const summary = approvalSummary(pending);
    if (!summary) return description ? { action: "", text: description } : null;
    // A file operation reads as its verb and the file, e.g. "Edit src/app.ts".
    const { tool, target, path } = approvalParts(pending);
    if (tool && target)
      return {
        action: "Approve",
        verb: tool,
        text: target,
        ...(path ? { path: true } : {}),
        ...prose,
      };
    return { action: "Approve", text: firstLine(summary), code: true, ...prose };
  }
  if (pending?.kind === "questions")
    return {
      action: "",
      text: pending.questions
        .map((q) => q.question)
        .filter(Boolean)
        .join(" "),
    };
  if (pending) return { action: "Respond", text: pending.summary };
  // A failure already seen needs nothing more; its paused queue, if any, still does.
  if (agent.status === "failed" && chatState(agent) === "attention")
    return { action: "Failed", text: firstLine(agent.error ?? "") };
  if (queuePaused(agent))
    return { action: "Queue paused", text: waitingWords(agent.queue?.length ?? 0) };
  return null;
}

export function overviewRows(
  agents: readonly AgentInfo[],
  deliveries: readonly SupervisorDelivery[],
  /** Sessions an open tab shows. */
  shown: ReadonlySet<string> = new Set(),
  briefs: ReadonlyMap<string, SupervisorBrief> | null = null,
  now = Date.now(),
  /** Sessions no open pane shows, which only Needs you and Supervisor's own work keep listed. */
  closed: ReadonlySet<string> = new Set(),
): OverviewRow[] {
  // Deliveries arrive newest first. The one in progress says what the agent is doing; without
  // one, the latest says what it was last asked.
  const asked = new Map<string, SupervisorDelivery>();
  const current = (d: SupervisorDelivery) => d.status === "working" || d.status === "needs_input";
  for (const delivery of deliveries) {
    const known = asked.get(delivery.sessionId);
    if (!known || (!current(known) && current(delivery))) asked.set(delivery.sessionId, delivery);
  }
  const rows = agents.flatMap<OverviewRow>((agent) => {
    if (agent.supervisor) return [];
    const state = chatState(agent);
    const delivery = asked.get(agent.id);
    const queued = agent.queue?.length ?? 0;
    const group: OverviewGroup | null = needsYou(agent)
      ? "Needs you"
      : closed.has(agent.id) && !delivery
        ? null
        : state === "working" || queued
          ? "Working"
          : delivery || state === "done" || (shown.has(agent.id) && agent.turnId)
            ? changedFiles(agent)
              ? "Ready for review"
              : "Done"
            : null;
    if (!group) return [];
    // A brief describes one turn; an earlier turn's says nothing about the current one.
    const brief = briefs?.get(agent.id);
    const turn = brief && brief.turnId === agent.turnId ? brief : null;
    return [
      {
        agent,
        group,
        needs: group === "Needs you" ? needs(agent) : null,
        update: turn ? briefLine(turn.reply) : "",
        reply: turn?.reply ?? "",
        task: firstLine(turn?.prompt ?? "") || firstLine(delivery?.text ?? ""),
        queued,
        earlier:
          group === "Done" && state !== "done" && now - Date.parse(agent.updatedAt) > RECENT_MS,
        updatedAt: agent.updatedAt,
      },
    ];
  });
  rows.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  // A finish nobody has opened is news however old, so the limit only drops seen ones.
  const done = rows
    .filter((row) => row.group === "Done" && chatState(row.agent) !== "done")
    .slice(DONE_LIMIT);
  return rows.filter((row) => !done.includes(row));
}

/**
 * A group's rows split into those it lists and those folded under Earlier. Earlier keeps past days
 * apart from today's finishes; with none from today there is nothing to keep them from, so the
 * group lists them itself rather than show its header over a lone fold.
 */
export function earlierFold(rows: readonly OverviewRow[]) {
  const listed = rows.filter((row) => !row.earlier);
  const earlier = rows.filter((row) => row.earlier);
  return listed.length ? { listed, earlier } : { listed: earlier, earlier: [] };
}

/** How many of Done's rows show until it is expanded: enough for a glance at what just finished. */
export const DONE_SHOWN = 5;

/** A finish nobody has opened yet, which keeps its dot. */
export const unseenDone = (row: OverviewRow) =>
  row.group === "Done" && chatState(row.agent) === "done";

/**
 * The Done rows in view, in the order given: the most recent few until `all` is asked for, plus
 * every finish nobody has opened, however far down, since those are news. `hidden` counts the rest.
 */
export function doneInView(rows: readonly OverviewRow[], all: boolean) {
  const shown = all
    ? [...rows]
    : rows.filter((row, index) => index < DONE_SHOWN || unseenDone(row));
  return { shown, hidden: rows.length - shown.length };
}

/**
 * The one line a Needs you card says in plain words: what the chat wants from the person. The
 * daemon's written explanation when it has one (see "explain"), else the request's own words, else
 * one put together from what waits: the question itself, the tool and its file, a command (shown
 * in full under it), the error, or how many instructions a paused queue holds. Never empty for a
 * row under Needs you; null for any other.
 */
export function needsSentence(
  row: Pick<OverviewRow, "agent" | "group" | "needs">,
  name: string,
  explanation?: string | null,
): string | null {
  if (row.group !== "Needs you") return null;
  const written = explanation?.replace(/\s+/g, " ").trim();
  if (written) return written;
  const { needs, agent } = row;
  if (needs?.description) return needs.description;
  const pending = agent.pending[0];
  if (pending?.kind === "questions" && needs?.text) return needs.text;
  if (pending?.kind === "approval" && needs) {
    if (needs.verb) {
      const file = needs.path ? (needs.text.split(/[\\/]/).filter(Boolean).pop() ?? "") : "";
      return `${name} wants to ${needs.verb.toLowerCase()} ${file || needs.text}.`;
    }
    return `${name} wants to run a command.`;
  }
  if (pending) return pending.summary.trim() || `${name} is waiting for you.`;
  if (needs?.action === "Failed")
    return needs.text ? `${name} stopped with an error: ${needs.text}` : `${name} stopped.`;
  if (needs?.action === "Queue paused") {
    const count = agent.queue?.length ?? 0;
    return `${name} has ${count === 1 ? "one message" : `${count} messages`} waiting because its queue is paused.`;
  }
  return `${name} is waiting for you.`;
}

/** What a Needs you card offers in its own row of buttons, from what waits. */
export type NeedsKind = "approval" | "question" | "paused" | "failed" | "other";
export function needsKind(row: Pick<OverviewRow, "agent" | "needs">): NeedsKind {
  const pending = row.agent.pending[0];
  if (pending?.kind === "approval") return "approval";
  if (pending?.kind === "questions") return "question";
  if (pending) return "other";
  if (row.needs?.action === "Failed") return "failed";
  if (row.needs?.action === "Queue paused") return "paused";
  return "other";
}

/** Overview's two layouts on desktop: groups one under another, or a column each. */
export type OverviewView = "list" | "board";
export const OVERVIEW_VIEW_KEY = "concors.overview.view";
/** The saved layout; anything unknown is the list, which is where Overview starts. */
export function savedOverviewView(value: string | null): OverviewView {
  return value === "board" ? "board" : "list";
}
/** Whether the Supervisor panel beside the list was left open; open unless it was folded. */
export const OVERVIEW_SUPERVISOR_KEY = "concors.overview.supervisor";
export function savedSupervisorOpen(value: string | null): boolean {
  return value !== "folded";
}
/**
 * Whether the Supervisor panel shows. The board wants the width for its columns, so it starts with
 * the panel folded until it is opened there; the list keeps the person's own choice.
 */
export function supervisorShown(
  view: OverviewView,
  listChoice: boolean,
  boardChoice: boolean | null,
): boolean {
  return view === "board" ? (boardChoice ?? false) : listChoice;
}

/** A phone's stage chips, one per group, in the list's order; Done counts Earlier too. */
export function stageCounts(rows: readonly OverviewRow[]) {
  return overviewGroups.map((group) => ({
    group,
    count: rows.filter((row) => row.group === group).length,
  }));
}
/** Tapping a stage chip shows only that stage; tapping the one already chosen shows all again. */
export function nextStage(current: OverviewGroup | null, tapped: OverviewGroup) {
  return current === tapped ? null : tapped;
}
/** The rows a chosen stage leaves in view: all of them when none is chosen. */
export function inStage(rows: readonly OverviewRow[], stage: OverviewGroup | null) {
  return stage ? rows.filter((row) => row.group === stage) : [...rows];
}

/**
 * Whose chat a card is: the bot it belongs to, else the person who started it (absent for chats
 * from before sharing, which are the owner's).
 */
export function chatOwner(
  agent: Pick<AgentInfo, "botId" | "createdBy">,
): { kind: "bot"; botId: string } | { kind: "person"; person: Person | null } {
  if (agent.botId) return { kind: "bot", botId: agent.botId };
  return { kind: "person", person: agent.createdBy ?? null };
}

/**
 * Whether this device may see a chat, by the machine's own rules (the daemon's access/policy.ts,
 * which already sends a teammate nothing else): the owner sees every chat but a teammate's Only
 * me; a teammate sees only chats shared with them, never a bot's or Supervisor's, and their own
 * Only me. Overview applies it again so a card can never show what was not shared.
 */
export function canSeeChat(
  access: {
    owner: boolean;
    you: { id: string };
    grants: readonly AccessGrant[];
  } | null,
  agent: Pick<AgentInfo, "id" | "projectId" | "onlyMe" | "createdBy" | "botId" | "supervisor">,
): boolean {
  if (!access) return true;
  if (agent.onlyMe && agent.createdBy) {
    const mine = access.owner
      ? agent.createdBy.owner === true || agent.createdBy.id === access.you.id
      : agent.createdBy.id === access.you.id && !agent.createdBy.owner;
    if (!mine) return false;
  }
  if (access.owner) return true;
  if (agent.supervisor || agent.botId) return false;
  return roleAtLeast(sessionRole(access.grants, agent.projectId, agent.id), "watch");
}
