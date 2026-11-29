import type {
  AgentInfo,
  SupervisorBrief,
  SupervisorDelivery,
  WorkspaceSnapshot,
} from "@concors/protocol";
import { approvalDetails } from "@/agents/approval-details";
import { approvalParts } from "@/agents/approval-summary";
import { closedChatIds } from "@/agents/closed-chats";
import { chatState } from "@/workspace/sidebar-rows";
import { briefLine } from "./brief";
import { waitingWords } from "./paused-notice";

/**
 * Overview lists sessions, not tasks: one row each, under the group a person acts on, saying what
 * it needs and what it last said, so nobody has to open sessions one by one to triage them. A
 * question, approval, unseen failure or paused queue with instructions waiting needs you, as the
 * Supervisor chat marks them; a reply in progress or queued work is in progress; everything else
 * that has replied, in an open tab or sent work by Supervisor, is done. Chats that never replied
 * stay out, and so do closed chats (no open pane shows them) unless they need you or Supervisor
 * sent them work: someone who closed a chat is done with it, but an agent waiting on a person
 * must not be left stuck where nobody looks.
 */
export type OverviewGroup = "Needs you" | "In progress" | "Done";
export const overviewGroups: readonly OverviewGroup[] = ["Needs you", "In progress", "Done"];
/** Done is history: the most recent rows are what is worth a glance beside the chat. */
export const DONE_LIMIT = 20;
/**
 * How long a finish stays in Done's view. Older ones fold under Earlier, so sessions from past
 * days do not pile up over today's, while one nobody has opened yet stays in view however old.
 */
export const RECENT_MS = 24 * 60 * 60 * 1000;

export const needsKinds = ["Approval", "Question", "Input", "Failure", "Paused queue"] as const;
export type NeedsKind = (typeof needsKinds)[number];
export const needsLabels: Record<NeedsKind, string> = {
  Approval: "Approvals",
  Question: "Questions",
  Input: "Input",
  Failure: "Failures",
  "Paused queue": "Paused queues",
};

interface OverviewNeed {
  key: string;
  kind: NeedsKind;
  title: string;
  summary: string;
  detail: string;
  context: { label: string; text: string }[];
}

