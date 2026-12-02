import { createHash, randomUUID } from "node:crypto";
import { access, mkdir, writeFile } from "node:fs/promises";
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
} from "@concors/protocol";
import type { WorkspaceStore } from "../workspace/store.ts";
import type { AgentBotHooks, AgentManager } from "../agents/manager.ts";
import type { ProviderRegistry } from "../agents/providers/registry.ts";
import type { ControlBots } from "../supervisor/manager.ts";
import { botInstructions, jobFile, memoryFile } from "./instructions.ts";

/** The newest runs a bot keeps; the loop limit counts within them, so it must be the larger. */
const RUNS_KEPT = 20;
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
  constructor(
    store: WorkspaceStore,
    agents: AgentManager,
    providers: ProviderRegistry,
    changed: (bots: Bot[]) => void,
  ) {
    this.store = store;
    this.agents = agents;
    this.providers = providers;
    this.changed = changed;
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
    const own = this.store.agents().filter((agent) => agent.botId === bot.id);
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
  /** The bot's instructions for its next turn (see `instructions.ts`). */
  instructions(bot: Bot): string {
    const snapshot = this.store.snapshot();
    const projects = [...snapshot.projects, ...(snapshot.closedProjects ?? [])];
    const home = projects.find((p) => p.id === bot.projectId);
    const reach =
      bot.scope === "all"
        ? projects.map((p) => p.name)
        : bot.scope.flatMap((id) => projects.find((p) => p.id === id)?.name ?? []);
    let harness = bot.provider;
    try {
      harness = this.providers.config(bot.provider).label;
    } catch {
      // A harness removed from Settings still has its ID to go by.
    }
    return botInstructions(bot, home, reach, harness);
  }

  async request(request: BotRequest): Promise<BotResult> {
    try {
      const op = request.operation;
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

  // ─── Wake on @mention ────────────────────────────────────────────────────────────────────────

  /** A person's message that @-mentions a bot hands the bot that message. */
  observe(event: AgentEvent): void {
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
