import {
  answerRole,
  approversOf,
  finishedStage,
  roleAtLeast,
  sessionRole,
  WORK_STAGES,
  type AccessGrant,
  type AccessStateMessage,
  type ShareRole,
  type AgentInfo,
  type Person,
  type SupervisorBrief,
  type SupervisorDelivery,
  type WorkspaceSnapshot,
  type WorkStage,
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
export type OverviewGroup = WorkStage;
export const overviewGroups: readonly OverviewGroup[] = WORK_STAGES;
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
            ? finishedStage(changedFiles(agent))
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
export function earlierFold<Row extends OverviewRow>(rows: readonly Row[]) {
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
export function doneInView<Row extends OverviewRow>(rows: readonly Row[], all: boolean) {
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
 * Below this width, Overview's page has no room for its cards beside the Supervisor panel: the
 * panel starts folded there, and opening it covers the list instead of squeezing it.
 */
export const OVERVIEW_NARROW_WIDTH = 560;
export const overviewNarrow = (pageWidth: number) =>
  pageWidth > 0 && pageWidth < OVERVIEW_NARROW_WIDTH;

/**
 * Whether the Supervisor panel shows. The board wants the width for its columns, so it starts with
 * the panel folded until it is opened there; the list keeps the person's own choice. A narrow page
 * starts folded too, whatever the layout, until it is opened there (`narrowChoice`, which is
 * `undefined` while the page is wide enough).
 */
export function supervisorShown(
  view: OverviewView,
  listChoice: boolean,
  boardChoice: boolean | null,
  narrowChoice?: boolean | null,
): boolean {
  if (narrowChoice !== undefined) return narrowChoice ?? false;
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
export function inStage<Row extends OverviewRow>(
  rows: readonly Row[],
  stage: OverviewGroup | null,
) {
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

/*
 * Everything you can see: Overview lists this machine's chats and those on teammates' machines
 * shared with you (and your own other machines), each machine deciding what it sends. Where a card
 * goes then depends on what you may do there, by the machines' own rule (the daemon's
 * access/policy.ts, and `approversOf`): answering an approval or question, or resuming a paused
 * queue, needs Steer on the chat, and allowing a command or a secret file needs Admin; the machine's owner may do anything, and nobody but the owner
 * runs a bot's chat. A card waiting on someone else is not yours to act on, so it shows under
 * Working, saying whom it waits on, and is not counted.
 */

/** What this person is on a chat's machine: its owner, or the role the chat's grants give. */
export type ChatRole = "owner" | ShareRole | null;
export function roleOn(
  access: Pick<AccessStateMessage, "owner" | "grants"> | null,
  agent: Pick<AgentInfo, "id" | "projectId">,
): ChatRole {
  if (!access || access.owner) return "owner";
  return sessionRole(access.grants, agent.projectId, agent.id);
}
/** The least role that answers what a chat waits on: Steer for each, as `respond` needs. */
export const ACT_ROLE: ShareRole = "steer";
/**
 * Whether a Needs you card is this person's to act on. Commands and secret files need an Admin
 * to approve (`answerRole`); anything else, Steer.
 */
export function canActOn(row: Pick<OverviewRow, "agent">, role: ChatRole): boolean {
  if (role === "owner") return true;
  if (row.agent.botId) return false;
  const pending = row.agent.pending[0];
  return roleAtLeast(role, pending ? answerRole(pending) : ACT_ROLE);
}

/**
 * The line on a card that waits on someone else: who may act (the machine's owner and teammates
 * with Steer on the chat, as the chat itself names them) and on what.
 */
export function waitingLine(row: Pick<OverviewRow, "agent" | "needs">, who: string): string {
  const kind = needsKind(row);
  const on = who || "the owner";
  if (kind === "approval" && row.needs) {
    const what = row.needs.verb ? `${row.needs.verb} ${row.needs.text}` : row.needs.text;
    return `Waiting on ${on} to allow ${what}`;
  }
  if (kind === "question")
    return row.needs?.text
      ? `Waiting on ${on} to answer: ${row.needs.text}`
      : `Waiting on ${on} to answer`;
  if (kind === "paused") return `Waiting on ${on} to resume the queue`;
  return `Waiting on ${on}`;
}

/** Where a listed chat is: its machine, and whether that machine answers now. */
export interface RowPlace {
  machineId: string;
  /** "Tong box" for one of yours, "Dashk's machine" for a teammate's. */
  machine: string;
  /** Yours: "My machine" in the filter. */
  mine: boolean;
  /** Off, or not answering: its card is the last one seen, faded, and does nothing. */
  offline: boolean;
}
export interface PlacedRow extends OverviewRow {
  place: RowPlace;
  /** Set on a card that waits on someone else, which then shows under Working. */
  waiting?: string;
}

/**
 * A machine's rows placed by what this person may do there. An offline machine's cards keep the
 * stage they were last seen in, since nothing there can change while nobody can reach it.
 */
export function placeRows(
  rows: readonly OverviewRow[],
  place: RowPlace,
  access: Pick<AccessStateMessage, "owner" | "grants" | "machineOwner" | "members"> | null,
): PlacedRow[] {
  return rows.map((row) => {
    if (row.group !== "Needs you" || canActOn(row, roleOn(access, row.agent)))
      return { ...row, place };
    const who = namesOfPeople(approversOf(access, row.agent, row.agent.pending[0]));
    return { ...row, group: "Working", place, waiting: waitingLine(row, who) };
  });
}
const namesOfPeople = (people: readonly Person[]) => {
  const names = [...new Set(people.map((person) => person.name).filter(Boolean))];
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} or ${names.at(-1)}`;
};

/** What Overview's sidebar row counts: the cards this person can act on, on machines answering. */
export function actionableCount(rows: readonly PlacedRow[]): number {
  return rows.filter((row) => row.group === "Needs you" && !row.place.offline).length;
}

/** "Everything", "My machine", "Shared with me", or one workspace on one machine. */
export type OverviewScope =
  | { kind: "all" }
  | { kind: "mine" }
  | { kind: "shared" }
  | { kind: "workspace"; machineId: string; projectId: string };
export const scopeKey = (scope: OverviewScope) =>
  scope.kind === "workspace" ? `${scope.machineId}/${scope.projectId}` : scope.kind;

export interface ScopeChoices {
  /** More than one machine listed: the menu offers Everything, My machine and Shared with me. */
  everything: boolean;
  /** Each machine with something listed, in order (this one first), with its workspaces. */
  machines: { machineId: string; label: string; workspaces: { id: string; name: string }[] }[];
}
/**
 * The filter's choices from what is listed: a workspace is offered only with a chat listed in it,
 * under the machine it is on ("Tong box (yours)", "Dashk's machine"); with one machine, just its
 * workspaces, as before.
 */
export function scopeChoices(
  rows: readonly PlacedRow[],
  order: readonly {
    machineId: string;
    label: string;
    workspaces: readonly { id: string; name: string }[];
  }[],
): ScopeChoices {
  const machines = order.flatMap((machine) => {
    const listed = new Set(
      rows.filter((row) => row.place.machineId === machine.machineId).map((r) => r.agent.projectId),
    );
    const workspaces = machine.workspaces.filter((w) => listed.has(w.id));
    return workspaces.length
      ? [{ machineId: machine.machineId, label: machine.label, workspaces }]
      : [];
  });
  return { everything: machines.length > 1, machines };
}
/** The rows a scope leaves in view. */
export function inScope(rows: readonly PlacedRow[], scope: OverviewScope): PlacedRow[] {
  switch (scope.kind) {
    case "all":
      return [...rows];
    case "mine":
      return rows.filter((row) => row.place.mine);
    case "shared":
      return rows.filter((row) => !row.place.mine);
    case "workspace":
      return rows.filter(
        (row) => row.place.machineId === scope.machineId && row.agent.projectId === scope.projectId,
      );
  }
}
/** A scope still offered, else Everything: a kept choice may name a workspace no longer listed. */
export function currentScope(scope: OverviewScope, choices: ScopeChoices): OverviewScope {
  if (scope.kind === "workspace")
    return choices.machines.some(
      (m) => m.machineId === scope.machineId && m.workspaces.some((w) => w.id === scope.projectId),
    )
      ? scope
      : { kind: "all" };
  return choices.everything ? scope : { kind: "all" };
}
/** The filter button's words. */
export function scopeLabel(scope: OverviewScope, choices: ScopeChoices): string {
  if (scope.kind === "all") return choices.everything ? "Everything" : "All workspaces";
  if (scope.kind === "mine") return "My machine";
  if (scope.kind === "shared") return "Shared with me";
  return (
    choices.machines
      .find((m) => m.machineId === scope.machineId)
      ?.workspaces.find((w) => w.id === scope.projectId)?.name ?? ""
  );
}