export interface OverviewRow {
  agent: AgentInfo;
  group: OverviewGroup;
  needs: OverviewNeed | null;
  /** The gist of its latest reply: progress while it works, the outcome once it is done. */
  update: string;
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

const firstLine = (text: string) => text.trim().split("\n")[0]?.trim() ?? "";

/** A queue held paused with instructions in it, which waits on someone to resume it. */
export const queuePaused = (agent: AgentInfo) => !!agent.queuePaused && !!agent.queue?.length;

/** Whether a session belongs under Needs you, which the Overview button also counts. */
export const needsYou = (agent: AgentInfo) =>
  !agent.supervisor &&
  (agent.pending.length > 0 || chatState(agent) === "attention" || queuePaused(agent));

const sentence = (text: string) => (/[.!?…]$/.test(text) ? text : `${text}.`);
const excerpt = (text: string) => briefLine(text, 135).split(/(?<=[.!?])\s+/)[0] ?? "";

function needs(
  agent: AgentInfo,
  brief: SupervisorBrief | undefined,
  delivery: SupervisorDelivery | undefined,
): OverviewNeed | null {
  const pending = agent.pending[0];
  const turnId = pending?.turnId ?? agent.turnId;
  const turn = turnId && brief?.sessionId === agent.id && brief.turnId === turnId ? brief : null;
  const activeDelivery = delivery?.status === "working" || delivery?.status === "needs_input";
  const context = [
    { label: "Task", text: briefLine(turn?.prompt ?? "", 420) },
    { label: "Agent update", text: briefLine(turn?.reply ?? "", 420) },
    {
      label: activeDelivery ? "Supervisor instruction" : "Previous Supervisor instruction",
      text: briefLine(delivery?.text ?? "", 420),
    },
  ].filter(
    (entry, index, entries) =>
      entry.text && entries.findIndex((e) => e.text === entry.text) === index,
  );
  const task = context.find((entry) => entry.label === "Task");
  const update = context.find((entry) => entry.label === "Agent update");
  const instruction = context.find((entry) => entry.label === "Supervisor instruction");
  const source = task ?? update ?? instruction;
  const summary = (ask: string, extra = source ? `${source.label}: ${excerpt(source.text)}` : "") =>
    [sentence(ask), extra && sentence(extra)].filter(Boolean).join(" ");
  const item = (kind: NeedsKind, title: string, summary: string, detail = "") => ({
    key: pending?.id ?? `${agent.id}:${kind}:${turnId ?? ""}`,
    kind,
    title,
    summary,
    detail,
    context,
  });
  if (pending?.kind === "approval") {
    if (pending.approvalKind === "plan" || pending.plan !== undefined) {
      const plan = pending.plan ?? "";
      return item(
        "Approval",
        "Review the agent’s plan",
        summary(
          "The agent is waiting for a decision on its plan",
          source ? undefined : excerpt(plan),
        ),
        briefLine(plan, 420),
      );
    }
    if (pending.approvalKind === "mode")
      return item(
        "Approval",
        "Review a mode change",
        summary("The agent is asking to change modes"),
      );
    const purpose = approvalDetails(pending)?.description ?? "";
    const { tool, target, path } = approvalParts(pending);
    const file = path && target?.split(/[\\/]/).filter(Boolean).at(-1);
    const title = file
      ? `Review ${excerpt(file)}`
      : tool
        ? `Approve ${excerpt(tool)}`
        : excerpt(pending.title) || "Review an approval";
    const ask = file
      ? `The agent needs permission for a file operation on ${excerpt(file)}`
      : tool
        ? `The agent needs permission to use ${excerpt(tool)}`
        : "The agent is waiting for your approval before continuing";
    return item("Approval", title, summary(ask, purpose ? excerpt(purpose) : undefined), purpose);
  }
  if (pending?.kind === "questions") {
    const question = excerpt(pending.questions[0]?.question ?? "");
    const title = excerpt(pending.questions[0]?.header ?? "") || "Answer the agent";
    return item(
      "Question",
      title,
      summary(question || "The agent has a question for you"),
      pending.questions.map((q) => q.question).join("\n"),
    );
  }
  if (pending)
    return item(
      "Input",
      excerpt(pending.title) || "Respond to the agent",
      summary(excerpt(pending.summary) || "The agent needs your input"),
      pending.summary,
    );
  // A failure already seen needs nothing more; its paused queue, if any, still does.
  if (agent.status === "failed" && chatState(agent) === "attention")
    return item(
      "Failure",
      "Review a failed turn",
      summary(excerpt(agent.error ?? "") || "The turn failed"),
      agent.error ?? "",
    );
  if (agent.status === "needs_input")
    return item("Input", "Respond to the agent", summary("The agent needs your input"));
  if (queuePaused(agent)) {
    const next = agent.queue?.[0]?.text ?? "";
    const preview = excerpt(next);
    return item(
      "Paused queue",
      "Review the paused queue",
      summary(
        `The queue is paused with ${waitingWords(agent.queue?.length ?? 0)}`,
        preview ? `Next instruction: ${preview}` : "",
      ),
      briefLine(next, 420),
    );
  }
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
          ? "In progress"
          : delivery || state === "done" || (shown.has(agent.id) && agent.turnId)
            ? "Done"
            : null;
    if (!group) return [];
    // A brief describes one turn; an earlier turn's says nothing about the current one.
    const brief = briefs?.get(agent.id);
    const turn = brief && brief.turnId === agent.turnId ? brief : null;
    return [
      {
        agent,
        group,
        needs: group === "Needs you" ? needs(agent, brief, delivery) : null,
        update: turn ? briefLine(turn.reply) : "",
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
