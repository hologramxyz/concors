import {
  findAgentModel,
  type AgentEvent,
  type AgentInfo,
  type AgentPending,
} from "@concors/protocol";
import type { AgentManager } from "../agents/manager.ts";
import type { WorkspaceStore } from "../workspace/store.ts";
import { randomUUID } from "node:crypto";

interface Watch {
  id: string;
  supervisorId: string;
  sessionId: string;
  enabled: boolean;
  /** Asked for with the watch operation, rather than started by sending or waiting. */
  explicit?: boolean;
  pending?: {
    id: string;
    turnId: string;
    kind: AgentPending["kind"];
    action: string;
    /** The request as it waited, bounded, which its answered notice carries: see answeredDetail. */
    request?: AnsweredRequest;
  }[];
}
/** A request as the answered notice keeps it, for the app to name it as its Needs you dialog does. */
export interface AnsweredRequest {
  engine: string;
  pending: AgentPending;
}
/**
 * The answered notice's detail: the request it answered, its summary and details cut to a few
 * thousand characters (a file's whole content can be in them), as JSON. Empty for a request
 * saved before requests were kept.
 */
function answeredDetail(request: AnsweredRequest | undefined): string {
  return request ? JSON.stringify(request) : "";
}
const keptRequest = (agent: AgentInfo, pending: AgentPending): AnsweredRequest => ({
  engine: agent.engine ?? agent.provider,
  pending: {
    ...pending,
    summary: pending.summary.slice(0, 4000),
    detail: pending.detail.slice(0, 4000),
    ...(pending.plan ? { plan: pending.plan.slice(0, 2000) } : {}),
  },
});
/** Where a bot's work is shown besides its own chat, and which of its turns to leave out there. */
export interface Mirror {
  supervisorId: string;
  bot: string;
  /**
   * A turn whose result is not shown there: one another row shows already (a hand-off's, on its
   * row), or one with nothing to show.
   */
  skipResult?: (turnId: string, status: AgentInfo["status"]) => boolean;
}
/**
 * How a request was answered, from the response its chat saved: "Allowed once" for an approval
 * allowed, "Declined" for one declined, dismissed or cancelled, "Answered" for a question answered
 * or a request whose answer was not saved (an asynchronous question's).
 */
export function answerOutcome(response: { title: string; text: string } | null | undefined) {
  if (!response) return "Answered";
  if (
    /^(dismissed|turn canceled|declined?|deny|denied|reject|no\b|cancel)/i.test(
      response.text.trim(),
    )
  )
    return "Declined";
  return response.title === "Questions" ? "Answered" : "Allowed once";
}
/** Each Supervisor conversation may follow this many chats at once. */
export const WATCH_LIMIT = 64;

/** A turn's last state: what a finished turn's reply notice is posted for. */
const ended = (status: AgentInfo["status"]) => ["done", "failed", "interrupted"].includes(status);
const terminal = (agent: AgentInfo) => ended(agent.status);
/** Running, waiting for an answer, or holding queued work: Supervisor and watches agree on this. */
export const busy = (agent: AgentInfo) =>
  ["starting", "working", "needs_input"].includes(agent.status) ||
  !!agent.pending.length ||
  !!agent.queue?.length;
const quote = (text: string) =>
  text
    .split("\n")
    .map((line) => "> " + line)
    .join("\n");
