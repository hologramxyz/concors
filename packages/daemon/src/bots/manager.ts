import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { access, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { z } from "zod";
import {
  BOT_COLORS,
  BOT_LIMIT,
  BOT_WAKE_LIMIT,
  BOT_WAKE_WINDOW_MS,
  SUPERVISOR_REFERENCES_MARKER,
  botSlug,
  type AgentEvent,
  type AgentInfo,
  type AgentItem,
  type Bot,
  type BotRequest,
  type BotResult,
  type BotRun,
  type BotTagAnswer,
  type BotTagOperation,
} from "@concors/protocol";
import { LOCAL_OWNER, type Identity } from "../access/identity.ts";
import { supportsLockdown } from "../agents/providers/index.ts";
import { latestReply } from "../supervisor/watch.ts";
import type { WorkspaceStore } from "../workspace/store.ts";
import type { AgentBotHooks, AgentManager } from "../agents/manager.ts";
import type { ProviderRegistry } from "../agents/providers/registry.ts";
import type { ControlBots } from "../supervisor/manager.ts";
import { botInstructions, dmInstructions, jobFile, memoryFile } from "./instructions.ts";
import { canSeeSession, projectVisible } from "../access/policy.ts";

/** The newest runs a bot keeps; the loop limit counts within them, so it must be the larger. */
const RUNS_KEPT = 20;
/** How long a bot may take to answer a direct message tag. */
const TAG_ANSWER_MS = 10 * 60 * 1000;
/**
 * Bots' chats for direct messages, by bot, conversation and the person who tagged it:
 * `dm-thread:<botId>:<conversationId>` for the machine's owner, with `:<person id>` after it for
 * anyone else.
 */
const THREAD_KEY = "dm-thread:";

export interface BotManagerOptions {
  /** Where bots answering direct messages work: an empty folder per conversation inside it. */
  dmDirectory?: string;
  /** Whether a harness can answer direct messages (it must run with no tools of its own). */
  answersTags?: (providerId: string) => boolean;
}
const busy = (agent: AgentInfo) =>
  ["starting", "working", "needs_input"].includes(agent.status) ||
  !!agent.pending.length ||
  !!agent.queue?.length;
/** A mention as the composer writes it after the references marker. */
const Reference = z.object({
  id: z.string().uuid(),
  kind: z.enum(["Workspace", "Agent"]),
  label: z.string(),
});
/** The same wake-up for the same mention, so a repeated event cannot wake a bot twice. */
function stableId(...parts: string[]): string {
  const hex = createHash("sha256").update(parts.join("\0")).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
const quote = (text: string) =>
  text
    .split("\n")
    .map((line) => "> " + line)
    .join("\n");
const linkName = (name: string) =>
  name.replaceAll("[", "").replaceAll("]", "").replaceAll("\\", "");

/**
 * The machine's bots: their records, files, wake-ups and loop limit. A bot is an ordinary chat in
 * its home workspace marked with `botId`; `concors_control` (see `supervisor/manager.ts`) gives it
 * Supervisor's tools within its scope. Supervisor is listed as the bot that reaches everything,
 * from the state it already keeps; nothing about it moves here.
 *
 * Only the person sets a bot's scope. A bot can ask, which posts a card in its chat; the answer
 * comes back through `bot.request`, which only clients send. Nothing here answers another chat's
 * approvals or changes a chat's permissions.
 */
export class BotManager implements ControlBots, AgentBotHooks {
  private readonly store: WorkspaceStore;
  private readonly agents: AgentManager;
  private readonly providers: ProviderRegistry;
  private readonly changed: (bots: Bot[]) => void;
  /** A schedule run's schedule name, for "Schedule: Weekly check". */
  scheduleName: (runId: string) => string | undefined = () => undefined;
  private readonly options: BotManagerOptions;
  /**
   * Whom each direct message chat is answering for right now. Its `concors_control` reaches only
   * what this person may see; a direct message chat with nobody here reaches nothing.
   */
  private readonly answering = new Map<string, Identity>();
  /** One tag at a time per direct message chat, so whom it answers for never changes mid-turn. */
  private readonly threadQueue = new Map<string, Promise<unknown>>();
  /** Turns being waited on: the chat, and what to call when it ends. */
  private readonly turnWaiters = new Map<string, () => void>();
  constructor(
    store: WorkspaceStore,
    agents: AgentManager,
    providers: ProviderRegistry,
    changed: (bots: Bot[]) => void,
    options: BotManagerOptions = {},
  ) {
    this.store = store;
    this.agents = agents;
    this.providers = providers;
    this.changed = changed;
    this.options = options;
    // A bot's chat is never retired to make room: it is where the bot lives.
    store.keepAgents(() =>
      this.store.bots().flatMap((bot) => {
        const id = this.current(bot);
        return id ? [id] : [];
      }),
    );
  }

  /** Every bot, Supervisor first when the machine has opened it. */
  list(): Bot[] {
    const bots = this.store.bots().map((bot) => ({ ...bot, sessionId: this.current(bot) }));
    const supervisor = this.supervisor();
    return supervisor ? [supervisor, ...bots] : bots;
  }
  private supervisor(): Bot | undefined {
    const snapshot = this.store.snapshot();
    const project = snapshot.supervisor;
    if (!project) return undefined;
    const shown = project.tabs
      .flatMap((tab) => tab.nodes)
      .find((node) => node.kind === "pane" && node.sessionId);
    const sessionId = shown?.kind === "pane" ? shown.sessionId : null;
    const agent = sessionId ? this.store.agents().find((a) => a.id === sessionId) : undefined;
    const at = agent?.startedAt ?? new Date(0).toISOString();
    return {
      id: project.id,
      name: "Supervisor",
      color: "blue",
      projectId: null,
      provider: agent?.provider ?? "codex",
      model: agent?.model ?? null,
      scope: "all",
      noise: "high",
      instructionsPath: "",
      memoryPath: "",
      sessionId: agent ? agent.id : null,
      supervisor: true,
      access: null,
      runs: [],
      revision: 0,
      createdAt: at,
      updatedAt: agent?.updatedAt ?? at,
    };
  }
  botById(id: string): Bot | undefined {
    return this.store.bots().find((bot) => bot.id === id);
  }
  /** The chat a bot talks in: the one a pane shows, else its most recently used. */
  private current(bot: Bot): string | null {
    const own = this.store.agents().filter((agent) => agent.botId === bot.id && !agent.dmThread);
    if (!own.length) return null;
    const shown = new Set(
      this.store
        .snapshot()
        .projects.flatMap((project) => project.tabs.flatMap((tab) => tab.nodes))
        .flatMap((node) => (node.kind === "pane" && node.sessionId ? [node.sessionId] : [])),
    );
    return (
      own.find((agent) => shown.has(agent.id))?.id ??
      own.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]?.id ??
      null
    );
  }
  botFor(sessionId: string): Bot | undefined {
    const agent = this.store.agents().find((a) => a.id === sessionId);
    const bot = agent?.botId ? this.botById(agent.botId) : undefined;
    // A direct message chat is the bot too, answering there for whoever tagged it.
    if (bot && agent?.dmThread) return { ...bot, sessionId };
    return bot && this.current(bot) === sessionId
      ? { ...bot, sessionId: this.current(bot) }
      : undefined;
  }
  speaks(sessionId: string): boolean {
    return !!this.botFor(sessionId);
  }
  private save(bot: Bot): Bot {
    const next = { ...bot, revision: bot.revision + 1, updatedAt: new Date().toISOString() };
    this.store.saveBot(next);
    return next;
  }
  private broadcast(): void {
    this.changed(this.list());
  }
  /**
   * The bot's instructions for its next turn in `sessionId` (see `instructions.ts`). In a direct
   * message chat they name only what the person it answers for may open, and carry its job and
   * memory only when that person may open its home workspace, where those files are.
   */
  instructions(bot: Bot, sessionId?: string): string {
    const snapshot = this.store.snapshot();
    const projects = [...snapshot.projects, ...(snapshot.closedProjects ?? [])];
    const home = projects.find((p) => p.id === bot.projectId);
    const person = sessionId === undefined ? undefined : this.actingFor(sessionId);
    const visible = (projectId: string) =>
      person === undefined || (!!person && projectVisible(person, projectId));
    const reach = (
      bot.scope === "all"
        ? projects
        : bot.scope.flatMap((id) => projects.find((p) => p.id === id) ?? [])
    )
      .filter((p) => visible(p.id))
      .map((p) => p.name);
    if (person !== undefined) {
      const files =
        home && visible(home.id)
          ? [bot.instructionsPath, bot.memoryPath].flatMap((path) => {
              try {
                return [
                  `${path}:\n${readFileSync(join(home.directory, path), "utf8").slice(0, 8000)}`,
                ];
              } catch {
                return [];
              }
            })
          : [];
      return dmInstructions(bot, reach, files);
    }
    let harness = bot.provider;
    try {
      harness = this.providers.config(bot.provider).label;
    } catch {
      // A harness removed from Settings still has its ID to go by.
    }
    return botInstructions(bot, home, reach, harness);
  }

  /**
   * `identity` is who sent it; it matters only for `answer-tag`, which the gateway sends for the
   * person who tagged (the access policy lets nobody else send it).
   */
  async request(request: BotRequest, identity?: Identity): Promise<BotResult> {
    try {
      const op = request.operation;
      if (op.kind === "answer-tag") {
        if (identity?.channel !== "dm")
          throw new Error("Bots answer direct messages through Concors.");
        const answer = await this.answerTag(op, identity);
        return {
          type: "bot.result",
          requestId: request.requestId,
          outcome: { status: "ok", bots: this.list(), answer },
        };
      }
      let bot: Bot | undefined;
      if (op.kind === "create") bot = await this.create(op);
      else if (op.kind !== "list") {
        const found = this.botById(op.botId);
        if (!found)
          throw new Error(
            this.supervisor()?.id === op.botId
              ? "Supervisor is built in and reaches every workspace."
              : "This bot no longer exists.",
          );
        if (op.kind === "access") bot = this.answer(found, op);
        else if (found.revision !== op.expectedRevision)
          throw new Error("This bot changed on another device. Try again.");
        else if (op.kind === "delete") {
          this.store.deleteBot(found.id);
          this.agents.forgetBot(found.id);
        } else {
          const projects = new Set(this.store.snapshot().projects.map((p) => p.id));
          bot = this.save({
            ...found,
            ...(op.name ? { name: op.name } : {}),
            ...(op.noise ? { noise: op.noise } : {}),
            ...(op.scope ? { scope: [...new Set(op.scope)].filter((id) => projects.has(id)) } : {}),
            ...(op.onlyOwnerTags !== undefined ? { onlyOwnerTags: op.onlyOwnerTags } : {}),
          });
        }
      }
      if (op.kind !== "list") this.broadcast();
      const bots = this.list();
      const shown = bot && bots.find((item) => item.id === bot.id);
      return {
        type: "bot.result",
        requestId: request.requestId,
        outcome: { status: "ok", bots, ...(shown ? { bot: shown } : {}) },
      };
    } catch (error) {
      return {
        type: "bot.result",
        requestId: request.requestId,
        outcome: {
          status: "error",
          message: error instanceof Error ? error.message : "Could not change the bot",
        },
      };
    }
  }

  private async create(op: Extract<BotRequest["operation"], { kind: "create" }>): Promise<Bot> {
    const existing = this.store.bots();
    if (existing.length >= BOT_LIMIT) throw new Error(`Up to ${BOT_LIMIT} bots per machine.`);
    const project = this.store.snapshot().projects.find((p) => p.id === op.projectId);
    if (!project?.directory) throw new Error("Choose a workspace folder for the bot to live in.");
    const harness = this.providers.config(op.provider);
    if (!harness.enabled || !this.providers.installed(harness))
      throw new Error(`${harness.label} is not installed on this machine.`);
    // Its files are named after it; another bot of the same name in the same place gets "-2".
    const taken = new Set(
      existing.filter((b) => b.projectId === project.id).map((b) => b.instructionsPath),
    );
    const slug = botSlug(op.name);
    let base = `bots/${slug}`;
    for (let n = 2; taken.has(`${base}.md`); n++) base = `bots/${slug}-${n}`;
    const instructionsPath = `${base}.md`,
      memoryPath = `${base}.memory.md`;
    // A file already there (a bot made again) keeps what it says.
    const keep = async (path: string, text: string) => {
      const full = join(project.directory, path);
      await mkdir(dirname(full), { recursive: true });
      try {
        await access(full);
      } catch {
        await writeFile(full, text, { flag: "wx" });
      }
    };
    await keep(instructionsPath, jobFile(op.name, op.job, op.template));
    await keep(memoryPath, memoryFile(op.name));
    const now = new Date().toISOString();
    const sessionId = randomUUID();
    const bot: Bot = {
      id: randomUUID(),
      name: op.name,
      color: BOT_COLORS[existing.length % BOT_COLORS.length] ?? "green",
      ...(op.look ? { look: op.look } : {}),
      projectId: project.id,
      provider: op.provider,
      model: op.model,
      scope: [],
      noise: "low",
      instructionsPath,
      memoryPath,
      sessionId,
      ...(op.template ? { template: op.template } : {}),
      access: null,
      runs: [],
      revision: 0,
      createdAt: now,
      updatedAt: now,
    };
    // Saved before its chat starts, so the chat starts with the bot's tools.
    this.store.saveBot(bot);
    try {
      await this.agents.startScheduled(sessionId, project.id, op.provider, op.model, op.name, {
        botId: bot.id,
      });
    } catch (error) {
      this.store.deleteBot(bot.id);
      throw error;
    }
    // What it should own is the person's first message to it; the bot sets itself up from there.
    if (op.job) {
      const result = await this.agents.request(
        {
          type: "agent.request",
          requestId: randomUUID(),
          operation: { kind: "send", sessionId, text: op.job },
        },
        "local",
      );
      if (result.outcome.status === "error") throw new Error(result.outcome.message);
    }
    return bot;
  }

  // ─── Access ──────────────────────────────────────────────────────────────────────────────────

  requestAccess(bot: Bot, projectIds: string[], reason: string): unknown {
    const projects = this.store.snapshot().projects;
    const wanted = [...new Set(projectIds)].filter((id) => projects.some((p) => p.id === id));
    if (!wanted.length)
      throw new Error("Name open workspaces by their IDs; list them with workspaces.");
    const sessionId = this.current(bot);
    if (!sessionId) throw new Error("This bot has no chat to ask in.");
    const access = {
      id: randomUUID(),
      projectIds: wanted,
      reason: reason.trim().slice(0, 300),
      requestedAt: new Date().toISOString(),
    };
    const saved = this.save({ ...bot, access });
    this.post(saved, access.id, "Access request", this.accessText(saved, wanted, access.reason));
    this.broadcast();
    return {
      posted: true,
      accessId: access.id,
      note: "The person answers on the card in this chat. Do not ask again meanwhile; check with scope.",
    };
  }
  private names(projectIds: readonly string[]): string {
    const projects = this.store.snapshot().projects;
    const names = projectIds.flatMap((id) => projects.find((p) => p.id === id)?.name ?? []);
    return names.length > 1
      ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`
      : (names[0] ?? "no workspace");
  }
  private accessText(bot: Bot, projectIds: readonly string[], reason: string): string {
    return `${bot.name} asks to see and steer ${this.names(projectIds)}. ${reason}`.trim();
  }
  /** The card in the bot's chat; answering it rewrites the same item. */
  private post(bot: Bot, accessId: string, title: string, text: string): void {
    const sessionId = this.current(bot);
    if (!sessionId) return;
    const id = `bot-access:${bot.id}:${accessId}`;
    const previous = this.store.agentItem(sessionId, id);
    const agent = this.store.agent(sessionId);
    this.agents.recordSupervisorUpdate(sessionId, {
      id,
      sessionId,
      turnId: previous?.turnId ?? agent.turnId ?? `bot-access:${accessId}`,
      position: 0,
      revision: 0,
      kind: "system",
      title,
      text,
      detail: "",
      status: "completed",
      createdAt: previous?.createdAt ?? new Date().toISOString(),
    });
  }
  private answer(bot: Bot, op: Extract<BotRequest["operation"], { kind: "access" }>): Bot {
    if (bot.access?.id !== op.accessId)
      throw new Error("That request was already answered or replaced.");
    const projects = new Set(this.store.snapshot().projects.map((p) => p.id));
    const chosen = (op.projectIds ?? bot.access.projectIds).filter((id) => projects.has(id));
    const scope = bot.scope === "all" ? "all" : bot.scope;
    if (op.decision === "allow" && !chosen.length)
      throw new Error("Choose at least one workspace, or decline.");
    const next = this.save({
      ...bot,
      access: null,
      ...(op.decision === "allow" && scope !== "all"
        ? { scope: [...new Set([...scope, ...chosen])] }
        : {}),
    });
    this.post(
      next,
      op.accessId,
      op.decision === "allow" ? "Access allowed" : "Access declined",
      op.decision === "allow"
        ? `${bot.name} can now see and steer ${this.names(chosen)}.`
        : `${bot.name} did not get access to ${this.names(bot.access.projectIds)}.`,
    );
    return next;
  }

  describe(bot: Bot): unknown {
    const snapshot = this.store.snapshot();
    const home = snapshot.projects.find((p) => p.id === bot.projectId);
    return {
      name: bot.name,
      home: home ? { projectId: home.id, name: home.name, directory: home.directory } : null,
      instructionsPath: bot.instructionsPath,
      memoryPath: bot.memoryPath,
      noise: bot.noise,
      scope:
        bot.scope === "all"
          ? "all"
          : bot.scope.map((id) => ({
              projectId: id,
              name: snapshot.projects.find((p) => p.id === id)?.name ?? "Closed workspace",
            })),
      pendingAccess: bot.access
        ? { projectIds: bot.access.projectIds, requestedAt: bot.access.requestedAt }
        : null,
      note: "Only the person changes your scope. Use request-access to ask for more.",
    };
  }

  // ─── Runs and the loop limit ─────────────────────────────────────────────────────────────────

  private record(bot: Bot, run: BotRun): void {
    const latest = this.botById(bot.id) ?? bot;
    if (latest.runs.some((r) => r.id === run.id)) return;
    this.save({ ...latest, runs: [run, ...latest.runs].slice(0, RUNS_KEPT) });
    this.broadcast();
  }
  private sourceName(sessionId: string): string {
    const source = this.store.agents().find((a) => a.id === sessionId);
    if (source?.supervisor) return "Supervisor";
    const bot = source?.botId ? this.botById(source.botId) : undefined;
    return bot?.name ?? "Another bot";
  }

  admitWake(target: AgentInfo, source: AgentInfo, deliveryId: string = randomUUID()): void {
    const bot = target.botId ? this.botById(target.botId) : undefined;
    if (!bot) return;
    const since = Date.now() - BOT_WAKE_WINDOW_MS;
    const recent = bot.runs.filter(
      (run) => run.source === "bot" && !run.blocked && Date.parse(run.at) > since,
    ).length;
    const run: BotRun = {
      id: deliveryId,
      at: new Date().toISOString(),
      source: "bot",
      label: this.sourceName(source.id),
      fromSessionId: source.id,
    };
    if (recent >= BOT_WAKE_LIMIT) {
      this.record(bot, { ...run, id: `blocked:${deliveryId}`, blocked: true });
      throw new Error(
        `${bot.name} was already woken by bots ${BOT_WAKE_LIMIT} times in the last hour. Wait, or ask the person to message it.`,
      );
    }
    this.record(bot, run);
  }

  started(
    info: AgentInfo,
    prompt: Parameters<AgentBotHooks["started"]>[1],
  ): AgentItem["startedBy"] {
    const bot = info.botId ? this.botById(info.botId) : undefined;
    if (!bot) return undefined;
    const key = `bot-prompt:${prompt.id}`;
    const saved = this.store.supervisorRecord(key) as
      (NonNullable<AgentItem["startedBy"]> & { fromSessionId?: string }) | undefined;
    if (saved) this.store.deleteSupervisorRecords([key]);
    const startedBy: NonNullable<AgentItem["startedBy"]> & { fromSessionId?: string } = saved
      ? saved
      : prompt.trigger
        ? { kind: "webhook", label: `Webhook: ${prompt.trigger.source}` }
        : prompt.origin
          ? {
              kind: "bot",
              label: this.sourceName(prompt.origin.supervisorId),
              fromSessionId: prompt.origin.supervisorId,
            }
          : prompt.owner === "schedule"
            ? {
                kind: "schedule",
                label: this.scheduleName(prompt.id)
                  ? `Schedule: ${this.scheduleName(prompt.id)}`
                  : "Schedule",
              }
            : { kind: "you", label: "You" };
    // A bot's delivery was recorded when the loop limit let it through.
    const id = prompt.origin?.deliveryId ?? prompt.id;
    this.record(bot, {
      id,
      at: new Date().toISOString(),
      source: startedBy.kind,
      label: startedBy.label,
      ...(startedBy.fromSessionId ? { fromSessionId: startedBy.fromSessionId } : {}),
    });
    return { kind: startedBy.kind, label: startedBy.label };
  }

  // ─── Direct messages ─────────────────────────────────────────────────────────────────────────

  /**
   * Whom a chat answers for: the person behind the tag a direct message chat is answering, `null`
   * for a direct message chat between tags (it reaches nothing), `undefined` for any other chat.
   */
  actingFor(sessionId: string): Identity | null | undefined {
    const agent = this.store.agents().find((a) => a.id === sessionId);
    if (!agent?.dmThread) return undefined;
    return this.answering.get(sessionId) ?? null;
  }

  /**
   * Answers a tag in a direct message, as the bot, for the person who tagged it. It runs in the
   * bot's chat for that conversation (never its own chat, which holds what its owner discussed),
   * in an empty folder, with no tools of the harness's own: only `concors_control`, which reaches
   * what the bot's scope and that person's access both allow. Refuses when the owner said only
   * they may tag it, or when bots woke it too often lately.
   */
  async answerTag(op: BotTagOperation, identity: Identity): Promise<BotTagAnswer> {
    const bot = this.botById(op.botId);
    if (!bot || !bot.projectId)
      return { status: "failed", text: "I am no longer on this machine." };
    const done = this.store.supervisorRecord(`dm-tag:${op.tagId}`) as BotTagAnswer | undefined;
    if (done) return done;
    const remember = (answer: BotTagAnswer) => {
      this.store.saveSupervisorRecord(`dm-tag:${op.tagId}`, answer);
      return answer;
    };
    if (bot.onlyOwnerTags && !identity.owner)
      return remember({ status: "refused", text: "Only the person who added me can tag me." });
    const answers =
      this.options.answersTags ?? ((id: string) => supportsLockdown(this.providers.config(id)));
    let harness = bot.provider;
    try {
      harness = this.providers.config(bot.provider).label;
    } catch {
      // Named by its ID below.
    }
    if (!answers(bot.provider))
      return remember({
        status: "failed",
        text: `I run on ${harness}, which cannot answer direct messages yet. Claude Code, Codex and OpenCode bots can.`,
      });
    const label = `${op.by.kind === "bot" ? op.by.name : `Tagged by ${op.by.name}`} in ${op.conversationName}`;
    if (op.by.kind === "bot") {
      const since = Date.now() - BOT_WAKE_WINDOW_MS;
      const recent = bot.runs.filter(
        (run) => run.source === "bot" && !run.blocked && Date.parse(run.at) > since,
      ).length;
      if (recent >= BOT_WAKE_LIMIT) {
        this.record(bot, {
          id: `blocked:${op.tagId}`,
          at: new Date().toISOString(),
          source: "bot",
          label,
          blocked: true,
        });
        return remember({
          status: "refused",
          text: `Bots already woke me ${BOT_WAKE_LIMIT} times in the last hour. Ask me yourself to keep going.`,
        });
      }
    }
    const thread = await this.thread({ ...bot, projectId: bot.projectId }, op, identity);
    const previous = this.threadQueue.get(thread) ?? Promise.resolve();
    const turn = previous
      .catch(() => undefined)
      .then(() => this.runTag(bot, thread, op, identity, label));
    this.threadQueue.set(thread, turn);
    try {
      return remember(await turn);
    } finally {
      if (this.threadQueue.get(thread) === turn) this.threadQueue.delete(thread);
    }
  }

  /**
   * The bot's chat for this conversation and the person who tagged it, made the first time they
   * tag it there. Each person gets their own, so what the bot read for one (whose access may be
   * wider) is never in the context it answers another from. The owner keeps the chat made before
   * threads were per person.
   */
  private async thread(
    bot: Bot & { projectId: string },
    op: BotTagOperation,
    identity: Identity,
  ): Promise<string> {
    const person = identity.owner
      ? null
      : createHash("sha256").update(identity.person.id).digest("hex").slice(0, 16);
    const key = `${THREAD_KEY}${bot.id}:${op.conversationId}${identity.owner ? "" : `:${identity.person.id}`}`;
    const saved = this.store.supervisorRecord(key) as string | undefined;
    if (saved && this.store.agents().some((a) => a.id === saved && a.botId === bot.id))
      return saved;
    const sessionId = randomUUID();
    const directory = join(
      this.options.dmDirectory ?? join(tmpdir(), "concors-dm"),
      bot.id,
      person ? `${op.conversationId}-${person}` : op.conversationId,
    );
    await mkdir(directory, { recursive: true, mode: 0o700 });
    await this.agents.startScheduled(
      sessionId,
      bot.projectId,
      bot.provider,
      bot.model,
      `${bot.name} in ${op.conversationName}${identity.owner ? "" : `, for ${identity.person.name}`}`.slice(
        0,
        120,
      ),
      {
        botId: bot.id,
        dmThread: { conversationId: op.conversationId, conversationName: op.conversationName },
        // Its owner's to look at; nobody the workspace is shared with sees another conversation.
        onlyMe: true,
        createdBy: { id: "local", name: "", owner: true },
      },
      directory,
    );
    this.store.saveSupervisorRecord(key, sessionId);
    return sessionId;
  }

  private async runTag(
    bot: Bot,
    sessionId: string,
    op: BotTagOperation,
    identity: Identity,
    label: string,
  ): Promise<BotTagAnswer> {
    const before = this.store.agent(sessionId);
    const requestId = stableId(op.tagId, bot.id);
    this.store.saveSupervisorRecord(`bot-prompt:${requestId}`, {
      kind: op.by.kind === "bot" ? "bot" : "mention",
      label,
    });
    this.answering.set(sessionId, identity);
    try {
      const ended = this.turnEnded(sessionId, before.turnId);
      const result = await this.agents.request(
        {
          type: "agent.request",
          requestId,
          operation: { kind: "send", sessionId, text: tagPrompt(bot, op, identity) },
        },
        "mention",
      );
      if (result.outcome.status === "error") {
        this.store.deleteSupervisorRecords([`bot-prompt:${requestId}`]);
        return { status: "failed", text: `I could not start: ${result.outcome.message}` };
      }
      await ended;
      const agent = this.store.agent(sessionId);
      const reply = latestReply(this.store, agent)?.text.trim();
      if (agent.status === "failed" || !reply)
        return {
          status: "failed",
          text: agent.error ? `I stopped: ${agent.error.slice(0, 300)}` : "I had nothing to say.",
        };
      return { status: "answered", text: reply };
    } finally {
      this.answering.delete(sessionId);
    }
  }

  /** Resolves once the chat's turn after `previousTurn` is over (or after the time limit). */
  private turnEnded(sessionId: string, previousTurn: string | null): Promise<void> {
    return new Promise<void>((resolve) => {
      const timer = setTimeout(finish, TAG_ANSWER_MS);
      timer.unref();
      const check = () => {
        const agent = this.store.agents().find((a) => a.id === sessionId);
        if (!agent) return finish();
        if (
          agent.turnId &&
          agent.turnId !== previousTurn &&
          !agent.turnId.startsWith("pending:") &&
          ["idle", "done", "failed", "interrupted"].includes(agent.status) &&
          !agent.pending.length
        )
          finish();
      };
      function finish() {
        clearTimeout(timer);
        waiters.delete(sessionId);
        resolve();
      }
      const waiters = this.turnWaiters;
      waiters.set(sessionId, check);
    });
  }

  // ─── Wake on @mention ────────────────────────────────────────────────────────────────────────

  /** A person's message that @-mentions a bot hands the bot that message. */
  observe(event: AgentEvent): void {
    if (event.type === "agent.state") this.turnWaiters.get(event.agent.id)?.();
    if (event.type !== "agent.item") return;
    const item = event.item;
    if (item.kind !== "user" || item.origin || item.trigger || item.startedBy) return;
    if (!item.id.startsWith("prompt:") && !item.id.startsWith("steer:")) return;
    const index = item.text.lastIndexOf(SUPERVISOR_REFERENCES_MARKER);
    if (index < 0) return;
    let references: z.infer<typeof Reference>[];
    try {
      references = item.text
        .slice(index + SUPERVISOR_REFERENCES_MARKER.length)
        .split("\n")
        .map((line) => Reference.parse(JSON.parse(line)));
    } catch {
      return;
    }
    const text = item.text.slice(0, index).trim();
    const from = this.store.agents().find((a) => a.id === item.sessionId);
    if (!from || !text) return;
    // A bot works for the machine's owner: only the owner's own words wake it, and never from a
    // chat a teammate marked Only me, which its owner may not read either.
    if ((item.by && !item.by.owner) || !canSeeSession(LOCAL_OWNER, from)) return;
    const woken = new Set<string>();
    for (const reference of references) {
      if (reference.kind !== "Agent") continue;
      const mentioned = this.store.agents().find((a) => a.id === reference.id);
      const bot = mentioned?.botId ? this.botById(mentioned.botId) : undefined;
      if (!bot || woken.has(bot.id) || from.botId === bot.id) continue;
      woken.add(bot.id);
      void this.wake(bot, from, item, text).catch(() => undefined);
    }
  }
  private async wake(bot: Bot, from: AgentInfo, item: AgentItem, text: string): Promise<void> {
    const sessionId = this.current(bot);
    if (!sessionId) return;
    const target = this.store.agent(sessionId);
    const snapshot = this.store.snapshot();
    const workspace = from.supervisor
      ? null
      : [...snapshot.projects, ...(snapshot.closedProjects ?? [])].find(
          (p) => p.id === from.projectId,
        )?.name;
    const chat = from.supervisor ? "Supervisor" : from.paneName || from.tabName || from.name;
    const requestId = stableId(item.sessionId, item.id, bot.id);
    this.store.saveSupervisorRecord(`bot-prompt:${requestId}`, {
      kind: "mention",
      label: `Mentioned in ${chat}`,
      fromSessionId: from.id,
    });
    const where = `[${linkName(chat)}](concors://session/${from.id})${workspace ? ` in ${workspace}` : ""}`;
    const result = await this.agents.request(
      {
        type: "agent.request",
        requestId,
        operation: {
          kind: busy(target) ? "queue-add" : "send",
          sessionId,
          text: `The person mentioned you in ${where}:\n\n${quote(text)}`,
        },
      },
      "mention",
    );
    if (result.outcome.status === "error")
      this.store.deleteSupervisorRecords([`bot-prompt:${requestId}`]);
  }
}

/**
 * What a bot answering a tag is told. Its instructions (rebuilt every turn) carry its job; this
 * says where it is, for whom, and what it may not do.
 */
function tagPrompt(bot: Bot, op: BotTagOperation, identity: Identity): string {
  const who = identity.person.name || "the person who tagged you";
  const members = op.members.map((m) => (m.kind === "bot" ? `${m.name} (bot)` : m.name)).join(", ");
  const context = op.context.length
    ? `Earlier messages, oldest first:\n${op.context.map((m) => quote(`${m.author}: ${m.body}`)).join("\n")}\n\n`
    : "";
  return [
    `${op.by.name} tagged you in the direct message "${op.conversationName}" (members: ${members}).`,
    "",
    `${context}Their message:\n${quote(op.text)}`,
    "",
    `Answer in a few short sentences of plain text; your reply is posted there as ${bot.name}, for everyone in the conversation to read. You are answering for ${who}: concors_control reaches only the workspaces and chats they may open on this machine, and nothing else. Here you have no shell, file or web tools. Never answer other chats' approvals or what they ask the person, and do not start loops of bots tagging each other.`,
  ].join("\n");
}