/** A JSON string literal's value, or nothing when it is not one. */
function jsonString(literal: string | undefined): string | undefined {
  try {
    return literal === undefined ? undefined : (JSON.parse(literal) as string);
  } catch {
    return undefined;
  }
}
/** The approval body may contain a whole generated file; show the action, not its source code. */
export function pendingAction(pending: AgentPending): string {
  if (pending.kind === "questions")
    return pending.questions
      .map((q) => q.question)
      .join("\n")
      .slice(0, 1000);
  try {
    const detail = JSON.parse(pending.detail) as { command?: string; reason?: string };
    const input = JSON.parse((detail.command ?? pending.summary).split("\n")[0] ?? "") as {
      file_path?: string;
      command?: string;
    };
    if (input.file_path)
      return `${detail.reason ?? "File operation"} ${input.file_path.split(/[\\/]/).at(-1)}`;
    if (input.command) return input.command.slice(0, 1000);
  } catch {
    // A file too large for the request's details is cut off before it parses, but its path still
    // leads the input in the summary, and the tool's name follows it.
    const path = jsonString(/^\{"file_path"\s*:\s*("(?:[^"\\]|\\.)*")/.exec(pending.summary)?.[1]);
    if (path)
      return `${pending.summary.split("\n")[1] || "File operation"} ${path.split(/[\\/]/).at(-1)}`;
    /* Older adapters supply a plain command or question. */
  }
  return (pending.summary || pending.detail || pending.title).slice(0, 1000);
}

const pendingSummary = (pending: AgentPending) => ({
  id: pending.id,
  kind: pending.kind,
  title: pending.title.slice(0, 240),
  summary: pendingAction(pending),
  detail: pending.detail.slice(0, 2000),
});

/**
 * The permission mode a chat runs in, as its picker shows it. Codex uses Concors's own modes;
 * other harnesses pick a native one (Claude Code's "Bypass permissions"), which the generic mode
 * does not reflect.
 */
export function permissionMode(agent: AgentInfo): string {
  if ((agent.engine ?? agent.provider) === "codex") return agent.settings?.mode ?? "default";
  const id = agent.settings?.nativeMode ?? agent.controls?.currentMode ?? "default";
  const label = agent.controls?.modes.find((mode) => mode.id === id)?.label;
  return label && label !== id ? `${label} (${id})` : id;
}

export function thinkingSettings(agent: AgentInfo) {
  const model = agent.settings?.model ?? agent.model;
  return {
    model,
    effort: agent.settings?.effort ?? null,
    supportedEfforts: findAgentModel(agent.models ?? [], model)?.efforts ?? [],
  };
}

/** The latest turn's last reply, read from saved history; thinking is not a reply. */
export function latestReply(
  store: WorkspaceStore,
  agent: AgentInfo,
  /** The turn's items, when the caller has already read them. */
  items = agent.turnId ? store.agentTurnItems(agent.id, agent.turnId) : [],
) {
  return items.findLast(
    (item) => item.kind === "assistant" && item.presentation?.type !== "thinking",
  );
}

/** Local saved context only. This never launches or prompts an agent for progress. */
export function sessionReport(store: WorkspaceStore, agent: AgentInfo, includeReply = true) {
  const snapshot = store.snapshot();
  const project = [...snapshot.projects, ...(snapshot.closedProjects ?? [])].find(
    (p) => p.id === agent.projectId,
  );
  const reply = includeReply ? latestReply(store, agent) : undefined;
  return {
    sessionId: agent.id,
    projectId: agent.projectId,
    workspace: project?.name ?? "Workspace",
    name: agent.paneName ?? agent.tabName ?? agent.name,
    provider: agent.provider,
    status: agent.status,
    turnId: agent.turnId,
    queued: agent.queue?.length ?? 0,
    queuePaused: agent.queuePaused ?? false,
    pending: agent.pending.map(pendingSummary),
    permissions: permissionMode(agent),
    ...thinkingSettings(agent),
    error: agent.error,
    reply: reply
      ? { text: reply.text.slice(0, 12000), truncated: reply.text.length > 12000 }
      : null,
  };
}

/** Durable chat subscriptions; a bounded wait lets a running Supervisor coordinate dependent work. */
export class SupervisorWatches {
  private closed = false;
  private readonly waiters = new Set<{ ids: Set<string>; wake: () => void }>();
  /** Each chat's status as of its latest state event, so streamed items need no database read. */
  private readonly statuses = new Map<string, AgentInfo["status"]>();
  private readonly store: WorkspaceStore;
  private readonly agents: AgentManager;
  private readonly source: (id: string) => AgentInfo;
  private readonly target: (id: string) => AgentInfo;
  private readonly delivering: (supervisorId: string, sessionId: string) => boolean;
  private readonly selected: () => Set<string>;
  private readonly mirror: (sessionId: string) => Mirror | null;
  constructor(
    store: WorkspaceStore,
    agents: AgentManager,
    source: (id: string) => AgentInfo,
    target: (id: string) => AgentInfo,
    /** Whether this Supervisor still has an unfinished delivery to the chat. */
    delivering: (supervisorId: string, sessionId: string) => boolean,
    /** The Supervisor sessions the user can still return to: the shown one and its other harnesses. */
    selected: () => Set<string>,
    /**
     * Where a bot's work is shown to the person besides its own chat: the original Supervisor's
     * shown conversation, for a bot's own conversation or a chat a bot owns; null for any other.
     */
    mirror: (sessionId: string) => Mirror | null = () => null,
  ) {
    this.store = store;
    this.agents = agents;
    this.source = source;
    this.target = target;
    this.delivering = delivering;
    this.selected = selected;
    this.mirror = mirror;
    // Only work still in flight for a Supervisor the user can return to keeps a chat from being
    // retired. Finished or orphaned watches must not pin chats past the machine's chat limit.
    store.keepAgents(() => {
      const selected = this.selected();
      return this.records()
        .filter((watch) => selected.has(watch.supervisorId))
        .flatMap((watch) => {
          try {
            return this.settled(watch, this.target(watch.sessionId)) ? [] : [watch.sessionId];
          } catch {
            return [];
          }
        });
    });
  }
  /** Enabled watches whose chat and Supervisor still exist, optionally only those matching first. */
  private records(match: (watch: Watch) => boolean = () => true): Watch[] {
    return this.enabled().filter((watch) => {
      if (!match(watch)) return false;
      try {
        this.target(watch.sessionId);
        this.store.agent(watch.supervisorId);
        return true;
      } catch {
        // A removed workspace or a retired Supervisor conversation leaves nothing to report to.
        this.store.saveSupervisorRecord(this.key(watch.supervisorId, watch.sessionId), {
          ...watch,
          enabled: false,
        });
        return false;
      }
    });
  }
  /** The saved rows alone, without checking that their chats still exist. */
  private enabled(): Watch[] {
    return (this.store.supervisorRecords("watch:") as Watch[]).filter((watch) => watch.enabled);
  }
  private key(source: string, target: string) {
    return `watch:${source}:${target}`;
  }
  /** Nothing is running, waiting, queued or still being delivered there for this Supervisor. */
  private settled(watch: Watch, target: AgentInfo): boolean {
    return !busy(target) && !this.delivering(watch.supervisorId, watch.sessionId);
  }
  /**
   * The limit belongs to one Supervisor conversation, so chats followed before /clear never block
   * the next one. At the limit, the settled chat idle longest that was only followed because work
   * was sent there makes room. A chat the user asked to watch is never dropped silently: when
   * every followed chat is busy or explicitly watched, this refuses.
   */
  private makeRoom(supervisorId: string): void {
    const own = this.records().filter((watch) => watch.supervisorId === supervisorId);
    if (own.length < WATCH_LIMIT) return;
    const oldest = own
      .flatMap((watch) => {
        try {
          const target = this.target(watch.sessionId);
          return !watch.explicit && this.settled(watch, target) ? [{ watch, target }] : [];
        } catch {
          return [];
        }
      })
      .sort((a, b) => a.target.updatedAt.localeCompare(b.target.updatedAt))[0];
    if (!oldest)
      throw new Error(
        `Supervisor already follows ${WATCH_LIMIT} chats that are busy or that you asked to watch. Stop watching one first.`,
      );
    this.stop(supervisorId, oldest.watch.sessionId);
  }
  track(
    supervisorId: string,
    sessionId: string,
    id: string,
    publishCurrent = false,
    explicit = false,
  ): void {
    const target = this.target(sessionId);
    const key = this.key(supervisorId, sessionId);
    const existing = this.store.supervisorRecord(key) as Watch | undefined;
    let watch: Watch = existing?.enabled
      ? existing
      : { supervisorId, sessionId, id, enabled: true, ...(explicit ? { explicit } : {}) };
    if (!existing?.enabled) {
      this.makeRoom(supervisorId);
      this.store.saveSupervisorRecord(key, watch);
    } else if (explicit && !existing.explicit) {
      watch = { ...existing, explicit };
      this.store.saveSupervisorRecord(key, watch);
    }
    // Always show an existing blocker, even if the new instruction is only queued behind it.
    if (publishCurrent || target.pending.length) this.notify(watch);
  }
  /** Whether a Supervisor conversation follows a chat now. */
  follows(supervisorId: string, sessionId: string): boolean {
    return this.enabled().some(
      (watch) => watch.supervisorId === supervisorId && watch.sessionId === sessionId,
    );
  }
  /** Every chat a Supervisor conversation follows, for the person's per-bot counts. */
  followed(): { supervisorId: string; sessionId: string }[] {
    return this.records().map(({ supervisorId, sessionId }) => ({ supervisorId, sessionId }));
  }
  stop(supervisorId: string, sessionId: string): void {
    const key = this.key(supervisorId, sessionId);
    const watch = this.store.supervisorRecord(key) as Watch | undefined;
    if (watch) this.store.saveSupervisorRecord(key, { ...watch, enabled: false });
  }
  status(supervisorId: string) {
    return this.records()
      .filter((w) => w.supervisorId === supervisorId)
      .flatMap((w) => {
        try {
          const report = sessionReport(this.store, this.target(w.sessionId));
          return [
            {
              ...report,
              reply: report.reply
                ? {
                    text: report.reply.text.slice(0, 2000),
                    truncated: report.reply.truncated || report.reply.text.length > 2000,
                  }
                : null,
            },
          ];
        } catch {
          return [];
        }
      });
  }
  async wait(supervisorId: string, ids: string[], timeoutMs: number, on: "attention" | "change") {
    // A chat can be deleted, or its workspace removed, while Supervisor waits on it. Report that
    // chat as unavailable rather than throwing: wake runs inside the daemon's event dispatch.
    const reports = () =>
      ids.map((id) => {
        try {
          return sessionReport(this.store, this.target(id));
        } catch (error) {
          return {
            sessionId: id,
            status: "unavailable" as const,
            turnId: null,
            pending: [],
            queued: 0,
            queuePaused: false,
            error: error instanceof Error ? error.message : "This chat is no longer available.",
          };
        }
      });
    const initial = reports();
    const signature = (rows: typeof initial) =>
      JSON.stringify(rows.map((r) => [r.status, r.turnId, r.pending, r.queued, r.queuePaused]));
    if (
      !initial.some(
        (r) => ["starting", "working", "needs_input"].includes(r.status) || r.pending.length,
      ) ||
      (on === "attention" && initial.some((r) => r.pending.length))
    )
      return { sessions: initial, timedOut: false };
    let timedOut = false;
    await new Promise<void>((resolve) => {
      const finish = () => {
        clearTimeout(timer);
        this.waiters.delete(waiter);
        resolve();
      };
      const waiter = {
        ids: new Set(ids),
        wake: () => {
          if (this.closed || signature(reports()) !== signature(initial)) finish();
        },
      };
      const timer = setTimeout(() => {
        timedOut = true;
        finish();
      }, timeoutMs);
      this.waiters.add(waiter);
    });
    if (this.closed) throw new Error("Supervisor is shutting down");
    this.source(supervisorId); // Sharing can be withdrawn while a native tool is waiting.
    return { sessions: reports(), timedOut };
  }
  observe(event: AgentEvent): void {
    if (this.closed) return;
    if (event.type === "agent.list") {
      // A list (after retirements, for example) replaces what earlier state events said.
      this.statuses.clear();
      for (const agent of event.agents) this.statuses.set(agent.id, agent.status);
      return;
    }
    if (event.type !== "agent.state" && event.type !== "agent.item") return;
    const id = event.type === "agent.state" ? event.agent.id : event.item.sessionId;
    // Approvals, questions, queues and outcomes all arrive as state changes. Items matter only for
    // a finished turn's reply saved after its state, not the text a working turn streams, which
    // is dismissed here before any database read.
    if (event.type === "agent.state") this.statuses.set(id, event.agent.status);
    else {
      if (event.item.kind !== "assistant") return;
      let status = this.statuses.get(id);
      if (status && !ended(status)) return;
      if (!this.enabled().some((w) => w.sessionId === id) && !this.mirror(id)) return;
      try {
        status ??= this.store.agent(id).status;
      } catch {
        return;
      }
      if (!ended(status)) return;
    }
    // A Supervisor's own state change catches up notices withheld while it could not receive them.
    for (const watch of this.records(
      (w) => w.sessionId === id || (event.type === "agent.state" && w.supervisorId === id),
    ))
      if (watch.sessionId === id || watch.supervisorId === id)
        this.notify(
          watch,
          event.type === "agent.state" && event.agent.id === watch.sessionId
            ? event.agent
            : undefined,
        );
    // A bot's work, shown to the person in the original Supervisor's chat too.
    const mirror = this.mirror(id);
    if (mirror && mirror.supervisorId !== id)
      this.report(
        mirror.supervisorId,
        id,
        event.type === "agent.state" ? event.agent : undefined,
        mirror.skipResult,
      );
    if (event.type === "agent.state")
      for (const waiter of this.waiters) if (waiter.ids.has(id)) waiter.wake();
  }
  /**
   * Posts a bot's progress into the original Supervisor's chat, worded and named as a watch's
   * notices are, so the chat draws the same rows. Only the person sees these: they are saved in
   * that chat, never sent to its model, and start no turn. Unlike a watch, it needs no delegation
   * rights over the chat, since nothing acts on it.
   */
  report(
    supervisorId: string,
    sessionId: string,
    observed?: AgentInfo,
    skipResult?: (turnId: string, status: AgentInfo["status"]) => boolean,
  ): void {
    let target: AgentInfo;
    try {
      this.store.agent(supervisorId);
      target = observed ?? this.store.agent(sessionId);
    } catch {
      return;
    }
    const key = `mirror:${supervisorId}:${sessionId}`;
    const saved = this.store.supervisorRecord(key) as Watch | undefined;
    const watch: Watch = saved ?? { id: randomUUID(), supervisorId, sessionId, enabled: true };
    if (!saved) this.store.saveSupervisorRecord(key, watch);
    this.post(watch, target, key, skipResult);
  }
  private notify(watch: Watch, observed?: AgentInfo): void {
    let target: AgentInfo;
    try {
      this.source(watch.supervisorId);
      target = this.target(watch.sessionId);
      if (observed) target = observed;
    } catch {
      return;
    }
    this.post(watch, target, this.key(watch.supervisorId, watch.sessionId));
  }
  /** A watch's notices for the chat's state now; its open requests are kept under `key`. */
  private post(
    watch: Watch,
    target: AgentInfo,
    key: string,
    skipResult?: (turnId: string, status: AgentInfo["status"]) => boolean,
  ): void {
    const report = sessionReport(this.store, target);
    // A bot's own conversation is named by the bot alone; any other chat by its workspace too.
    const bot = target.supervisor
      ? this.store.snapshot().bots?.find((b) => b.id === target.projectId)?.name
      : undefined;
    const name = (bot ?? report.name).replaceAll("[", "").replaceAll("]", "").replaceAll("\\", "");
    const link = `[${name}](concors://session/${target.id})`;
    const prefix = bot ? `**${link}**` : `**${report.workspace} / ${link}**`;
    const pendingIds = new Set(target.pending.map((p) => p.id));
    for (const previous of watch.pending ?? []) {
      if (pendingIds.has(previous.id)) continue;
      this.record(
        watch,
        `input:${previous.turnId}:${previous.id}`,
        "Input no longer pending",
        // A line, the action it was about, and how it was answered: an answered request is
        // history, and a busy Supervisor chat gets one of these for every approval.
        `${prefix} is no longer waiting for that ${previous.kind === "approval" ? "approval" : "input"}${target.status === "working" ? " and has resumed" : ""}.\n\n${quote(previous.action)}\n\n${answerOutcome(this.store.agentItem(target.id, `response:${previous.id}`))}.`,
        answeredDetail(previous.request),
      );
    }
    const pending = target.pending.map((p) => ({
      id: p.id,
      turnId: p.turnId,
      kind: p.kind,
      action: pendingAction(p),
      request: keptRequest(target, p),
    }));
    if (JSON.stringify(pending) !== JSON.stringify(watch.pending ?? []))
      this.store.saveSupervisorRecord(key, { ...watch, pending });
    for (const pending of target.pending) {
      const state = pending.kind === "approval" ? "needs your approval" : "needs your input";
      // The app offers Allow once and Decline under a tool's approval; the rest need its chat.
      const answerable =
        pending.kind === "approval" &&
        pending.plan === undefined &&
        (!pending.approvalKind || pending.approvalKind === "tool");
      this.record(
        watch,
        `input:${pending.turnId}:${pending.id}`,
        "Agent needs your input",
        `${prefix} ${state}.\n\n${quote([pendingAction(pending)].filter(Boolean).join("\n").slice(0, 3000))}\n\n${answerable ? "Answer it here or in that chat." : "Open that chat to respond."}${report.queued ? ` ${report.queued} follow-up instruction(s) are queued behind it.` : ""}`,
      );
    }
    if (report.queuePaused && report.queued)
      this.record(
        watch,
        `paused:${target.turnId}:${target.queue?.map((q) => q.id).join(":")}`,
        "Queued work paused",
        `${prefix} has ${report.queued} paused instruction(s).\n\n${quote(target.error ?? "Open the target chat to review its queue before resuming.")}`,
      );
    if (!terminal(target) || !target.turnId || target.pending.length) return;
    if (skipResult?.(target.turnId, target.status)) return;
    const result = report.reply?.text.slice(0, 3000);
    const outcome = target.status === "done" ? "finished" : target.status;
    this.record(
      watch,
      `${target.turnId}:${target.status}`,
      "Agent result",
      `${prefix} ${outcome}.\n\n${result ? `Agent’s reply:\n\n${quote(result)}${report.reply?.truncated || (report.reply?.text.length ?? 0) > 3000 ? "\n\nRead the original chat for the full reply." : ""}` : target.error ? quote(target.error.slice(0, 3000)) : "No final text reply was saved. Open the chat for its tool output."}`,
    );
  }
  private record(watch: Watch, suffix: string, title: string, text: string, detail = ""): void {
    const id = `supervisor-watch:${watch.supervisorId}:${watch.sessionId}:${suffix}`;
    const previous = this.store.agentItem(watch.supervisorId, id);
    if (previous?.text === text && previous.detail === detail) return;
    this.agents.recordSupervisorUpdate(watch.supervisorId, {
      id,
      sessionId: watch.supervisorId,
      turnId: `supervisor:${watch.id}`,
      position: 0,
      revision: 0,
      kind: "system",
      title,
      text,
      detail,
      status: "completed",
      createdAt: previous?.createdAt ?? new Date().toISOString(),
      origin: { supervisorId: watch.supervisorId, deliveryId: watch.id },
    });
  }
  close(): void {
    this.closed = true;
    for (const waiter of this.waiters) waiter.wake();
  }
}
