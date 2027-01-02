import { McpAppHost } from "../mcp-apps/host.ts";
import { isPersonalBotChat, sessionProjects, subscriptionEngine } from "@concors/protocol";
import { runsUnattended, UNATTENDED_REFUSAL } from "../triggers/manager.ts";
import { answeredWith, questionAnswers } from "./questions.ts";
import { NativeSessions } from "./native-sessions.ts";
import type { ProviderRequest, ProviderResult } from "@concors/protocol";
import { approvalActions } from "./approval-actions.ts";
import {
  AgentAccounts,
  accountBackendFactory,
  type AccountBackendFactory,
} from "./accounts/manager.ts";
import { carryOverText } from "./carry-over.ts";
import { defaultSettings, parseModels, turnControls } from "./controls.ts";
import { initialSettings, rememberable, supportedSettings } from "./remembered-settings.ts";
import { claimUploads, messageInputs, readUpload } from "./attachments.ts";
import { copyDeliverable, keepDeliverables } from "./deliverables.ts";
import { keepNamedFiles } from "./named-files.ts";
import { locateProjectFile } from "../files/locate.ts";
import { generatedImage, readMessageImages, type MessageImage } from "./images.ts";
import type { AgentAttachment, AgentUpload } from "@concors/protocol";
import { AGENT_USAGE_TTL_MS, unsupportedPlanUsage, type AgentPlanUsage } from "@concors/protocol";
import { normalizeCommandExecutionCommand } from "./codex/command-display.ts";
import { randomUUID } from "node:crypto";
import { titleFallback } from "./title.ts";
import { homedir } from "node:os";
import { stat } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { MemoryKillWatch } from "../host/memory-kills.ts";
import { z } from "zod";
import {
  AgentAttachmentSchema,
  AgentFileSchema,
  MAX_MESSAGE_ATTACHMENTS,
  MAX_MESSAGE_IMAGES,
  AgentControlsSchema,
  type AgentControls,
  SUB_AGENT_STEPS,
  parseAgentCommand,
  AgentQuestionSchema,
  type AgentInfo,
  type AgentItem,
  type AgentEvent,
  type AgentPending,
  type AgentRequest,
  type AgentResult,
  type AgentSettings,
  isDefaultTabName,
  type WorkspaceSnapshot,
} from "@concors/protocol";
import type { WorkspaceStore } from "../workspace/store.ts";
import { ProviderRegistry } from "./providers/registry.ts";
import { claudePermissionModes } from "./providers/claude.ts";
import { elicitationQuestions, elicitationContent } from "./elicitation.ts";
import { preapprovedTool } from "./preapproved.ts";
import { PROJECT_FOLDER_TOOL } from "../projects/anchor.ts";
import { mapCodexItem } from "./codex/items.ts";

import {
  createProvider,
  type AgentProviderFactory,
  type AgentToolContext,
} from "./providers/index.ts";
import type { ConversationProvider as AgentProvider } from "./providers/contract.ts";
import {
  agentProviderName,
  findAgentModel,
  isUntitledChat,
  UNTITLED_CHAT_NAME,
  NativeSessionSchema,
  type AgentProviderCatalog,
} from "@concors/protocol";
export type { AgentProviderFactory } from "./providers/index.ts";
export type { ConversationProvider as AgentProvider } from "./providers/contract.ts";

const ObjectValue = z.record(z.string(), z.unknown());
const Turn = z.object({
  id: z.string(),
  status: z.string(),
  items: z.array(z.unknown()).default([]),
  error: z
    .object({ message: z.string(), codexErrorInfo: z.unknown().optional() })
    .nullable()
    .optional(),
});
const ThreadResponse = z.object({
  thread: z.object({ id: z.string(), turns: z.array(Turn).default([]) }),
  model: z.string().optional(),
});
const Scope = z.object({ threadId: z.string(), turnId: z.string() });

/** A message's files: inline ones from older clients, and ones uploaded ahead of it. */
interface MessageFiles {
  attachments?: AgentAttachment[] | undefined;
  uploads?: AgentUpload[] | undefined;
}
/** In the order the chat lists them, which is the order `read-attachment` counts in. */
const messageFiles = (files: MessageFiles): (AgentAttachment | AgentUpload)[] => [
  ...(files.attachments ?? []),
  ...(files.uploads ?? []),
];

/**
 * Concors runs `/clear` itself for these agents, whatever the CLI offers: the pane starts a new
 * conversation and the old one is kept to resume, as Codex and Claude Code keep a cleared session.
 */
const CLEARABLE_ENGINES = ["codex", "claude", "opencode", "antigravity"];
/** Antigravity runs on the shared ACP engine but is offered like the main agents, by its own id. */
const clearKey = (info: Pick<AgentInfo, "engine" | "provider">) =>
  info.provider === "antigravity" ? info.provider : (info.engine ?? info.provider);
/** Providers the model picker lists while not installed; a chat's install card can install them. */
const OFFERED_UNINSTALLED = ["codex", "claude", "opencode", "antigravity"];
function withClear(controls: AgentControls, engine: string): AgentControls {
  if (!CLEARABLE_ENGINES.includes(engine)) return controls;
  return {
    ...controls,
    commands: [
      ...controls.commands.filter((command) => command.name !== "clear"),
      {
        name: "clear",
        description: "Start a new conversation here; this one stays in Resume a chat",
        kind: "command",
      },
    ],
  };
}
interface PendingResolver {
  nativeDecisions?: Map<string, unknown>;
  providerId: string | number;
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
}
interface Runtime {
  provider: AgentProvider;
  ready: Promise<AgentProvider>;
  pending: Map<string, PendingResolver>;
  closed: boolean;
  cancelledTurn: string | null;
  reloadWhenIdle: boolean;
  /** Whether this CLI has reported its mode yet: its first report is only where it starts. */
  modeReported?: boolean;
  /** Sub-agent rows still working in the background, by item id; the CLI must stay up for them. */
  background: Set<string>;
  /**
   * The conversation so far, for the next prompt of a chat that went on in a new session because
   * its CLI no longer had the old one (see carry-over.ts).
   */
  carryOver?: string;
}

/** Whether a resume failed only because the provider never saved the thread. */
function missingThread(engine: string, threadId: string, error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (engine === "codex") return error.message === `no rollout found for thread id ${threadId}`;
  if (engine === "claude")
    return error.message.endsWith(`No conversation found with session ID: ${threadId}`);
  return false;
}

/** Claude's tools that change files. Their approvals reach the daemon as commands, named by tool. */
/** What a chat is sent when the machine switches away from the account whose limit stopped it. */
const CONTINUE_AFTER_LIMIT = "Continue from where you stopped.";
/** Past the reset the provider named, so the account has room again when the bot asks. */
const LIMIT_RESET_MARGIN = 30_000;
/**
 * When a bot the plan limit stopped carries on by itself: shortly after the reset. A reset that is
 * unknown or already past gives no time, so a provider that keeps refusing cannot make a loop.
 */
export function limitContinueTime(
  resetsAt: string | null,
  now = Date.now(),
  margin = LIMIT_RESET_MARGIN,
): string | null {
  const reset = resetsAt ? Date.parse(resetsAt) : NaN;
  if (Number.isNaN(reset) || reset <= now) return null;
  return new Date(reset + margin).toISOString();
}
/**
 * When an account that ran out has room again: the latest reset among the windows it used up.
 * Codex names no window on the failed turn, so a window that is not full is not the one waited
 * for, and none full or none dated gives no time.
 */
export function exhaustedReset(usage: AgentPlanUsage, now = Date.now()): string | null {
  if (usage.status !== "available") return null;
  const resets = usage.windows
    .filter((window) => (window.usedPercent ?? 0) >= 100)
    .map((window) => (window.resetsAt ? Date.parse(window.resetsAt) : NaN));
  if (!resets.length || resets.some((time) => Number.isNaN(time))) return null;
  const latest = Math.max(...resets);
  return latest > now ? new Date(latest).toISOString() : null;
}
const LIMIT_RESET_OWNER = "limit-reset";
const FILE_TOOLS = new Set(["Write", "Edit", "MultiEdit", "NotebookEdit"]);

/**
 * Done describes the turn it was marked on. True when `next` holds new work or a new request,
 * which brings the task back.
 */
export function reopens(prior: AgentInfo, next: AgentInfo): boolean {
  return (
    !!prior.done &&
    (next.turnId !== prior.turnId ||
      // Any change away from a finished turn, a follow-up that failed to start included.
      (next.status !== prior.status && next.status !== "done" && next.status !== "idle") ||
      (!!next.queuePaused && !prior.queuePaused) ||
      // A follow-up added to a queue that waits to be resumed.
      (!!next.queuePaused && (next.queue?.length ?? 0) > (prior.queue?.length ?? 0)) ||
      next.pending.some((p) => !prior.pending.some((old) => old.id === p.id)))
  );
}

export class AgentManager {
  readonly #store: WorkspaceStore;
  readonly #emit: (event: AgentEvent) => void;
  readonly #workspaceChanged: () => void;
  readonly #factory: AgentProviderFactory;
  readonly #runtimes = new Map<string, Runtime>();
  /** Bots waiting for their plan limit to reset, by chat. */
  readonly #limitTimers = new Map<string, ReturnType<typeof setTimeout>>();
  /** Agents replaying a whole history, whose items clients load as a page rather than one by one. */
  readonly #forkReplies = new Map<string, AgentItem[]>();
  readonly #quiet = new Map<string, { changed: boolean }>();
  /** Replies whose named files are being copied, so a repeated completion does not copy twice. */
  readonly #keeping = new Set<string>();
  /** New chats started from remembered settings, checked once their provider reports its options. */
  readonly #remembered = new Map<string, AgentSettings>();
  /**
   * Plan limits belong to an account, so every session of a provider shares one lookup. Keyed by
   * the provider configuration, not the engine: two Claude configurations can sign in to
   * different accounts.
   */
  readonly #usage = new Map<string, { at: number; usage: Promise<AgentPlanUsage> }>();
  #closed = false;
  #memoryTimer: ReturnType<typeof setInterval> | undefined;
  private mutations = new Set<string>();
  /** Async questions whose answer is being steered into the running turn. */
  private answering = new Set<string>();
  private draining = new Set<string>();
  private deliveries = new Map<string, string>();
  private registry: ProviderRegistry;
  readonly accounts: AgentAccounts;
  private nativeSessions: NativeSessions;
  private catalogGeneration = 0;
  private catalogs = new Map<
    string,
    {
      expires: number;
      value: Promise<AgentProviderCatalog[]>;
      result?: AgentProviderCatalog;
    }
  >();
  private readonly tools: ((info: AgentInfo) => AgentToolContext) | undefined;
  /** Cards from the machine's MCP servers, and their calls back to those servers. */
  private readonly mcpApps: McpAppHost;
  private readonly cardCalls = new Map<string, Promise<Record<string, unknown>>>();
  private readonly cardResults = new Map<string, Record<string, unknown>>();
  private readonly stopVersionWatch: () => void;
  constructor(
    store: WorkspaceStore,
    emit: (event: AgentEvent) => void,
    workspaceChanged: () => void,
    factory: AgentProviderFactory = createProvider,
    registry: ProviderRegistry = new ProviderRegistry(),
    accountFactory?: AccountBackendFactory,
    tools?: (info: AgentInfo) => AgentToolContext,
  ) {
    this.tools = tools;
    this.registry = registry;
    this.mcpApps = new McpAppHost(() => registry.mcpServers());
    this.#store = store;
    this.#emit = emit;
    // Old closed chats removed to make room for a new one: stop anything still attached to them,
    // and send the whole list, which clients take as the full set of sessions.
    store.onAgentsRetired = (retired) => {
      for (const { id } of retired) this.#stop(id);
      this.#emit({ type: "agent.list", agents: store.agents(), retired });
    };
    // Chats from a removed workspace that joined the one just opened on their folder.
    store.onAgentsMoved = (moved) => {
      for (const agent of moved) this.#emit({ type: "agent.state", agent });
    };
    // Switching provider or resuming another session can leave the pane's old agent hidden. It
    // runs after the change's own agent events, so those never overwrite the names it records.
    this.#workspaceChanged = () => {
      workspaceChanged();
      queueMicrotask(() => this.workspaceEdited());
    };
    this.#factory = factory;
    this.nativeSessions = new NativeSessions(factory, registry);
    this.accounts = new AgentAccounts(accountFactory ?? accountBackendFactory(registry), (info) => {
      // A provider-scoped sign-in (Settings → Subscriptions) refreshes every directory's sessions.
      const providerScoped = info.id.startsWith("provider-account:");
      const signedIn = (current: AgentInfo) =>
        (providerScoped || current.directory === info.directory) &&
        current.provider === info.provider;
      // The sign-in answers an expired one.
      for (const current of this.#store.agents())
        if (current.signInExpired && signedIn(current))
          this.update(current.id, { signInExpired: false, updatedAt: current.updatedAt });
      this.refreshSessions(signedIn);
    });
    // A new CLI version can bring new models: rediscover them, and let idle chats restart on the
    // new binary. Conversations keep their threads; only credentials changes restart empty ones.
    this.stopVersionWatch = registry.onVersionChange((ids) =>
      this.refreshSessions((current) => {
        try {
          return ids.includes(this.registry.baseId(this.registry.config(current.provider)));
        } catch {
          return false;
        }
      }, false),
    );
    // Beside the workspace database, or beside a test's own attachments.
    const attachments = store.attachmentsDirectory;
    const memory = new MemoryKillWatch(
      basename(attachments) === "attachments"
        ? join(dirname(attachments), "memory-kills.json")
        : attachments + "-memory-kills.json",
    );
    const outOfMemory = memory.ranOutSinceRecorded();
    memory.record();
    this.#memoryTimer = setInterval(() => memory.record(), 60_000);
    this.#memoryTimer.unref();
    // A chat that finished its turn while sub-agents it sent to the background kept working lost
    // them too, and would otherwise read as done with nothing more to come.
    for (const info of store.agents())
      if (["starting", "working", "needs_input"].includes(info.status) || info.backgroundAgents) {
        const error = outOfMemory
          ? "This machine ran out of memory, which stopped its agents. Your saved conversation can be continued; the previous prompt will not be resent. A machine with more memory, or swap, keeps large tasks running."
          : "The daemon restarted. Your saved conversation can be continued; the previous prompt will not be resent.";
        store.finishDelegatedTurn(info, "interrupted", error);
        store.saveAgent({
          ...info,
          status: "interrupted",
          backgroundAgents: 0,
          queuePaused: true,
          pending: info.pending.filter((p) => p.asynchronous),
          attention: info.pending.some((p) => p.asynchronous) ? info.attention : null,
          turnId: null,
          error,
          revision: info.revision + 1,
          updatedAt: new Date().toISOString(),
        });
      }
    for (const item of store.runningBackgroundItems())
      store.saveAgentItem({ ...item, status: "interrupted" });
    // Bots that were waiting for their plan limit to reset when the daemon stopped.
    for (const info of store.agents())
      if (info.limit?.continuesAt) this.scheduleLimitContinue(info);
    queueMicrotask(() => {
      if (!this.#closed)
        for (const info of store.agents())
          void this.drain(info.id).catch((error) => this.fail(info.id, error));
    });
  }
  private async drain(id: string): Promise<void> {
    if (this.#closed || this.draining.has(id) || this.mutations.has(id)) return;
    const info = this.#store.agent(id),
      head = info.queue?.[0];
    if (!head || info.queuePaused || !["idle", "done"].includes(info.status)) return;
    const request = this.#store.queuedRequest(head.id, id);
    if (!request) {
      this.update(id, {
        queuePaused: true,
        error: "Queued message is unavailable. Remove it and try again.",
      });
      return;
    }
    this.draining.add(id);
    this.deliveries.set(request.requestId, head.id);
    try {
      const trigger = this.triggerLabel?.(head.id);
      if (trigger && runsUnattended(info)) {
        const next = this.#store.rejectQueued(id, head.id, UNATTENDED_REFUSAL);
        this.#emit({ type: "agent.state", agent: next });
        return;
      }
      const result = await this.request(request, trigger ? "webhook" : "local");
      if (result.outcome.status === "error") {
        if (!this.#store.queuedRequest(head.id, id))
          this.#store.finishQueuedCompletion(head.id, id, {
            status: "failed",
            result: result.outcome.message.slice(0, 7000),
          });
        this.update(id, { queuePaused: true, error: result.outcome.message });
      }
    } finally {
      this.deliveries.delete(request.requestId);
      this.draining.delete(id);
      queueMicrotask(() => {
        void this.drain(id).catch((error) => this.fail(id, error));
        // A delivered /clear leaves this agent hidden; its CLI was kept only for the delivery.
        this.releaseHidden();
      });
    }
  }
  /**
   * Sends a message into the running turn, with any attachments saved as a sent message's are.
   * A queued follow-up leaves the queue only once the agent has taken it. The message is shown
   * as its own item, which keeps the attachments so the chat can open them later.
   */
  private async steer(
    info: AgentInfo,
    runtime: Runtime,
    turnId: string,
    requestId: string,
    text: string,
    files: MessageFiles & { origin?: AgentItem["origin"] },
    queued?: { remove: string; request: AgentRequest },
  ): Promise<void> {
    const uploaded = messageFiles(files).length
      ? await messageInputs(this.#store.attachmentsDirectory, info.id, files)
      : [];
    await runtime.provider.request("session/steer", {
      threadId: info.threadId,
      turnId,
      text,
      input: [...(text ? [{ type: "text", text }] : []), ...uploaded],
    });
    if (queued) {
      const current = this.#store.agent(info.id);
      const next = {
        ...current,
        queue: (current.queue ?? []).filter((entry) => entry.id !== queued.remove),
        revision: current.revision + 1,
      };
      this.reserve(queued.request, next, { remove: queued.remove });
      this.#emit({ type: "agent.state", agent: next });
    }
    const itemId = `steer:${requestId}`;
    const attachments = messageFiles(files);
    const trigger = queued ? this.triggerLabel?.(queued.remove) : undefined;
    if (attachments.length) this.#store.saveAgentItemAttachments(info.id, itemId, attachments);
    this.item(info.id, turnId, {
      id: itemId,
      kind: "user",
      title: trigger
        ? `Webhook · ${trigger.source} · steering`
        : files.origin
          ? "From Supervisor · steering"
          : "You · steering",
      ...(trigger ? { trigger } : {}),
      ...(files.origin ? { origin: files.origin } : {}),
      ...(attachments.length
        ? { attachments: attachments.map(({ name, mime }) => ({ name, mime })) }
        : {}),
      text,
      detail: "",
      status: "completed",
    });
  }
  /**
   * A change that is not activity of the chat's own, such as its CLI starting because someone
   * opened it: the chat keeps its time and its place among the recent ones. The time is read here
   * rather than passed in, because a message sent while the CLI starts has already moved it on.
   */
  /** A scheduled check-in that ended with nothing to choose from needs no one: it marks itself done. */
  finishCheckIn(id: string, turnId: string) {
    const info = this.#store.agents().find((agent) => agent.id === id);
    if (!info || info.done || info.turnId !== turnId || info.pending.length) return;
    if (info.status !== "done" && info.status !== "idle") return;
    // Follow-ups that wait to be resumed still need someone.
    if (info.queue?.length) return;
    if (this.#store.taskProposal(id, turnId)?.nextSteps?.length) return;
    this.update(id, { done: true, updatedAt: info.updatedAt });
  }
  private updateQuietly(id: string, patch: Partial<AgentInfo>): AgentInfo {
    return this.update(id, { ...patch, updatedAt: this.#store.agent(id).updatedAt });
  }
  /** Saves an action with the agent it leaves behind, out of Done if the action brings new work. */
  private reserve(
    request: AgentRequest,
    info: AgentInfo,
    queue?: Parameters<WorkspaceStore["reserveAgentAction"]>[2],
  ): void {
    if (info.done && reopens(this.#store.agent(info.id), info)) delete info.done;
    this.#store.reserveAgentAction(request, info, queue);
  }

  private update(id: string, patch: Partial<AgentInfo>): AgentInfo {
    const prior = this.#store.agent(id);
    const next = {
      ...prior,
      ...patch,
      revision: prior.revision + 1,
      updatedAt: patch.updatedAt ?? new Date().toISOString(),
    };
    if (next.pending.some((p) => !prior.pending.some((old) => old.id === p.id)))
      next.attention = {
        id: randomUUID(),
        kind: "needs_input",
        createdAt: next.updatedAt,
        seen: false,
      };
    else if (next.pending.length && prior.attention?.kind === "needs_input")
      next.attention = patch.attention === undefined ? prior.attention : patch.attention;
    else if (next.status === "done" && (prior.status !== "done" || next.turnId !== prior.turnId))
      next.attention = { id: randomUUID(), kind: "done", createdAt: next.updatedAt, seen: false };
    else if (!["done", "needs_input"].includes(next.status)) next.attention = null;
    // A failure reported again on the same turn, such as a retry that could not start, is news too.
    if (reopens(prior, next) || (prior.done && typeof patch.error === "string")) delete next.done;
    if (
      prior.turnId === next.turnId &&
      (next.status === "done" || next.status === "failed" || next.status === "interrupted")
    )
      this.#store.finishDelegatedTurn(prior, next.status, next.error);
    this.#store.saveAgent(next);
    // A new turn, an account switch or a cancel ends the wait with the limit it belonged to.
    if (prior.limit?.continuesAt !== next.limit?.continuesAt) this.scheduleLimitContinue(next);
    this.#emit({ type: "agent.state", agent: next });
    const runtime = this.#runtimes.get(id);
    if (
      runtime?.reloadWhenIdle &&
      !runtime.background.size &&
      !["starting", "working", "needs_input"].includes(next.status)
    ) {
      runtime.closed = true;
      this.#runtimes.delete(id);
      void runtime.provider.close().catch(() => undefined);
    }
    // A turn that finishes after its pane was closed has nobody left to show it to.
    else if (
      runtime &&
      ["working", "needs_input"].includes(prior.status) &&
      !["starting", "working", "needs_input"].includes(next.status)
    )
      queueMicrotask(() => this.releaseHidden());
    if (["idle", "done"].includes(next.status) && next.queue?.length && !next.queuePaused)
      queueMicrotask(() => {
        void this.drain(id).catch((error) => this.fail(id, error));
      });
    return next;
  }
  /** Gives a chat its short title; nothing else about it changes, not even when it last changed. */
  retitle(id: string, name: string): void {
    const prior = this.#store.agent(id);
    if (prior.name === name) return;
    const next = { ...prior, name, revision: prior.revision + 1 };
    this.#store.saveAgent(next);
    this.#emit({ type: "agent.state", agent: next });
  }
  recordSupervisorUpdate(id: string, item: AgentItem): void {
    const source = this.#store.agent(id);
    if (!source.supervisor && !source.personalBot)
      throw new Error("Expected an active coordinating session");
    this.item(id, item.turnId, item);
  }
  private item(
    id: string,
    turnId: string,
    value: Pick<
      AgentItem,
      | "id"
      | "kind"
      | "title"
      | "text"
      | "detail"
      | "status"
      | "presentation"
      | "attachments"
      | "origin"
      | "trigger"
    >,
    previous = this.#store.agentItem(id, value.id),
  ): void {
    const item = this.#store.saveAgentItem({
      ...value,
      sessionId: id,
      turnId,
      position: previous?.position ?? 0,
      revision: previous?.revision ?? 0,
      createdAt: previous?.createdAt ?? new Date().toISOString(),
    });
    const replay = this.#quiet.get(id);
    if (!replay) this.#emit({ type: "agent.item", item });
    else if (
      !previous ||
      JSON.stringify({ ...previous, revision: 0 }) !== JSON.stringify({ ...item, revision: 0 })
    )
      replay.changed = true;
  }
  /** New chats open with the provider last chosen on this machine, while it is still usable. */
  private newChatProvider(): string {
    for (const id of this.#store.agentDefaultProviders()) {
      try {
        const config = this.registry.config(id);
        if (config.enabled && this.registry.installed(config)) return id;
      } catch {
        // Removed from Settings → Providers since it was chosen.
      }
    }
    return "codex";
  }
  private fail(id: string, error: unknown): void {
    if (this.#closed) return;
    const runtime = this.#runtimes.get(id);
    if (runtime) {
      runtime.closed = true;
      for (const itemId of runtime.background) {
        const item = this.#store.agentItem(id, itemId);
        if (item?.status === "running")
          this.item(id, item.turnId, { ...item, status: "interrupted" });
      }
      for (const pending of runtime.pending.values())
        pending.reject(new Error("Agent connection ended"));
      runtime.pending.clear();
      this.#runtimes.delete(id);
      void runtime.provider.close().catch(() => undefined);
    }
    const current = this.#store.agent(id);
    // A turn that fails is news; a resting chat whose CLI could not start, or stopped, is not.
    const activity = ["working", "needs_input"].includes(current.status);
    this.update(id, {
      status: "failed",
      ...(!current.threadId && current.status === "starting" ? { controls: undefined } : {}),
      backgroundAgents: 0,
      queuePaused: true,
      pending: current.pending.filter((p) => p.asynchronous),
      error: (error instanceof Error ? error.message : String(error)).slice(0, 4000),
      ...(activity ? {} : { updatedAt: current.updatedAt }),
    });
  }
  /**
   * Asks the provider behind a session what is left of its plan. Only a connected session can
   * answer, since the provider owns the account; starting one just to read usage would launch a
   * CLI behind someone's back.
   */
  private async planUsage(info: AgentInfo): Promise<AgentPlanUsage> {
    const engine = info.engine ?? info.provider;
    const provider = this.#runtimes.get(info.id)?.provider;
    if (!provider) return unsupportedPlanUsage(engine, "Open this agent to see its plan usage.");
    const read = provider.planUsage?.bind(provider);
    if (!read) return unsupportedPlanUsage(engine, "This provider does not report plan limits.");
    return this.cachedPlanUsage(`session:${info.provider}`, read);
  }
  private cachedPlanUsage(key: string, read: () => Promise<AgentPlanUsage>) {
    const cached = this.#usage.get(key);
    if (cached && Date.now() - cached.at < AGENT_USAGE_TTL_MS) return cached.usage;
    const usage = read();
    const entry = { at: Date.now(), usage };
    this.#usage.set(key, entry);
    // A failure is reported to whoever asked and retried by the next request, never cached.
    usage.catch(() => {
      if (this.#usage.get(key) === entry) this.#usage.delete(key);
    });
    return usage;
  }

  private provider(id: string): Promise<AgentProvider> {
    const existing = this.#runtimes.get(id);
    if (existing) return existing.ready;
    if (this.#closed) return Promise.reject(new Error("Daemon is shutting down"));
    // npm rewrites the package while it updates; a CLI launched mid-write would not start.
    let updating: Promise<void> | undefined;
    try {
      updating = this.registry.pendingUpdate(this.registry.config(this.#store.agent(id).provider));
    } catch {
      // A provider that is no longer set up fails below with its own explanation.
    }
    if (updating) return updating.then(() => this.provider(id));
    if (this.#runtimes.size >= 8) {
      const idle = [...this.#runtimes].find(
        ([key, runtime]) =>
          !runtime.background.size &&
          ["idle", "done", "failed", "interrupted"].includes(this.#store.agent(key).status),
      );
      if (!idle) return Promise.reject(new Error("Up to eight agents can run at once"));
      idle[1].closed = true;
      this.#runtimes.delete(idle[0]);
      void idle[1].provider.close();
    }
    const info = this.#store.agent(id);
    const tools = this.tools?.(info);
    const conversationEnv = this.registry.conversationEnvironment(info.provider, info.threadId);
    // A Claude conversation kept under another account's directory is brought into this one.
    this.registry.restoreClaudeConversation(info.provider, info.threadId);
    const provider = this.#factory(
      info.directory,
      (method, params, requestId) => this.approval(id, method, params, requestId),
      info.provider,
      {
        ...tools,
        env: { ...tools?.env, ...conversationEnv },
      },
    );
    const runtime: Runtime = {
      provider,
      ready: Promise.resolve(provider),
      pending: new Map(),
      closed: false,
      cancelledTurn: null,
      reloadWhenIdle: false,
      background: new Set(),
    };
    this.#runtimes.set(id, runtime);
    provider.onNotification((method, params) => {
      if (!runtime.closed && !this.#closed)
        try {
          this.notification(id, method, params);
        } catch (error) {
          this.fail(id, error);
        }
    });
    provider.onFailure((error) => {
      if (!runtime.closed) this.fail(id, error);
    });
    runtime.ready = (async () => {
      await provider.initialize();
      const options = {
        cwd: info.directory,
        approvalPolicy: "on-request",
        sandbox: "workspace-write",
        ...(info.model ? { model: info.model } : {}),
      };
      let response: z.infer<typeof ThreadResponse>;
      try {
        response = ThreadResponse.parse(
          await provider.request(info.threadId ? "thread/resume" : "thread/start", {
            ...options,
            ...(info.threadId ? { threadId: info.threadId } : {}),
            // ACP numbers turns by counting, and a replay can count fewer than were shown (see
            // the ACP provider): new turns go on after the highest number this chat already used.
            ...(info.threadId && (info.engine ?? info.provider) === "acp"
              ? { turnFloor: this.#store.highestNativeTurn(info.id, `acp:${info.threadId}:`) }
              : {}),
          }),
        );
      } catch (error) {
        // Codex can discard a thread closed before its first turn (including on sign-in), and
        // Claude only saves a conversation once it has a message. Only replace that empty
        // thread; never discard history or replay reserved prompts.
        if (
          !info.threadId ||
          !missingThread(this.registry.config(info.provider).engine, info.threadId, error) ||
          runtime.closed ||
          this.#closed
        )
          throw error;
        // A conversation with history the CLI has since deleted (Claude Code keeps transcripts
        // 30 days by default) goes on in a new session, given the messages Concors kept.
        const engine = this.registry.config(info.provider).engine;
        const lost = info.nativeImport || this.#store.hasAgentProviderHistory(id);
        // Codex keeps its rollouts; one missing there is not a cleanup, so history stays as it is.
        if (lost && engine !== "claude") throw error;
        response = ThreadResponse.parse(await provider.request("thread/start", options));
        if (lost) {
          const context = carryOverText(this.#store.agentMessages(id));
          if (context) runtime.carryOver = context;
          this.item(id, `recovered:${response.thread.id}`, {
            id: `recovered:${response.thread.id}`,
            kind: "system",
            title: "New session",
            text: `${this.registry.config(info.provider).label} no longer had this conversation, so it continues in a new session${context ? ", given the messages so far" : ""}.`,
            detail: error instanceof Error ? error.message : "",
            status: "completed",
          });
        }
      }
      if (runtime.closed || this.#closed) throw new Error("Agent connection ended");
      this.updateQuietly(id, {
        threadId: response.thread.id,
        model: response.model ?? info.model,
        engine: this.registry.config(info.provider).engine,
        providerLabel: this.registry.config(info.provider).label,
      });
      try {
        const models = parseModels(
          await provider.request("model/list", {}),
          this.registry.config(info.provider).models,
        );
        this.updateQuietly(id, { models });
        const revision = `${this.registry.revision}:${this.catalogGeneration}`;
        const result: AgentProviderCatalog = {
          id: info.provider,
          label: this.registry.config(info.provider).label,
          revision,
          models,
          loaded: true,
        };
        if (this.catalogs.size >= 128)
          this.catalogs.delete(this.catalogs.keys().next().value ?? "");
        this.catalogs.set(JSON.stringify([info.directory, info.provider, revision]), {
          expires: Date.now() + 60000,
          result,
          value: Promise.resolve([result]),
        });
      } catch {
        /* Older providers can still run their configured model. */
      }
      try {
        const modes = z
          .object({ data: z.array(z.object({ mode: z.string().nullable().optional() })) })
          .parse(await provider.request("collaborationMode/list", {}));
        this.updateQuietly(id, { supportsPlan: modes.data.some((mode) => mode.mode === "plan") });
      } catch {
        this.updateQuietly(id, { supportsPlan: false });
      }
      try {
        this.updateQuietly(id, {
          controls: withClear(
            {
              ...AgentControlsSchema.parse(await provider.request("session/controls")),
              ...(info.supervisor || info.personalBot
                ? { fork: false, forkFromTurn: false, importSessions: false }
                : {}),
            },
            clearKey(info),
          ),
        });
      } catch {
        // Older transports have no capability contract. They do not receive new controls.
      }
      const remembered = this.#remembered.get(id);
      if (remembered) {
        this.#remembered.delete(id);
        // Restores what startup notifications (such as a provider's own current mode) replaced.
        const current = this.#store.agent(id);
        this.update(id, {
          settings: supportedSettings(remembered, current),
          updatedAt: current.updatedAt,
        });
      }
      // Rehydrate provider history after restart using stable item and turn identities. A replay
      // is the whole history, whether a resumed session's first or a saved chat's after restart:
      // save it in one commit and have clients load its latest page, rather than streaming every
      // item, which drew the chat from the top down (and took seconds of disk flushes on a long
      // session). The first read of a chat starts its provider, so it replays before answering.
      const replay = { changed: false };
      this.#quiet.set(id, replay);
      // ACP has no turn or message IDs, so both are numbered by counting (see the ACP provider),
      // and a count can drift from the agent's own: agy ends a prompt as soon as a steer arrives,
      // streams both answers as one, then saves them as two turns. Matched by number, a replay
      // copied old answers to the bottom of the chat and wrote over the latest ones. A turn this
      // chat recorded as it happened keeps what it showed; the replay only completes a message
      // the chat never saw finish.
      const counted = (info.engine ?? info.provider) === "acp";
      try {
        this.#store.transaction(() => {
          for (const turn of response.thread.turns) {
            const turnId = this.#store.nativeTurn(id, turn.id);
            const recorded = counted && turnId !== turn.id;
            for (const raw of turn.items) {
              if (recorded) {
                const saved = this.#store.agentItem(id, String(ObjectValue.parse(raw)["id"]));
                if (!saved || saved.status === "completed") continue;
              }
              this.lifecycle(id, turnId, raw, true);
            }
          }
        });
      } finally {
        this.#quiet.delete(id);
      }
      if (replay.changed) {
        const current = this.#store.agent(id);
        this.update(id, {
          historyRevision: (current.historyRevision ?? 0) + 1,
          updatedAt: current.updatedAt,
        });
      }
      if (info.threadId) {
        const active = response.thread.turns.findLast((t) => t.status === "inProgress");
        if (active) {
          this.update(id, { status: "working", turnId: active.id, error: null });
          throw new Error(
            "The previous turn is still active; interrupt it before sending another prompt",
          );
        }
      }
      return provider;
    })();
    return runtime.ready;
  }
  /**
   * An empty conversation created before authentication may never have been persisted by the
   * provider. Start it afresh with the new credentials instead of resuming a phantom ID.
   * Conversations with provider history and explicitly imported native sessions are durable.
   * Idle runtimes are dropped so the next send reloads the freshly selected credentials.
   *
   * Clients only accept a prompt for a chat that has a thread, so an open empty chat gets its
   * fresh thread straight away, as a new chat does. Chats without a running CLI keep their
   * thread ID: resuming it later starts afresh if the provider never saved it.
   */
  /**
   * The machine-wide MCP servers changed. Agents load them when their CLI starts, so idle ones
   * restart and keep their conversations, and busy ones reload once they are idle.
   */
  mcpServersChanged(): void {
    this.mcpApps.reset();
    this.refreshSessions(() => true, false);
  }
  private refreshSessions(matches: (info: AgentInfo) => boolean, resetEmptyThreads = true): void {
    this.catalogs.clear();
    this.catalogGeneration++;
    this.#usage.clear();
    const restart: string[] = [];
    for (const current of this.#store.agents()) {
      if (!matches(current)) continue;
      if (
        ["starting", "working", "needs_input"].includes(current.status) ||
        this.#runtimes.get(current.id)?.background.size
      ) {
        const runtime = this.#runtimes.get(current.id);
        if (runtime) runtime.reloadWhenIdle = true;
        continue;
      }
      // New credentials answer an error the old ones caused, such as an expired token, so it
      // should not stay above the composer until the chat is reopened. A failed chat is ready
      // again; its next prompt starts a session with the new account.
      const broken = Boolean(current.error) || current.status === "failed";
      if (resetEmptyThreads && broken)
        this.update(current.id, {
          error: null,
          ...(current.status === "failed" ? { status: "idle" as const } : {}),
          updatedAt: current.updatedAt,
        });
      const runtime = this.#runtimes.get(current.id);
      if (!runtime) {
        // A new chat opened before signing in failed to start and lost its runtime, so it has no
        // thread and its composer stays disabled. Start it now with the new account instead of
        // waiting for the chat to be reopened.
        if (
          resetEmptyThreads &&
          broken &&
          !current.nativeImport &&
          !this.#store.hasAgentProviderHistory(current.id)
        ) {
          if (current.threadId)
            this.update(current.id, { threadId: null, updatedAt: current.updatedAt });
          restart.push(current.id);
        }
        continue;
      }
      runtime.closed = true;
      this.#runtimes.delete(current.id);
      void runtime.provider.close().catch(() => undefined);
      if (
        resetEmptyThreads &&
        !current.nativeImport &&
        !this.#store.hasAgentProviderHistory(current.id)
      ) {
        if (current.threadId)
          this.update(current.id, { threadId: null, updatedAt: current.updatedAt });
        restart.push(current.id);
      }
    }
    for (const id of restart) {
      const ready = this.provider(id);
      const runtime = this.#runtimes.get(id);
      // Another refresh may close this runtime before it is ready; that one restarts the chat.
      void ready.catch((error) => {
        if (this.#runtimes.get(id) === runtime) this.fail(id, error);
      });
    }
  }
  /** Applies a machine-wide subscription switch: every chat of that engine reloads credentials. */
  activateSubscription(request: ProviderRequest): ProviderResult {
    const op = request.operation;
    // Removing the subscription in use puts the machine back on its own sign-in.
    const removed =
      op.kind === "remove"
        ? this.registry.statuses().find((p) => p.id === op.id && p.subscription && p.active)
        : undefined;
    const engine =
      op.kind === "activate" ? op.engine : removed ? subscriptionEngine(removed) : undefined;
    const result = this.registry.request(request);
    if (!engine || result.outcome.status !== "ok") return result;
    const switched = (current: AgentInfo) => {
      try {
        const config = this.registry.config(current.provider);
        return subscriptionEngine(config) === engine && !config.subscription;
      } catch {
        return false;
      }
    };
    const limited = this.#store.agents().filter((current) => current.limit && switched(current));
    if (op.kind !== "activate") {
      // Nobody chose the account a bot would carry on with, so its wait ends; the limit stays.
      for (const current of limited)
        if (current.limit?.continuesAt && !this.ownCredentials(current))
          this.update(current.id, {
            limit: { resetsAt: current.limit.resetsAt, continuesAt: null },
            updatedAt: current.updatedAt,
          });
      return result;
    }
    // A limit described the account the machine just switched away from.
    for (const current of limited)
      this.update(current.id, { limit: null, updatedAt: current.updatedAt });
    this.refreshSessions(switched);
    for (const current of limited) this.continueAfterLimit(current);
    return result;
  }
  /**
   * Sub-agents a chat left in the background ran on the account whose limit ended its turn, and
   * the CLI does not always say they stopped. Left counted, they look busy and keep the chat's
   * CLI, and so its next prompt, on that account after the machine switched away from it. A chat
   * that finished its turn despite the limit keeps its sub-agents: they may still report back.
   */
  private abandonBackground(info: AgentInfo): void {
    const runtime = this.#runtimes.get(info.id);
    if (!runtime?.background.size || ["starting", "working", "needs_input"].includes(info.status))
      return;
    for (const itemId of runtime.background) {
      const item = this.#store.agentItem(info.id, itemId);
      if (item?.status === "running")
        this.item(info.id, item.turnId, { ...item, status: "interrupted" });
    }
    runtime.background.clear();
    this.update(info.id, { backgroundAgents: 0, updatedAt: info.updatedAt });
  }
  /** A bot is carried on once the limit resets; the time is saved, so a restart keeps the wait. */
  private waitForReset(id: string): void {
    const stopped = this.#store.agent(id);
    if (stopped.status !== "failed" || !(stopped.supervisor || stopped.personalBot)) return;
    const continuesAt = limitContinueTime(
      stopped.limit?.resetsAt ?? null,
      Date.now(),
      // Tests cannot wait out the margin.
      Number(process.env["CONCORS_LIMIT_RESET_MARGIN_MS"] ?? LIMIT_RESET_MARGIN),
    );
    if (stopped.limit && continuesAt && stopped.threadId)
      this.update(id, { limit: { ...stopped.limit, continuesAt }, updatedAt: stopped.updatedAt });
  }
  /**
   * Waits for a bot's plan limit to reset. Regular chats are not carried on: a bot is left to work
   * unattended, where a stop until someone looks loses the night, while a chat has its person there.
   */
  private scheduleLimitContinue(info: AgentInfo): void {
    clearTimeout(this.#limitTimers.get(info.id));
    this.#limitTimers.delete(info.id);
    const at = info.limit?.continuesAt ? Date.parse(info.limit.continuesAt) : NaN;
    if (this.#closed || Number.isNaN(at)) return;
    // Node's timers hold about 24 days; a longer wait is looked at again then.
    const wait = Math.min(Math.max(0, at - Date.now()), 2 ** 31 - 1);
    const timer = setTimeout(() => {
      this.#limitTimers.delete(info.id);
      const current = this.#store.agents().find((agent) => agent.id === info.id);
      if (!current?.limit?.continuesAt) return;
      if (Date.parse(current.limit.continuesAt) > Date.now())
        return this.scheduleLimitContinue(current);
      this.continueAfterReset(current);
    }, wait);
    timer.unref();
    this.#limitTimers.set(info.id, timer);
  }
  /** Carries on a bot whose turn the limit ended, now that the limit has reset. */
  private continueAfterReset(stopped: AgentInfo): void {
    // The wait is over whatever comes of it: a send that fails shows its error, not the wait.
    this.update(stopped.id, {
      limit: { resetsAt: stopped.limit?.resetsAt ?? null, continuesAt: null },
      updatedAt: stopped.updatedAt,
    });
    if (stopped.status !== "failed" || !stopped.threadId || this.mutations.has(stopped.id)) return;
    void this.request(
      {
        type: "agent.request",
        requestId: randomUUID(),
        operation: { kind: "send", sessionId: stopped.id, text: CONTINUE_AFTER_LIMIT },
      },
      // Keeps the sharing the bot's person approved, which a send from a client replaces.
      LIMIT_RESET_OWNER,
    ).then(
      (sent) => {
        if (sent.outcome.status === "error") this.fail(stopped.id, sent.outcome.message);
      },
      (error) => this.fail(stopped.id, error),
    );
  }
  /** A configuration with its own credential directory stays on its account whatever is active. */
  private ownCredentials(info: AgentInfo): boolean {
    const config = this.registry.config(info.provider);
    const key = ProviderRegistry.credentialEnvKey(config);
    return Boolean(key && config.env?.[key]);
  }
  /**
   * Carries on a chat whose turn the limit ended, now that the machine runs on another account:
   * switching is how the person said to keep going, so they should not have to ask each chat again.
   * A chat that finished its turn despite the limit, or never had a conversation, is left alone.
   */
  private continueAfterLimit(stopped: AgentInfo): void {
    if (stopped.status !== "failed" || !stopped.threadId) return;
    // A bot's send carries the sharing its person approved; one made here would drop it.
    if (stopped.supervisor || stopped.personalBot) return;
    if (this.ownCredentials(stopped)) return;
    const current = this.#store.agent(stopped.id);
    if (current.status !== "idle" || current.turnId !== stopped.turnId) return;
    void this.request({
      type: "agent.request",
      requestId: randomUUID(),
      operation: { kind: "send", sessionId: stopped.id, text: CONTINUE_AFTER_LIMIT },
    }).then(
      (sent) => {
        if (sent.outcome.status === "error") this.fail(stopped.id, sent.outcome.message);
      },
      (error) => this.fail(stopped.id, error),
    );
  }
  /**
   * Sign-in state for a provider configuration itself, so Settings can connect a subscription
   * before any session exists. Runs the same account backends as session-scoped sign-in; the
   * flow stays socket-scoped and credentials stay with the CLI on this machine.
   */
  async providerAccount(owner: string, request: ProviderRequest): Promise<ProviderResult> {
    try {
      const op = request.operation;
      if (op.kind !== "account") throw new Error("Expected an account operation");
      const config = this.registry.config(op.id);
      if (!config.enabled) throw new Error("This provider is disabled on this machine.");
      const account = await this.accounts.request(
        owner,
        {
          id: `provider-account:${op.id}`,
          provider: op.id,
          directory: homedir(),
          ownCredentials: true,
        },
        op.action,
      );
      return {
        type: "provider.result",
        requestId: request.requestId,
        outcome: {
          status: "ok",
          revision: this.registry.revision,
          providers: this.registry.statuses(),
          account,
        },
      };
    } catch (error) {
      return {
        type: "provider.result",
        requestId: request.requestId,
        outcome: {
          status: "error",
          message: error instanceof Error ? error.message : "Could not check this account",
        },
      };
    }
  }
  /**
   * Reads one saved account's native plan windows for Settings. This is an explicit usage lookup,
   * so starting a short-lived provider here does not create a chat or persist a conversation.
   */
  async providerUsage(request: ProviderRequest): Promise<ProviderResult> {
    const op = request.operation;
    if (op.kind !== "usage") throw new Error("Expected a usage operation");
    let provider: AgentProvider | undefined;
    try {
      const config = this.registry.config(op.id);
      if (!config.enabled) throw new Error("This provider is disabled on this machine.");
      const usage = await this.cachedPlanUsage(`provider:${op.id}`, async () => {
        provider = this.#factory(
          homedir(),
          async () => {
            throw new Error("Usage checks cannot approve agent tools");
          },
          op.id,
        );
        await provider.initialize();
        if (!provider.planUsage)
          return unsupportedPlanUsage(config.engine, "This provider does not report plan limits.");
        return provider.planUsage();
      });
      return {
        type: "provider.result",
        requestId: request.requestId,
        outcome: {
          status: "ok",
          revision: this.registry.revision,
          providers: this.registry.statuses(),
          usage,
        },
      };
    } catch (error) {
      return {
        type: "provider.result",
        requestId: request.requestId,
        outcome: {
          status: "error",
          message: error instanceof Error ? error.message : "Could not read plan usage",
        },
      };
    } finally {
      await provider?.close().catch(() => undefined);
    }
  }
  async discoverSessions(request: ProviderRequest): Promise<ProviderResult> {
    try {
      const op = request.operation;
      if (op.kind !== "sessions-list") throw new Error("Expected session discovery");
      const project = this.#store.snapshot().projects.find((p) => p.id === op.projectId);
      if (
        !project ||
        !(
          project.directory === op.directory ||
          project.tabs.some((tab) =>
            tab.nodes.some((pane) => pane.kind === "pane" && pane.directory === op.directory),
          )
        )
      )
        throw new Error("Choose a folder in the current workspace.");
      const sessions = await this.nativeSessions.list(
        op.provider,
        op.directory,
        op.cursor,
        op.query,
        op.refresh,
      );
      return {
        type: "provider.result",
        requestId: request.requestId,
        outcome: {
          status: "ok",
          revision: this.registry.revision,
          providers: this.registry.statuses(),
          sessions,
        },
      };
    } catch (error) {
      return {
        type: "provider.result",
        requestId: request.requestId,
        outcome: {
          status: "error",
          message: error instanceof Error ? error.message : "Could not load sessions",
        },
      };
    }
  }
  async recentFolders(request: ProviderRequest): Promise<ProviderResult> {
    try {
      const folders = await this.nativeSessions.folders();
      return {
        type: "provider.result",
        requestId: request.requestId,
        outcome: {
          status: "ok",
          revision: this.registry.revision,
          providers: this.registry.statuses(),
          folders,
        },
      };
    } catch (error) {
      return {
        type: "provider.result",
        requestId: request.requestId,
        outcome: {
          status: "error",
          message: error instanceof Error ? error.message : "Could not list recent folders",
        },
      };
    }
  }
  /** Schedules keep a reusable saved session without changing anyone's pane layout. */
  async startScheduled(
    id: string,
    projectId: string,
    providerId: string,
    model: string | null,
    name?: string,
    controls?: () => Partial<Pick<AgentSettings, "mode" | "effort">>,
    personalBotStartId?: string,
  ): Promise<AgentInfo> {
    let info = this.#store.agents().find((agent) => agent.id === id);
    const created = !info;
    if (!info) {
      const project = this.#store.snapshot().projects.find((project) => project.id === projectId);
      if (!project?.directory || !(await stat(project.directory)).isDirectory())
        throw new Error("Project folder is unavailable");
      if (this.#closed) throw new Error("Daemon is shutting down");
      const config = this.registry.config(providerId),
        now = new Date().toISOString();
      info = {
        id,
        projectId,
        name: name ?? UNTITLED_CHAT_NAME,
        ...(personalBotStartId ? { personalBotStartId } : {}),
        ...(name ? { tabName: name } : {}),
        engine: config.engine,
        providerLabel: config.label,
        directory: project.directory,
        provider: providerId,
        model,
        settings: { ...defaultSettings, model },
        context: null,
        threadId: null,
        turnId: null,
        status: "starting",
        pending: [],
        attention: null,
        error: null,
        startedAt: now,
        updatedAt: now,
        turnStartedAt: null,
        revision: 0,
      };
      // A start that still has settings to validate must not evict saved conversations.
      this.#store.createBackgroundAgent(info, { retire: !controls });
      this.#emit({ type: "agent.state", agent: info });
    }
    try {
      await this.provider(info.id);
    } catch (error) {
      this.fail(info.id, error);
      throw error;
    }
    const current = this.#store.agent(info.id);
    if (current.status !== "starting") return current;
    let settings: AgentSettings | undefined;
    try {
      if (controls) {
        // The caller's permission can change while the provider is loading its catalog.
        const requested = controls();
        settings = { ...(current.settings ?? defaultSettings), ...requested };
        const selected = findAgentModel(current.models ?? [], settings.model ?? current.model);
        if (requested.effort && selected && !selected.efforts.includes(requested.effort))
          throw new Error("That thinking effort is not supported by this model.");
      }
    } catch (error) {
      // A user can open or queue work for the provisional chat while the provider loads.
      if (
        created &&
        !current.queue?.length &&
        !current.pending.length &&
        !this.#store.hasAgentProviderHistory(info.id)
      ) {
        try {
          this.#store.deleteAgent(info.id);
        } catch {
          this.fail(info.id, error);
          throw error;
        }
        this.#stop(info.id);
        this.#emit({ type: "agent.list", agents: this.#store.agents() });
        throw error;
      }
      this.fail(info.id, error);
      throw error;
    }
    this.update(info.id, { status: "idle", ...(settings ? { settings } : {}) });
    return this.#store.agent(info.id);
  }

  // The socket replays outstanding requests on reconnect. Reserve before the first await,
  // even if the server might never return. Keep small results only in memory, so a lost
  // response after a restart cannot turn into a second external action.
  private async callCardTool(
    request: AgentRequest,
    info: AgentInfo,
    op: Extract<AgentRequest["operation"], { kind: "mcp-app-call" }>,
  ): Promise<Record<string, unknown>> {
    const id = request.requestId;
    if (this.#store.agentReceipt(request)) {
      const prior = this.cardCalls.get(id) ?? this.cardResults.get(id);
      if (prior) return prior;
      throw new Error(
        this.#store.agentActionError(id) ??
          "This card action was already submitted. Check the result on the server before trying again.",
      );
    }
    this.reserve(request, info);
    const call = this.mcpApps.call(op.server, op.tool, op.arguments);
    this.cardCalls.set(id, call);
    try {
      const result = await call;
      if (JSON.stringify(result).length <= 64_000) {
        const oldest = this.cardResults.keys().next().value;
        if (this.cardResults.size >= 64 && oldest !== undefined) this.cardResults.delete(oldest);
        this.cardResults.set(id, result);
      }
      return result;
    } finally {
      this.cardCalls.delete(id);
    }
  }

  /** Only daemon-owned event receipts can label a user prompt, including queued deliveries. */
  triggerLabel?: (eventId: string) => AgentItem["trigger"];

  async request(request: AgentRequest, owner = "local"): Promise<AgentResult> {
    let mutation: string | undefined;
    try {
      if (this.#closed) throw new Error("Daemon is shutting down");
      const original = request.operation;
      if ("sessionId" in original) {
        const current = this.#store.agent(original.sessionId);
        if (
          current.supervisor &&
          ["move", "delete", "fork-session", "import-session", "resume-session"].includes(
            original.kind,
          )
        )
          throw new Error(
            "Keep Supervisor in its own conversation. Use /clear for a fresh chat or the provider picker to change harness.",
          );
        if (
          isPersonalBotChat(current) &&
          ["move", "fork-session", "import-session", "resume-session", "open-session"].includes(
            original.kind,
          )
        )
          throw new Error("Personal bots stay outside projects. Open this chat from Bots.");
        if (current.personalBot && original.kind === "delete")
          throw new Error("Remove this bot from Bot settings first.");
        if (
          current.privateBotHistory &&
          !["read", "list-messages", "seen", "delete", "pin", "done"].includes(original.kind) &&
          !this.#store.agentReceipt(request)
        )
          throw new Error(
            "This bot conversation has been archived. Open the active bot from Bots.",
          );
        if ((current.supervisor || current.personalBot) && request.sharing)
          this.#store.saveAgent({ ...current, supervisorSharing: request.sharing });
      }
      let implementation = false;
      let operation: Exclude<AgentRequest["operation"], { kind: "implement-plan" }>;
      if (original.kind === "implement-plan") {
        const receipt = this.#store.agentReceipt(request);
        if (receipt) {
          const error = this.#store.agentActionError(request.requestId);
          if (error) throw new Error(error);
          return this.result(request, receipt);
        }
        const info = this.#store.agent(original.sessionId),
          plan = this.#store.agentItem(info.id, original.itemId);
        if (
          info.revision !== original.expectedRevision ||
          !info.supportsPlan ||
          (info.engine ?? info.provider) !== "codex" ||
          !info.settings?.planMode ||
          plan?.kind !== "plan" ||
          plan.status !== "completed" ||
          plan.turnId !== info.turnId ||
          !plan.text.trim() ||
          Boolean(plan.presentation?.steps?.length)
        )
          throw new Error("This plan is no longer available to implement");
        const text =
          plan.text || plan.presentation?.steps?.map((step) => `- ${step.step}`).join("\n") || "";
        if (!text.trim()) throw new Error("The plan is empty");
        implementation = true;
        operation = {
          kind: "send",
          sessionId: info.id,
          text: `Implement this plan:\n\n${text}`.slice(0, 16000),
        };
      } else operation = original;
      const delegatedSteer =
        (operation.kind === "steer" || operation.kind === "queue-steer") &&
        this.#store.pendingDelegatedAction(operation.sessionId, operation.turnId);
      const op =
        operation.kind === "command"
          ? {
              kind: "send" as const,
              sessionId: operation.sessionId,
              text: `/${operation.name}${operation.args ? ` ${operation.args}` : ""}`,
              attachments: undefined,
              uploads: undefined,
            }
          : operation.kind === "steer" && delegatedSteer && !parseAgentCommand(operation.text)
            ? { ...operation, kind: "queue-add" as const, trackCompletion: false }
            : operation;
      if (op.kind === "read-attachment") {
        const info = this.#store.agent(op.sessionId);
        const kept = this.#store.agentAttachment(info.id, op.itemId, op.index);
        const file =
          "uploadId" in kept
            ? await readUpload(this.#store.attachmentsDirectory, info.id, kept)
            : kept;
        return {
          type: "agent.result",
          requestId: request.requestId,
          outcome: {
            status: "ok",
            // Every image thumbnail reads its data this way; the history is not what it asked for.
            conversation: { agent: info, items: [], hasMore: false },
            // Older clients cannot parse a larger `attachment`, so a large file goes as `file`.
            ...(AgentAttachmentSchema.safeParse(file).success
              ? { attachment: file }
              : { file: AgentFileSchema.parse(file) }),
          },
        };
      }
      if (op.kind === "account") {
        const info = this.#store.agent(op.sessionId);
        const account = await this.accounts.request(owner, info, op.action);
        return {
          type: "agent.result",
          requestId: request.requestId,
          outcome: { status: "ok", conversation: this.#store.agentConversation(info.id), account },
        };
      }
      if (op.kind === "usage") {
        const info = this.#store.agent(op.sessionId);
        return {
          type: "agent.result",
          requestId: request.requestId,
          outcome: {
            status: "ok",
            conversation: { agent: info, items: [], hasMore: false },
            usage: await this.planUsage(info),
          },
        };
      }
      if (op.kind === "list-messages") {
        return {
          type: "agent.result",
          requestId: request.requestId,
          outcome: {
            status: "ok",
            conversation: { agent: this.#store.agent(op.sessionId), items: [], hasMore: false },
            messageIndex: this.#store.agentMessageIndex(op.sessionId, op.before),
          },
        };
      }
      if (op.kind === "queue-completion") {
        const info = this.#store.agent(op.sessionId);
        const queuedCompletion = this.#store.queuedCompletion(op.id, info.id);
        return {
          type: "agent.result",
          requestId: request.requestId,
          outcome: {
            status: "ok",
            conversation: { agent: info, items: [], hasMore: false },
            ...(queuedCompletion ? { queuedCompletion } : {}),
          },
        };
      }
      if (op.kind === "read") {
        const info = this.#store.agent(op.sessionId);
        if (
          info.threadId &&
          !this.#runtimes.has(info.id) &&
          op.before === undefined &&
          op.after === undefined
        ) {
          try {
            await this.provider(info.id);
          } catch (error) {
            // Keep saved history visible and allow a failed startup to retry.
            // A resumed native turn may still be working; keep its interrupt connection alive.
            const runtime = this.#runtimes.get(info.id);
            if (runtime && this.#store.agent(info.id).status === "working")
              runtime.ready = Promise.resolve(runtime.provider);
            else this.fail(info.id, error);
          }
        }
        return this.result(request, op.sessionId, op.before, op.after);
      }
      if (op.kind === "seen") {
        const info = this.#store.agent(op.sessionId);
        if (info.attention?.id === op.attentionId && !info.attention.seen)
          this.update(info.id, {
            attention: { ...info.attention, seen: true },
            updatedAt: info.updatedAt,
          });
        return this.result(request, op.sessionId);
      }
      if (op.kind === "pin") {
        const info = this.#store.agent(op.sessionId);
        // Pinning is not activity: the chat keeps its place among the recent ones.
        if (!!info.pinned !== op.pinned)
          this.update(info.id, { pinned: op.pinned || undefined, updatedAt: info.updatedAt });
        return this.result(request, op.sessionId);
      }
      if (op.kind === "done") {
        const info = this.#store.agent(op.sessionId);
        // Like pinning, marking done is not activity.
        if (!!info.done !== op.done)
          this.update(info.id, { done: op.done || undefined, updatedAt: info.updatedAt });
        return this.result(request, op.sessionId);
      }
      if (op.kind === "move") {
        this.#store.moveClosedChat(op.sessionId, op.projectId);
        return this.result(request, op.sessionId);
      }
      if (op.kind === "delete") {
        const info = this.#store.agent(op.sessionId);
        if (this.mutations.has(info.id)) throw new Error("This chat is being changed. Try again.");
        this.#store.deleteAgent(info.id);
        this.#stop(info.id);
        this.#emit({ type: "agent.list", agents: this.#store.agents() });
        return {
          type: "agent.result",
          requestId: request.requestId,
          outcome: { status: "ok", conversation: { agent: info, items: [], hasMore: false } },
        };
      }
      if (op.kind === "provider-catalog") {
        const info = this.#store.agent(op.sessionId);
        // Versions are read per request, not cached with the models, so an update shows at once.
        const providers = (await this.catalog(info, op.provider)).map((row) => {
          const version = this.registry.version(this.registry.config(row.id));
          return version ? { ...row, version } : row;
        });
        return {
          type: "agent.result",
          requestId: request.requestId,
          outcome: {
            status: "ok",
            conversation: this.#store.agentConversation(info.id),
            providers,
          },
        };
      }
      if (op.kind === "child-history") {
        const info = this.#store.agent(op.sessionId),
          parent = this.#store.agentItem(info.id, op.itemId);
        if (
          !info.controls?.childHistory ||
          !parent?.presentation?.children?.some((c) => c.id === op.childId)
        )
          throw new Error("This child conversation is not available from this session.");
        const provider = await this.provider(info.id),
          response = ThreadResponse.parse(
            await provider.request("session/child-history", { childId: op.childId }),
          );
        const childItems: AgentItem[] = [];
        for (const turn of response.thread.turns)
          for (const raw of turn.items) {
            const mapped = mapCodexItem(raw, turn.status !== "inProgress");
            if (mapped)
              childItems.push({
                ...mapped,
                sessionId: info.id,
                turnId: turn.id,
                position: childItems.length + 1,
                revision: 0,
                createdAt: new Date().toISOString(),
              });
          }
        return {
          type: "agent.result",
          requestId: request.requestId,
          outcome: {
            status: "ok",
            conversation: this.#store.agentConversation(info.id),
            childItems: childItems.slice(-80),
          },
        };
      }
      if (op.kind === "mcp-app-view" || op.kind === "mcp-app-call" || op.kind === "mcp-app-read") {
        // The session only scopes the request to a chat the viewer can see; cards come from the
        // machine-wide servers, which every chat on this machine shares.
        const info = this.#store.agent(op.sessionId);
        const extra =
          op.kind === "mcp-app-view"
            ? { mcpApp: await this.mcpApps.view(op.server, op.tool) }
            : {
                mcpAppResult:
                  op.kind === "mcp-app-call"
                    ? await this.callCardTool(request, info, op)
                    : await this.mcpApps.read(op.server, op.uri),
              };
        return {
          type: "agent.result",
          requestId: request.requestId,
          outcome: { status: "ok", conversation: this.#store.agentConversation(info.id), ...extra },
        };
      }
      if (op.kind === "mcp-status") {
        const info = this.#store.agent(op.sessionId),
          provider = await this.provider(info.id);
        if (!this.#store.agent(info.id).controls?.mcpStatus)
          throw new Error("This agent does not expose MCP server status.");
        const response = z
          .object({ servers: z.array(z.object({ name: z.string(), status: z.string() })).max(100) })
          .parse(await provider.request("mcp/status"));
        return {
          type: "agent.result",
          requestId: request.requestId,
          outcome: {
            status: "ok",
            conversation: this.#store.agentConversation(info.id),
            servers: response.servers,
          },
        };
      }
      if (op.kind === "mcp-reload") {
        const info = this.#store.agent(op.sessionId);
        if (!info.controls?.mcpStatus)
          throw new Error("This agent does not expose MCP server status.");
        if (
          ["starting", "working", "needs_input"].includes(info.status) ||
          this.#runtimes.get(info.id)?.background.size
        )
          throw new Error(
            "Wait for this chat to finish what it is doing, then reload its servers.",
          );
        // As a change to the machine's servers restarts idle chats: the next session resumes the
        // same conversation in a fresh CLI, which reads its servers anew.
        this.refreshSessions((current) => current.id === info.id, false);
        const provider = await this.provider(info.id);
        const response = z
          .object({ servers: z.array(z.object({ name: z.string(), status: z.string() })).max(100) })
          .parse(await provider.request("mcp/status"));
        return {
          type: "agent.result",
          requestId: request.requestId,
          outcome: {
            status: "ok",
            conversation: this.#store.agentConversation(info.id),
            servers: response.servers,
          },
        };
      }
      if (op.kind === "mcp-auth") {
        const info = this.#store.agent(op.sessionId),
          provider = await this.provider(info.id);
        if (!this.#store.agent(info.id).controls?.mcpSignIn)
          throw new Error("This agent cannot sign in to MCP servers from Concors.");
        let mcpSignIn: { url: string; callback: boolean } | undefined;
        if (op.action === "start") {
          mcpSignIn = z
            .object({ url: z.string().url(), callback: z.boolean() })
            .parse(await provider.request("mcp/authenticate", { server: op.server }));
          // The page opens in the user's browser, so only a web page will do.
          if (!/^https?:$/.test(new URL(mcpSignIn.url).protocol))
            throw new Error("The server asked to sign in somewhere other than a web page.");
        } else if (op.action === "callback") {
          if (!op.callbackUrl) throw new Error("Paste the address your browser ended on.");
          await provider.request("mcp/oauthCallback", {
            server: op.server,
            callbackUrl: op.callbackUrl,
          });
        } else await provider.request("mcp/reconnect", { server: op.server });
        const response = z
          .object({ servers: z.array(z.object({ name: z.string(), status: z.string() })).max(100) })
          .parse(await provider.request("mcp/status"));
        return {
          type: "agent.result",
          requestId: request.requestId,
          outcome: {
            status: "ok",
            conversation: this.#store.agentConversation(info.id),
            servers: response.servers,
            ...(mcpSignIn ? { mcpSignIn } : {}),
          },
        };
      }
      if (op.kind === "sessions-list") {
        const info = this.#store.agent(op.sessionId),
          provider = await this.provider(info.id);
        if (!this.#store.agent(info.id).controls?.importSessions)
          throw new Error("This agent cannot list native sessions.");
        const response = z
          .object({ sessions: z.array(NativeSessionSchema).max(100) })
          .parse(await provider.request("session/list", { cwd: info.directory }));
        return {
          type: "agent.result",
          requestId: request.requestId,
          outcome: {
            status: "ok",
            conversation: this.#store.agentConversation(info.id),
            sessions: response.sessions.filter((s) => s.directory === info.directory),
          },
        };
      }
      const receipt = this.#store.agentReceipt(request);
      if (receipt) {
        const error = this.#store.agentActionError(request.requestId);
        if (error) throw new Error(error);
        return this.result(request, receipt);
      }
      if (op.kind === "edit-personal-bot") {
        const info = this.#store.agent(op.sessionId);
        if (!info.personalBot || info.revision !== op.expectedRevision)
          throw new Error("This bot changed. Reopen its settings and try again.");
        if (
          ["starting", "working", "needs_input"].includes(info.status) ||
          info.queue?.length ||
          info.pending.length
        )
          throw new Error("Finish the bot’s current work before changing its profile.");
        // Older bots derive their character from their first name. Freeze that seed on rename.
        const renamed = op.profile && op.profile.name !== info.personalBot.name;
        const next = {
          ...info,
          personalBot: op.profile
            ? {
                ...info.personalBot,
                ...op.profile,
                appearance:
                  op.profile.appearance ??
                  info.personalBot.appearance ??
                  (renamed ? { seed: info.personalBot.name } : undefined),
              }
            : undefined,
          privateBotHistory: op.profile ? undefined : (true as const),
          revision: info.revision + 1,
        };
        this.reserve(request, next);
        this.#emit({ type: "agent.state", agent: next });
        return this.result(request, info.id);
      }
      if (op.kind === "open-session") {
        this.#store.openAgent(request, { preserveSelection: owner.startsWith("supervisor:") });
        this.#workspaceChanged();
        return this.result(request, op.sessionId);
      }
      if (op.kind === "switch-provider") {
        const previous = this.#store.agent(op.sessionId);
        if (previous.revision !== op.expectedRevision) throw new Error("Agent changed. Try again.");
        if (previous.provider === op.provider) throw new Error("Choose a different provider");
        const catalog = (await this.catalog(previous, op.provider)).find(
          (p) => p.id === op.provider,
        );
        if (!catalog) throw new Error("Provider is not installed on this machine");
        if (op.model && !catalog.models.some((m) => m.id === op.model))
          throw new Error("That model is not available");
      }
      if (op.kind === "resume-session") {
        const previous = this.#store.agent(op.sessionId);
        if (this.mutations.has(previous.id))
          throw new Error("This session is being changed. Try again.");
        const selected = this.nativeSessions.selected(
          op.provider,
          previous.directory,
          op.nativeSessionId,
        );
        const config = this.registry.config(op.provider);
        if (!config.enabled || !this.registry.installed(config))
          throw new Error("Provider is unavailable");
        const now = new Date().toISOString();
        const remembered = this.#store.agentDefaults(op.provider);
        // The native session keeps its own model; the rest of the remembered choices apply.
        const settings = { ...initialSettings(remembered), model: null };
        const next: AgentInfo = {
          id: randomUUID(),
          projectId: previous.projectId,
          directory: previous.directory,
          provider: op.provider,
          engine: config.engine,
          providerLabel: config.label,
          name: selected.title.trim().slice(0, 100) || "Resumed session",
          model: null,
          settings,
          threadId: selected.id,
          nativeImport: true,
          turnId: null,
          status: "starting",
          pending: [],
          attention: null,
          error: null,
          startedAt: now,
          updatedAt: now,
          turnStartedAt: null,
          revision: 0,
        };
        const reserved = this.#store.reserveResumedAgent(request, next);
        // The old empty transport is no longer visible. Do not leave an extra CLI process idle.
        if (
          !this.#store
            .snapshot()
            .projects.some((project) =>
              project.tabs.some((tab) =>
                tab.nodes.some((pane) => pane.kind === "pane" && pane.sessionId === previous.id),
              ),
            )
        ) {
          const old = this.#runtimes.get(previous.id);
          if (old) {
            old.closed = true;
            this.#runtimes.delete(previous.id);
            void old.provider.close().catch(() => undefined);
          }
        }
        this.#workspaceChanged();
        this.#emit({ type: "agent.state", agent: reserved });
        if (reserved.id === next.id) {
          if (remembered) this.#remembered.set(next.id, settings);
          void this.provider(next.id)
            .then(() => this.update(next.id, { status: "idle" }))
            .catch((error) => this.fail(next.id, error));
        }
        return this.result(request, reserved.id);
      }
      if (op.kind === "import-session" || op.kind === "fork-session") {
        const previous = this.#store.agent(op.sessionId);
        if (this.mutations.has(previous.id))
          throw new Error("This session is being changed. Try again when it finishes.");
        if (previous.revision !== op.expectedRevision) throw new Error("Agent changed. Try again.");
        if (
          op.kind === "fork-session" &&
          (!previous.controls?.fork ||
            ["starting", "working", "needs_input"].includes(previous.status))
        )
          throw new Error("Wait for this agent to finish before forking its session.");
        const before =
          op.kind === "fork-session" && op.turnId ? this.forkCut(previous, op.turnId) : null;
        if (op.kind === "import-session" && !previous.controls?.importSessions)
          throw new Error("Native session import is not available for this agent.");
        if (
          op.kind === "import-session" &&
          this.#store
            .agents()
            .some((a) => a.provider === previous.provider && a.threadId === op.nativeSessionId)
        )
          throw new Error("That session is already open in Concors.");
        const now = new Date().toISOString();
        const next: AgentInfo = {
          ...previous,
          id: randomUUID(),
          providerGroupId: undefined,
          botStart: undefined,
          personalBotStartId: undefined,
          name:
            op.kind === "fork-session"
              ? `${previous.name.slice(0, 70)} (fork)`
              : "Imported session",
          threadId: op.kind === "import-session" ? op.nativeSessionId : null,
          nativeImport: op.kind === "import-session" || previous.nativeImport,
          turnId: null,
          status: "starting",
          queue: [],
          queuePaused: false,
          pending: [],
          attention: null,
          error: null,
          revision: 0,
          startedAt: now,
          updatedAt: now,
          turnStartedAt: null,
          historyRevision: 0,
        };
        this.#store.reserveAgent(request, next);
        this.#workspaceChanged();
        this.#emit({ type: "agent.state", agent: next });
        if (op.kind === "fork-session") this.mutations.add(previous.id);
        void (async () => {
          if (op.kind === "fork-session") {
            const provider = await this.provider(previous.id);
            const response = ThreadResponse.parse(
              await provider.request("session/fork", {
                threadId: previous.threadId,
                cwd: previous.directory,
                ...(before ? { before } : {}),
              }),
            );
            this.#forkReplies.set(next.id, this.#store.forkAttachmentItems(previous.id, op.turnId));
            this.update(next.id, { threadId: response.thread.id });
          }
          await this.provider(next.id);
          this.update(next.id, { status: "idle" });
        })()
          .catch((error) => this.fail(next.id, error))
          .finally(() => {
            if (op.kind === "fork-session") {
              this.#forkReplies.delete(next.id);
              this.mutations.delete(previous.id);
              void this.drain(previous.id).catch((error) => this.fail(previous.id, error));
            }
          });
        return this.result(request, next.id);
      }
      if (
        op.kind === "start" ||
        op.kind === "switch-provider" ||
        op.kind === "create-personal-bot"
      ) {
        const previous =
          op.kind === "switch-provider" ? this.#store.agent(op.sessionId) : undefined;
        const snapshot = this.#store.snapshot();
        const bot = op.kind === "create-personal-bot" || !!previous?.personalBot;
        // Agent records need a stable scope across provider switches. The daemon owns
        // this ID and folder. Neither comes from a client path or a selected project.
        const projectId =
          op.kind === "start" ? op.projectId : (previous?.projectId ?? randomUUID());
        const project = sessionProjects(snapshot).find((p) => p.id === projectId);
        const pane =
          op.kind === "start"
            ? project?.tabs
                .find((tab) => tab.id === op.tabId)
                ?.nodes.find((node) => node.id === op.paneId)
            : undefined;
        const directory =
          op.kind === "create-personal-bot"
            ? join(
                dirname(this.#store.attachmentsDirectory),
                "personal-bots-" + snapshot.machineId,
                projectId,
              )
            : pane?.kind === "pane"
              ? (pane.directory ?? project?.directory)
              : (previous?.directory ?? project?.directory);
        if (
          !directory ||
          (!bot && !project) ||
          (op.kind !== "create-personal-bot" && !(await stat(directory)).isDirectory())
        )
          throw new Error(
            bot ? "The bot’s folder is unavailable." : "Project folder is unavailable",
          );
        const repeated = this.#store.agentReceipt(request);
        if (repeated) return this.result(request, repeated);
        if (this.#closed) throw new Error("Daemon is shutting down");
        const now = new Date().toISOString();
        const providerId = op.provider ?? this.newChatProvider();
        if (bot) {
          const config = this.registry.config(providerId);
          if (!config.enabled || config.subscription || !this.registry.installed(config))
            throw new Error("Choose an installed agent on this machine.");
        }
        const remembered = this.#store.agentDefaults(providerId);
        const settings = initialSettings(remembered, op.model ?? null);
        const config = this.registry.config(providerId);
        const info: AgentInfo = {
          id: randomUUID(),
          projectId,
          ...(op.kind === "start" && op.botStart ? { botStart: op.botStart } : {}),
          ...(op.kind === "create-personal-bot"
            ? {
                personalBot: {
                  ...op.profile,
                  id: request.requestId,
                  ...(op.workspaceId ? { workspaceId: op.workspaceId } : {}),
                },
                supervisorSharing: request.sharing,
              }
            : {}),
          ...(projectId === snapshot.supervisor?.id
            ? { supervisor: true as const, supervisorSharing: request.sharing }
            : {}),
          name: UNTITLED_CHAT_NAME,
          engine: config.engine,
          providerLabel: config.label,
          ...(config.engine === "claude" && config.enabled && this.registry.installed(config)
            ? { controls: AgentControlsSchema.parse(claudePermissionModes()) }
            : {}),
          directory,
          provider: providerId,
          model: op.model ?? null,
          settings,
          context: null,
          threadId: null,
          turnId: null,
          status: "starting",
          pending: [],
          attention: null,
          error: null,
          startedAt: now,
          updatedAt: now,
          turnStartedAt: null,
          revision: 0,
        };
        const reserved = this.#store.reserveAgent(request, info);
        if (!reserved.personalBot) this.#workspaceChanged();
        if (previous?.personalBot)
          this.#emit({ type: "agent.state", agent: this.#store.agent(previous.id) });
        this.#emit({ type: "agent.state", agent: reserved });
        // Switching back can restore that provider's earlier session instead of starting one.
        if (op.kind === "switch-provider")
          this.#store.saveAgentDefaults(
            providerId,
            rememberable(
              reserved.id === info.id
                ? settings
                : (remembered ?? reserved.settings ?? defaultSettings),
            ),
          );
        if (reserved.id === info.id && remembered) this.#remembered.set(info.id, settings);
        if (reserved.id === info.id)
          void Promise.resolve()
            .then(() => this.provider(info.id))
            .then(() => this.update(info.id, { status: "idle" }))
            .catch((error) => this.fail(info.id, error));
        return this.result(request, reserved.id);
      }
      let info = this.#store.agent(op.sessionId);
      if ((op.kind === "send" || op.kind === "steer" || op.kind === "queue-add") && op.origin) {
        const source = this.#store.agent(op.origin.supervisorId);
        if (
          (!source.supervisor && !source.personalBot) ||
          source.supervisorSharing === null ||
          (source.supervisorSharing &&
            (source.supervisorSharing.revision !== this.registry.revision ||
              !source.supervisorSharing.providers.includes(info.provider)))
        )
          throw new Error(
            "Supervisor sharing permission changed. Review permission before dispatching more work.",
          );
      }
      if (
        owner !== "webhook" &&
        owner !== LIMIT_RESET_OWNER &&
        (info.supervisor || info.personalBot) &&
        ["send", "queue-add", "steer"].includes(op.kind)
      ) {
        info = { ...info, supervisorSharing: request.sharing ?? undefined };
        this.#store.saveAgent(info);
      }
      if (this.mutations.has(info.id))
        throw new Error("This session is being changed. Try again when it finishes.");
      if (delegatedSteer) {
        if (op.kind === "queue-steer")
          throw new Error(
            "Queue the message instead. The result of this turn is shared with Teams.",
          );
        if (op.kind === "steer") throw new Error("Steering does not run slash commands.");
      }
      if (op.kind === "queue-add") {
        if (op.trackCompletion && parseAgentCommand(op.text))
          throw new Error("Delegated work must use a message, not a slash command.");
        if ((info.queue?.length ?? 0) >= 20)
          throw new Error("Queue up to 20 follow-ups per agent.");
      }
      // Uploaded files become the chat's before anything refers to them, so they cannot be swept
      // away while a message waits in the queue.
      if (
        (op.kind === "send" || op.kind === "steer" || op.kind === "queue-add") &&
        op.uploads?.length
      ) {
        await claimUploads(this.#store.attachmentsDirectory, info.id, op.uploads);
        if (op.kind === "queue-add") info = this.#store.agent(info.id);
      }
      if (op.kind === "steer") {
        if (
          !info.controls?.steer ||
          info.turnId !== op.turnId ||
          info.status !== "working" ||
          op.text.startsWith("/")
        )
          throw new Error(
            "Steering is only available during an active turn and does not run slash commands.",
          );
        if (messageFiles(op).length && !info.controls.steerAttachments)
          throw new Error(
            "This agent cannot take attachments mid-turn. Queue the message instead.",
          );
        this.reserve(request, info);
        const runtime = this.#runtimes.get(info.id);
        if (!runtime) throw new Error("Agent disconnected. The steering message was not replayed.");
        await this.steer(info, runtime, op.turnId, request.requestId, op.text, op);
        return this.result(request, info.id);
      }
      if (op.kind === "rewind") {
        if (
          info.revision !== op.expectedRevision ||
          ["starting", "working", "needs_input"].includes(info.status)
        )
          throw new Error("Wait for the agent to finish before rewinding.");
        if (!info.controls?.rewind.includes(op.mode))
          throw new Error("This rewind mode is not supported by the agent.");
        const prompts = this.#store.agentPrompts(info.id).filter((i) => !i.id.startsWith("steer:")),
          index = prompts.findIndex((i) => i.turnId === op.turnId);
        if (index < 0) throw new Error("That turn is no longer available.");
        mutation = info.id;
        this.mutations.add(info.id);
        const provider = await this.provider(info.id);
        this.reserve(request, {
          ...this.#store.agent(info.id),
          queuePaused: true,
        });
        await provider.request("session/rewind", {
          threadId: info.threadId,
          nativeTurnId: this.#store.nativeTurnId(info.id, op.turnId),
          numTurns: prompts.length - index,
          mode: op.mode,
        });
        if (op.mode !== "files") this.#store.removeAgentTurnsFrom(info.id, op.turnId);
        this.update(info.id, {
          status: "idle",
          turnId: null,
          pending: [],
          attention: null,
          error: null,
          queuePaused: true,
          context: null,
          historyRevision: (info.historyRevision ?? 0) + 1,
        });
        if (op.mode === "files")
          this.item(info.id, op.turnId, {
            id: `rewind:${request.requestId}`,
            kind: "system",
            title: "Files restored",
            text: "Restored the file checkpoint. Conversation history is unchanged.",
            detail: "",
            status: "completed",
          });
        return this.result(request, info.id);
      }
      if (op.kind === "queue-steer") {
        const entry = info.queue?.find((queued) => queued.id === op.id);
        if (!entry) throw new Error("That follow-up is no longer queued.");
        if (
          !info.controls?.steer ||
          info.turnId !== op.turnId ||
          info.status !== "working" ||
          (entry.attachments.length && !info.controls.steerAttachments) ||
          (!entry.text.trim() && !entry.attachments.length) ||
          entry.text.trim().startsWith("/")
        )
          throw new Error(
            entry.attachments.length && !info.controls?.steerAttachments
              ? "This agent cannot take attachments mid-turn. The follow-up stays queued."
              : "A follow-up can steer only while the agent works, and not as a slash command. It stays queued.",
          );
        if (this.#store.queuedCompletion(entry.id, info.id) === null)
          throw new Error("Delegated work runs in its own turn and cannot steer this chat.");
        const queued = this.#store.queuedRequest(entry.id, info.id)?.operation;
        const files: MessageFiles =
          queued?.kind === "send"
            ? { attachments: queued.attachments, uploads: queued.uploads }
            : {};
        if (messageFiles(files).length !== entry.attachments.length)
          throw new Error("Queued message is unavailable. Remove it and try again.");
        // Held like a delivery, so the queue cannot also send it should the turn end meanwhile.
        if (this.draining.has(info.id)) throw new Error("That follow-up is being sent already.");
        const runtime = this.#runtimes.get(info.id);
        if (!runtime) throw new Error("Agent disconnected. The follow-up stays queued.");
        this.draining.add(info.id);
        try {
          await this.steer(
            info,
            runtime,
            op.turnId,
            request.requestId,
            queued?.kind === "send" ? queued.text : entry.text,
            files,
            {
              remove: op.id,
              request,
            },
          );
        } finally {
          this.draining.delete(info.id);
          queueMicrotask(() => {
            void this.drain(info.id).catch((error) => this.fail(info.id, error));
          });
        }
        return this.result(request, info.id);
      }
      if (op.kind === "cancel-limit-continue") {
        if (info.limit?.continuesAt)
          this.update(info.id, {
            limit: { resetsAt: info.limit.resetsAt, continuesAt: null },
            updatedAt: info.updatedAt,
          });
        return this.result(request, info.id);
      }
      if (op.kind === "queue-add" || op.kind === "queue-remove" || op.kind === "queue-pause") {
        let queue = info.queue ?? [],
          paused = info.queuePaused ?? false;
        let delivery: AgentRequest | undefined;
        if (op.kind === "queue-add") {
          queue = [
            ...queue,
            {
              id: request.requestId,
              text: op.text.slice(0, 16000),
              attachments: messageFiles(op).map((a) => ({ name: a.name, mime: a.mime })),
              queuedAt: new Date().toISOString(),
            },
          ];
          delivery = {
            type: "agent.request",
            requestId: randomUUID(),
            ...(request.sharing ? { sharing: request.sharing } : {}),
            operation: {
              kind: "send",
              sessionId: info.id,
              text: op.text,
              attachments: op.attachments,
              ...(op.origin ? { origin: op.origin } : {}),
              ...(op.uploads ? { uploads: op.uploads } : {}),
            },
          };
        } else if (op.kind === "queue-remove") {
          queue = queue.filter((entry) => entry.id !== op.id);
        } else paused = op.paused;
        const resume =
          op.kind === "queue-pause" && !paused && ["failed", "interrupted"].includes(info.status);
        const next = {
          ...info,
          queue,
          queuePaused: paused,
          ...(resume ? { status: "idle" as const, error: null } : {}),
          revision: info.revision + 1,
        };
        this.reserve(request, next, {
          ...(delivery ? { add: delivery } : {}),
          ...(op.kind === "queue-remove" ? { remove: op.id } : {}),
        });
        this.#emit({ type: "agent.state", agent: next });
        queueMicrotask(() => {
          void this.drain(info.id).catch((error) => this.fail(info.id, error));
        });
        return this.result(request, info.id);
      }
      if (op.kind === "refresh-models") {
        const provider = await this.provider(info.id);
        this.update(info.id, {
          models: parseModels(
            await provider.request("model/list", {}),
            this.registry.config(info.provider).models,
          ),
          updatedAt: info.updatedAt,
        });
        return this.result(request, info.id);
      }
      if (op.kind === "configure") {
        if (
          op.settings.delegateApprovals &&
          (!info.supervisor ||
            (info.engine ?? info.provider) !== "codex" ||
            owner.startsWith("supervisor:"))
        )
          throw new Error("Only the user can allow a Codex Supervisor to set approval modes.");
        if (
          (info.engine ?? info.provider) !== "codex" &&
          (op.settings.mode !== "default" || op.settings.planMode || op.settings.serviceTier)
        )
          throw new Error("This provider uses its native tool approvals and model defaults");
        if (info.revision !== op.expectedRevision)
          throw new Error("Agent settings changed. Try again.");
        if (
          op.settings.nativeMode &&
          ((!info.threadId && info.status === "starting") ||
            !info.controls?.modes.some((m) => m.id === op.settings.nativeMode))
        )
          throw new Error("That mode is not available for this provider.");
        for (const [key, value] of Object.entries(op.settings.features ?? {})) {
          const feature = info.controls?.features.find((f) => f.id === key);
          if (
            !feature ||
            (feature.options
              ? !feature.options.some((o) => o.id === value)
              : typeof value !== "boolean")
          )
            throw new Error("That feature is not available for this provider.");
        }
        if (
          op.settings.model &&
          info.models?.length &&
          !info.models.some((m) => m.id === op.settings.model)
        )
          throw new Error("That model is not available on this machine.");
        if (op.settings.planMode && !info.supportsPlan)
          throw new Error(
            "Plan mode is not available on this machine. Update Codex and open a new agent session.",
          );
        const model = findAgentModel(info.models ?? [], op.settings.model ?? info.model);
        if (op.settings.effort && model && !model.efforts.includes(op.settings.effort))
          throw new Error("That thinking effort is not supported by this model.");
        if (
          op.settings.serviceTier &&
          !model?.serviceTiers?.some((tier) => tier.id === op.settings.serviceTier)
        )
          throw new Error("That speed is not supported by this model.");
        this.reserve(request, {
          ...info,
          settings: op.settings,
          revision: info.revision + 1,
        });
        // The user's choice wins over remembered settings still waiting for the provider.
        this.#remembered.delete(info.id);
        // Supervisor is setting one chat, rather than choosing defaults for future chats.
        if (!owner.startsWith("supervisor:"))
          this.#store.saveAgentDefaults(info.provider, rememberable(op.settings));
        this.#emit({ type: "agent.state", agent: this.#store.agent(info.id) });
        return this.result(request, info.id);
      }
      if (op.kind === "send") {
        if (["starting", "working", "needs_input"].includes(info.status))
          throw new Error("This agent already has an active turn");
        if (!info.threadId) {
          try {
            await this.provider(info.id);
          } catch (error) {
            this.fail(info.id, error);
            throw error;
          }
          info = this.#store.agent(info.id);
        }
        if (!info.threadId)
          throw new Error(
            "This conversation could not be started. Create a new chat pane after fixing the connection.",
          );
        const command = parseAgentCommand(op.text);
        if (command) {
          if (!info.controls?.commands.some((c) => c.name === command.name))
            throw new Error(
              `/${command.name} is not available for this agent. Check its commands or update its CLI.`,
            );
          if (messageFiles(op).length)
            throw new Error("Send attachments in a message, separately from a command.");
          if (command.name === "clear" && CLEARABLE_ENGINES.includes(clearKey(info)))
            return this.clear(request, info);
        }
        const turnId = `pending:${request.requestId}`;
        const next = {
          ...info,
          ...(implementation
            ? { settings: { ...(info.settings ?? defaultSettings), planMode: false } }
            : {}),
          // Its first words until the small model writes its short title (see supervisor titles).
          name: isUntitledChat(info) ? titleFallback(op.text) || UNTITLED_CHAT_NAME : info.name,
          status: "working" as const,
          turnId,
          turnStartedAt: new Date().toISOString(),
          pending: info.pending.filter((p) => p.asynchronous),
          attention: null,
          error: null,
          revision: info.revision + 1,
          updatedAt: new Date().toISOString(),
        };
        const queueId = this.deliveries.get(request.requestId);
        if (queueId) next.queue = (info.queue ?? []).filter((entry) => entry.id !== queueId);
        this.reserve(request, next, queueId ? { remove: queueId } : undefined);
        this.#emit({ type: "agent.state", agent: next });
        const files = messageFiles(op);
        const trigger =
          owner === "webhook" || queueId
            ? this.triggerLabel?.(queueId ?? request.requestId)
            : undefined;
        this.item(info.id, turnId, {
          id: `prompt:${request.requestId}`,
          kind: "user",
          title: trigger ? `Webhook · ${trigger.source}` : op.origin ? "From Supervisor" : "You",
          ...(trigger ? { trigger } : {}),
          ...(op.origin ? { origin: op.origin } : {}),
          ...(files.length ? { attachments: files.map(({ name, mime }) => ({ name, mime })) } : {}),
          text: op.text,
          detail: "",
          status: "completed",
        });
        void this.send(info.id, op.text, op, next.settings).catch((error) =>
          this.fail(info.id, error),
        );
      } else if (op.kind === "interrupt") {
        if (info.turnId !== op.turnId || !["working", "needs_input"].includes(info.status))
          throw new Error("That turn is no longer active");
        if (op.turnId.startsWith("pending:"))
          throw new Error("The turn is still starting; interrupt once it connects");
        const runtime = this.#runtimes.get(info.id);
        if (!runtime) throw new Error("Agent connection is no longer active");
        this.reserve(request, info);
        await this.interrupt(info.id, runtime, op.turnId);
      } else {
        const pending = info.pending.find((p) => p.id === op.pendingId);
        if (pending?.asynchronous)
          return await this.respondAsyncQuestion(request, info, pending, op);
        const runtime = this.#runtimes.get(info.id);
        const resolver = runtime?.pending.get(op.pendingId);
        if (!pending || !resolver || !runtime || pending.turnId !== info.turnId)
          throw new Error("This request was already answered or is no longer active");
        const selectedAction = op.actionId
          ? pending.actions?.find((action) => action.id === op.actionId)
          : undefined;
        if (op.actionId && !selectedAction)
          throw new Error("That permission action is no longer available");
        if (selectedAction && op.decision && op.decision !== selectedAction.decision)
          throw new Error("Permission action does not match the decision");
        const decision = selectedAction?.decision ?? op.decision;
        let value: unknown;
        if (pending.kind === "elicitation") {
          if (!decision || decision === "accept") questionAnswers(pending.questions, op.answers);
          value = {
            action:
              decision === "decline" ? "decline" : decision === "cancel" ? "cancel" : "accept",
            ...(["decline", "cancel"].includes(decision ?? "")
              ? {}
              : { content: elicitationContent(pending.elicitation?.schema, op.answers ?? {}) }),
          };
        } else if (pending.kind === "approval") {
          if (!decision || !pending.decisions.includes(decision))
            throw new Error("Choose one of the available decisions");
          if (
            !selectedAction &&
            pending.actions &&
            !pending.actions.some((action) => action.id === decision)
          )
            throw new Error("Choose an explicit permission action");
          const actionId = selectedAction?.id ?? decision;
          value = { decision: resolver.nativeDecisions?.get(actionId) ?? decision, actionId };
        } else {
          if (decision) {
            if (!pending.decisions.includes(decision) || !["decline", "cancel"].includes(decision))
              throw new Error("Choose an available question action");
            value = { decision, answers: {} };
          } else {
            value = { answers: questionAnswers(pending.questions, op.answers) };
          }
        }
        const remaining = info.pending.filter((p) => p.id !== pending.id);
        const next = {
          ...info,
          pending: remaining,
          answered: answeredWith(info, pending.id, op, selectedAction?.label, decision),
          attention: remaining.length ? info.attention : null,
          status: remaining.some((p) => !p.asynchronous)
            ? ("needs_input" as const)
            : ("working" as const),
          revision: info.revision + 1,
          updatedAt: new Date().toISOString(),
        };
        this.reserve(request, next);
        const cancel = decision === "cancel";
        if (cancel) runtime.cancelledTurn = pending.turnId;
        runtime.pending.delete(pending.id);
        resolver.resolve(value);
        this.item(info.id, pending.turnId, {
          id: `response:${pending.id}`,
          kind: "system",
          title:
            pending.approvalKind === "plan"
              ? "Plan review"
              : pending.kind === "approval"
                ? "Permission"
                : "Questions",
          text:
            selectedAction?.label ??
            (decision === "cancel"
              ? "Turn canceled"
              : decision === "decline"
                ? "Dismissed"
                : decision === "accept"
                  ? "Approved"
                  : pending.questions
                      .map(
                        (q) =>
                          `${q.question}: ${q.isSecret ? "[private answer]" : (op.answers?.[q.id] ?? []).join(", ") || "Skipped"}`,
                      )
                      .join("\n")),
          detail: "",
          status: "completed",
        });
        this.#emit({ type: "agent.state", agent: next });
        if (cancel) await this.interrupt(info.id, runtime, pending.turnId);
      }
      return this.result(request, op.sessionId);
    } catch (error) {
      try {
        if (this.#store.agentReceipt(request))
          this.#store.saveAgentActionError(
            request.requestId,
            error instanceof Error ? error.message : String(error),
          );
      } catch {
        /* A conflicting request ID never changes the original receipt. */
      }
      return {
        type: "agent.result",
        requestId: request.requestId,
        outcome: {
          status: "error",
          message: (error instanceof Error ? error.message : String(error)).slice(0, 4000),
        },
      };
    } finally {
      if (mutation) {
        this.mutations.delete(mutation);
        void this.drain(mutation).catch((error) => this.fail(mutation as string, error));
      }
    }
  }
  private async respondAsyncQuestion(
    request: AgentRequest,
    info: AgentInfo,
    pending: AgentPending,
    op: Extract<AgentRequest["operation"], { kind: "respond" }>,
  ): Promise<AgentResult> {
    if (op.decision && op.decision !== "decline")
      throw new Error("Answer or dismiss this question");
    const answers = op.decision ? undefined : questionAnswers(pending.questions, op.answers);
    const prompt = answers
      ? "Answers to your questions:\n\n" +
        pending.questions
          .map((q) => `${q.question}\n${answers[q.id]?.answers.join(", ") ?? ""}`)
          .join("\n\n")
      : undefined;
    if (prompt && prompt.length > 16000) throw new Error("Shorten the answers before submitting");
    // Codex keeps working after asking, so the answer joins its current turn, as it would if typed
    // while it works. Only when no turn is running does it wait in the queue as the next message.
    let steered = false;
    const runtime = this.#runtimes.get(info.id);
    if (
      prompt &&
      runtime &&
      info.controls?.steer &&
      info.status === "working" &&
      info.turnId &&
      !info.turnId.startsWith("pending:")
    ) {
      if (this.answering.has(pending.id))
        throw new Error("This question is already being answered");
      this.answering.add(pending.id);
      try {
        await runtime.provider.request("session/steer", {
          threadId: info.threadId,
          turnId: info.turnId,
          text: prompt,
        });
        steered = true;
      } catch {
        // The turn ended in the meantime; the answer becomes the next message instead.
      } finally {
        this.answering.delete(pending.id);
      }
      info = this.#store.agent(info.id);
    }
    if (prompt && !steered && (info.queue?.length ?? 0) >= 20)
      throw new Error("Remove a queued follow-up before answering");
    const next: AgentInfo = {
      ...info,
      pending: info.pending.filter((p) => p.id !== pending.id),
      attention: info.pending.length > 1 ? info.attention : null,
      answered: answeredWith(info, pending.id, op, undefined, op.decision),
      updatedAt: new Date().toISOString(),
      revision: info.revision + 1,
      ...(prompt && !steered
        ? {
            queue: [
              ...(info.queue ?? []),
              {
                id: request.requestId,
                text: prompt,
                attachments: [],
                queuedAt: new Date().toISOString(),
              },
            ],
          }
        : {}),
    };
    const delivery: AgentRequest | undefined =
      prompt && !steered
        ? {
            type: "agent.request",
            requestId: randomUUID(),
            operation: { kind: "send", sessionId: info.id, text: prompt },
          }
        : undefined;
    const resolution: AgentItem = {
      id: `async-response:${pending.sourceItemId}`,
      sessionId: info.id,
      turnId: pending.turnId,
      position: 0,
      revision: 0,
      createdAt: new Date().toISOString(),
      kind: "system",
      title: steered ? "Answered" : prompt ? "Answers queued" : "Question dismissed",
      text: "",
      detail: "",
      status: "completed",
    };
    this.reserve(request, next, {
      ...(delivery ? { add: delivery } : {}),
      resolution,
    });
    const savedResolution = this.#store.agentItem(info.id, resolution.id);
    if (savedResolution) this.#emit({ type: "agent.item", item: savedResolution });
    if (steered && prompt && info.turnId)
      this.item(info.id, info.turnId, {
        id: `steer:${request.requestId}`,
        kind: "user",
        title: "You · answer",
        text: prompt,
        detail: "",
        status: "completed",
      });
    this.#emit({ type: "agent.state", agent: next });
    void this.drain(info.id).catch((error) => this.fail(info.id, error));
    return this.result(request, info.id);
  }
  /**
   * The pane moves to a new conversation with the same agent, model and settings. The old one
   * keeps its history and names and, no longer shown, is listed in Resume a chat, while its CLI
   * stops like any closed chat's.
   */
  private clear(request: AgentRequest, previous: AgentInfo): AgentResult {
    // Queued behind a turn, it runs once the turn ends, leaving nothing queued behind it.
    const queued = this.deliveries.get(request.requestId);
    const queue = (previous.queue ?? []).filter((entry) => entry.id !== queued);
    if (previous.pending.length || queue.length)
      throw new Error("Answer pending questions and remove queued messages before /clear.");
    const now = new Date().toISOString();
    const label = previous.providerLabel ?? agentProviderName(previous.provider);
    const info: AgentInfo = {
      id: randomUUID(),
      projectId: previous.projectId,
      ...(previous.personalBot
        ? { personalBot: previous.personalBot, supervisorSharing: previous.supervisorSharing }
        : {}),
      ...(previous.supervisor
        ? { supervisor: true as const, supervisorSharing: previous.supervisorSharing }
        : {}),
      name: UNTITLED_CHAT_NAME,
      ...(previous.engine ? { engine: previous.engine } : {}),
      providerLabel: label,
      directory: previous.directory,
      provider: previous.provider,
      model: previous.model,
      settings: previous.settings ?? defaultSettings,
      context: null,
      threadId: null,
      turnId: null,
      status: "starting",
      pending: [],
      attention: null,
      error: null,
      startedAt: now,
      updatedAt: now,
      turnStartedAt: null,
      revision: 0,
    };
    const reserved = this.#store.replaceAgentInPane(request, previous, info, queued);
    if (queued) this.update(previous.id, { queue: [] });
    else if (previous.personalBot)
      this.#emit({ type: "agent.state", agent: this.#store.agent(previous.id) });
    // Startup notifications (a provider's own current mode) must not undo the carried settings.
    this.#remembered.set(reserved.id, info.settings ?? defaultSettings);
    if (!previous.personalBot) this.#workspaceChanged();
    this.#emit({ type: "agent.state", agent: reserved });
    void Promise.resolve()
      .then(() => this.provider(reserved.id))
      .then(() => this.update(reserved.id, { status: "idle" }))
      .catch((error) => this.fail(reserved.id, error));
    return this.result(request, reserved.id);
  }
  /** The first prompt a fork ending with `turnId` leaves out, or null when it keeps every turn. */
  private forkCut(info: AgentInfo, turnId: string) {
    const end = this.#store.agentTurnItems(info.id, turnId).at(-1)?.position;
    if (end === undefined) throw new Error("That turn is no longer available.");
    const dropped = this.#store
      .agentPrompts(info.id)
      .filter((i) => !i.id.startsWith("steer:") && i.position > end);
    const [next] = dropped;
    if (!next) return null;
    if (!info.controls?.forkFromTurn) throw new Error("This agent can only fork the whole chat.");
    return {
      nativeTurnId: this.#store.nativeTurnId(info.id, next.turnId),
      numTurns: dropped.length,
    };
  }
  /** Stops whatever still runs for a session that is gone. */
  #stop(id: string): void {
    const runtime = this.#runtimes.get(id);
    if (!runtime) return;
    runtime.closed = true;
    this.#runtimes.delete(id);
    void runtime.provider.close().catch(() => undefined);
  }
  private result(request: AgentRequest, id: string, before?: number, after?: number): AgentResult {
    return {
      type: "agent.result",
      requestId: request.requestId,
      outcome: { status: "ok", conversation: this.#store.agentConversation(id, before, after) },
    };
  }
  private async interrupt(id: string, runtime: Runtime, turnId: string): Promise<void> {
    runtime.cancelledTurn = turnId;
    try {
      await runtime.provider.request("turn/interrupt", {
        threadId: this.#store.agent(id).threadId,
        turnId,
      });
    } catch (error) {
      // A provider can finish while its cancel request is in flight. A terminal
      // state is authoritative; otherwise preserve the error and allow retry.
      if (this.#store.agent(id).status !== "interrupted") {
        runtime.cancelledTurn = null;
        throw error;
      }
    }
  }
  private async send(
    id: string,
    text: string,
    files: MessageFiles,
    settings: AgentInfo["settings"],
  ): Promise<void> {
    const provider = await this.provider(id);
    const info = this.#store.agent(id);
    // Only awaited with files: a plain prompt reaches the provider as promptly as it always has.
    const uploaded = messageFiles(files).length
      ? await messageInputs(this.#store.attachmentsDirectory, id, files)
      : [];
    const command = parseAgentCommand(text);
    const context = this.tools?.(info);
    const inPrompt =
      info.supervisor ||
      info.personalBot ||
      ["pi", "omp", "acp"].includes(info.engine ?? info.provider);
    const tools = inPrompt ? context?.instructions : undefined;
    const projectFolder = !command ? context?.projectFolder?.() : undefined;
    // The role is the owner's own standing instruction, scoped to this chat. No extra
    // provider call, privileged tools or server-side bot turn is involved.
    const bot = info.personalBot;
    const instructions = [
      tools,
      inPrompt && projectFolder,
      bot && "You are @" + bot.name + (bot.role ? ", " + bot.role : "") + ".\n" + bot.instructions,
    ]
      .filter(Boolean)
      .join("\n\n");
    const runtime = this.#runtimes.get(id);
    const carryOver = !command ? runtime?.carryOver : undefined;
    const prompt = carryOver ? `${carryOver}\n\n${text}` : text;
    const inputText =
      instructions && !command
        ? `<concors-tools>\n${instructions}\n</concors-tools>\n\n${prompt}`
        : prompt;
    const proposalInstruction = [
      !inPrompt && projectFolder,
      !command && context?.nextSteps?.begin(),
    ]
      .filter(Boolean)
      .join("\n\n");
    const response = z.object({ turn: Turn }).parse(
      await provider.request(command ? "command/execute" : "turn/start", {
        threadId: info.threadId,
        input: [...(prompt || bot ? [{ type: "text", text: inputText }] : []), ...uploaded],
        ...(proposalInstruction ? { proposalInstruction } : {}),
        ...(command ?? {}),
        ...turnControls({ ...info, settings: settings ?? defaultSettings }),
      }),
    );
    // Given once: from here on the new session has it in its own transcript.
    if (carryOver && runtime?.carryOver === carryOver) delete runtime.carryOver;
    const current = this.#store.agent(id);
    if (current.turnId?.startsWith("pending:")) this.started(id, response.turn.id);
  }
  private started(id: string, turnId: string): void {
    const info = this.#store.agent(id);
    if (info.turnId === turnId) return;
    if (info.turnId?.startsWith("pending:")) {
      for (const item of this.#store.agentConversation(id).items)
        if (item.turnId === info.turnId) this.item(id, turnId, item);
    }
    this.update(id, {
      turnId,
      status: "working",
      error: null,
      ...(info.limit ? { limit: null } : {}),
      ...(info.signInExpired ? { signInExpired: false } : {}),
      turnStartedAt: info.turnId?.startsWith("pending:")
        ? info.turnStartedAt
        : new Date().toISOString(),
    });
  }
  private lifecycle(id: string, turnId: string, raw: unknown, completed: boolean): void {
    const source = ObjectValue.parse(raw);
    if (
      source["type"] === "agentMessage" &&
      source["delivery"] === "async" &&
      Array.isArray(source["questions"])
    ) {
      const sourceItemId = String(source["id"]),
        info = this.#store.agent(id);
      if (
        !info.pending.some((p) => p.sourceItemId === sourceItemId) &&
        !this.#store.agentItem(id, `async-response:${sourceItemId}`)
      ) {
        if (info.pending.length >= 16) throw new Error("Too many pending agent questions");
        const questions = source["questions"].slice(0, 32).map((rawQuestion, index) => {
          const q = ObjectValue.parse(rawQuestion);
          return AgentQuestionSchema.parse({
            id: String(index),
            header: `Question ${index + 1}`,
            question: q["title"],
            allowOther: true,
            options: (Array.isArray(q["options"]) ? q["options"] : []).map((label) => ({
              label: String(label),
              description: "",
            })),
          });
        });
        if (questions.length)
          this.update(id, {
            pending: [
              ...info.pending,
              {
                id: randomUUID(),
                turnId,
                sourceItemId,
                asynchronous: true,
                kind: "questions",
                title: "Codex has a question",
                summary: "Codex keeps working while it waits. Your answer reaches it right away.",
                detail: "",
                decisions: ["decline"],
                decisionLabels: { decline: "Dismiss" },
                questions,
              },
            ],
          });
      }
    }
    const mapped = mapCodexItem(raw, completed);
    if (!mapped) return;
    // Locally submitted prompts are reserved before dispatch; replace their turn identity, not their
    // text. Replayed history carries its own prompt id, so a second copy would sort to the bottom.
    if (mapped.kind === "user" && this.#store.hasAgentTurnPrompt(id, turnId)) return;
    // A steer Claude Code took only after its turn ended is saved as a prompt of its own. Steers
    // now name their transcript entry (see the Claude provider), but older ones did not, so a
    // replay would show the message a second time, under the latest prompt. It was shown already.
    if (mapped.kind === "user" && this.#quiet.has(id) && this.#store.hasAgentSteer(id, mapped.text))
      return;
    const generated = z.object({ type: z.literal("imageGeneration") }).safeParse(raw).success
      ? generatedImage(raw as { id: string })
      : undefined;
    const attachments =
      mapped.kind === "assistant" && completed
        ? this.messageAttachments(
            id,
            mapped.id,
            mapped.text,
            generated === undefined ? undefined : generated ? [generated] : [],
          )
        : undefined;
    // A replayed reply is saved whole again: what was recorded when it first completed stays.
    const unkept =
      mapped.kind === "assistant" && completed
        ? this.#store.agentItem(id, mapped.id)?.unkept
        : undefined;
    this.item(id, turnId, {
      ...mapped,
      ...(mapped.kind === "assistant"
        ? { title: agentProviderName(this.#store.agent(id).provider) }
        : {}),
      ...(attachments ? { attachments } : {}),
      ...(unkept ? { unkept } : {}),
    });
    // Never on a replay: a copy taken then would hold today's contents, not the reply's.
    if (mapped.kind === "assistant" && completed && !this.#quiet.has(id))
      void this.keepNamedFiles(id, turnId, mapped.id, mapped.text);
  }
  /**
   * Copies the files a completed reply names, so their links outlive the originals. Finding a
   * name can take a search of the agent's folder, so the reply is shown first and the copies join
   * it when they are ready.
   */
  private async keepNamedFiles(
    id: string,
    turnId: string,
    itemId: string,
    text: string,
  ): Promise<void> {
    const key = `${id}\0${itemId}`;
    if (this.#keeping.has(key)) return;
    this.#keeping.add(key);
    try {
      const before = this.#store.agentItem(id, itemId)?.attachments ?? [];
      if (before.some(({ source }) => source?.startsWith("file:"))) return;
      const unkept: NonNullable<AgentItem["unkept"]> = [];
      const files = await keepNamedFiles(text, {
        directory: this.#store.agent(id).directory,
        destination: join(this.#store.attachmentsDirectory, id),
        count: MAX_MESSAGE_ATTACHMENTS - before.length,
        edited: this.#store
          .agentTurnItems(id, turnId)
          .flatMap(({ presentation }) =>
            presentation?.fileOperation === "edit" ? (presentation.files ?? []) : [],
          )
          .map(({ path }) => path),
        locate: (root, path, ms) => locateProjectFile(root, path, { ms, requireComplete: true }),
        // A chat deleted during the search has had its attachments removed: write no more.
        wanted: () => !this.#closed && !!this.#store.agentItem(id, itemId),
        skipped: (source, reason) => {
          if (!unkept.some((entry) => entry.source === source)) unkept.push({ source, reason });
        },
      });
      if ((!files.length && !unkept.length) || this.#closed) return;
      const item = this.#store.agentItem(id, itemId);
      if (!item) return;
      const kept = item.attachments ?? [];
      if (files.length)
        this.#store.saveAgentItemAttachments(id, itemId, [
          ...kept.map((_, index) => this.#store.agentAttachment(id, itemId, index)),
          ...files.map(({ attachment }) => attachment),
        ]);
      this.item(id, item.turnId, {
        ...item,
        ...(files.length && {
          attachments: [
            ...kept,
            ...files.map(({ source, attachment: { name, mime } }) => ({ name, mime, source })),
          ],
        }),
        ...(unkept.length && { unkept }),
      });
    } catch {
      // The chat was deleted meanwhile, or storage is unavailable: the reply stands without copies.
    } finally {
      this.#keeping.delete(key);
    }
  }
  /**
   * Copies files an agent shares once its message completes. A replayed message keeps the
   * copies taken the first time.
   */
  private messageAttachments(
    id: string,
    itemId: string,
    text: string,
    /** Images the item carries itself, as a Codex-generated one does, instead of files it names. */
    carried?: MessageImage[],
  ): AgentItem["attachments"] {
    const previous = this.#store.agentItem(id, itemId)?.attachments;
    if (previous?.some((attachment) => attachment.source)) return previous;
    const inherited = this.#quiet.has(id) && this.#forkReplies.get(id);
    if (inherited) {
      // OpenCode regenerates part IDs. Consume matching replies in order, including
      // repeated links that captured different versions of the same file.
      let index = inherited.findIndex((item) => item.id === itemId);
      if (index === -1)
        index = inherited.findIndex(
          (item) =>
            item.text === text ||
            (text.length > 16000 && item.text === text.slice(0, 16000) + "\n[Display truncated]"),
        );
      if (index !== -1) {
        const [source] = inherited.splice(index, 1);
        if (!source?.attachments?.length) return undefined;
        const copies: (AgentAttachment | AgentUpload)[] = [];
        const metadata: NonNullable<AgentItem["attachments"]> = [];
        for (const [position, attachment] of source.attachments.entries()) {
          try {
            const file = this.#store.agentAttachment(source.sessionId, source.id, position);
            copies.push(
              "uploadId" in file
                ? copyDeliverable(this.#store.attachmentsDirectory, source.sessionId, id, file)
                : file,
            );
            metadata.push(attachment);
          } catch {
            // Missing snapshots must never be replaced by today's workspace contents.
          }
        }
        if (!copies.length) return undefined;
        this.#store.saveAgentItemAttachments(id, itemId, copies);
        return metadata;
      }
    }
    const directory = this.#store.agent(id).directory;
    const images = carried ?? readMessageImages(text, directory);
    const deliverables = keepDeliverables(
      text,
      directory,
      join(this.#store.attachmentsDirectory, id),
      MAX_MESSAGE_IMAGES - images.length,
    );
    const attachments = [...images, ...deliverables];
    if (!attachments.length) return undefined;
    this.#store.saveAgentItemAttachments(
      id,
      itemId,
      attachments.map(({ attachment }) => attachment),
    );
    return attachments.map(({ source, attachment: { name, mime } }) => ({ name, mime, source }));
  }
  private notification(id: string, method: string, raw: unknown): void {
    const params = ObjectValue.parse(raw);
    const info = this.#store.agent(id);
    if (params["threadId"] !== info.threadId) {
      for (const item of this.#store.agentConversation(id).items) {
        const children = item.presentation?.children;
        if (!children?.some((child) => child.id === params["threadId"])) continue;
        let status: string | undefined, message: string | undefined;
        if (method === "turn/started") status = "running";
        if (method === "turn/completed") {
          const turn = Turn.safeParse(params["turn"]);
          if (turn.success) status = turn.data.status;
        }
        if (method === "item/completed") {
          const output = z
            .object({ type: z.literal("agentMessage"), text: z.string() })
            .safeParse(params["item"]);
          if (output.success) message = output.data.text.slice(0, 4000);
        }
        // The child's own tool calls become steps on the row that started it.
        let activity = item.presentation?.activity;
        if (method === "item/started" || method === "item/completed") {
          const step = mapCodexItem(params["item"], method === "item/completed");
          if (step?.kind === "tool") {
            const next = {
              id: step.id.slice(0, 200),
              title: step.title.slice(0, 100),
              text: ((step.presentation?.command ?? step.text).split("\n")[0] ?? "").slice(0, 300),
              status:
                step.status === "failed"
                  ? ("failed" as const)
                  : step.status === "running"
                    ? ("running" as const)
                    : ("completed" as const),
              childId: String(params["threadId"]).slice(0, 200),
            };
            activity = [
              ...(activity ?? []).filter((existing) => existing.id !== next.id),
              next,
            ].slice(-SUB_AGENT_STEPS);
          }
        }
        if (status || message || activity !== item.presentation?.activity)
          this.item(id, item.turnId, {
            ...item,
            presentation: {
              ...item.presentation,
              type: "sub_agent",
              ...(activity ? { activity } : {}),
              children: children.map((child) =>
                child.id === params["threadId"]
                  ? { ...child, status: status ?? child.status, message: message ?? child.message }
                  : child,
              ),
            },
          });
      }
      return;
    }
    if (method === "session/disconnected") {
      const runtime = this.#runtimes.get(id);
      if (runtime) {
        runtime.closed = true;
        this.#runtimes.delete(id);
        void runtime.provider.close();
      }
      return;
    }
    if (method === "turn/nativeIdentity" && info.turnId) {
      const nativeId = z.string().min(1).max(4096).parse(params["nativeTurnId"]);
      this.#store.mapNativeTurn(id, nativeId, info.turnId);
      return;
    }
    if (method === "session/models/updated") {
      this.updateQuietly(id, {
        models: parseModels(params["models"], this.registry.config(info.provider).models),
      });
      return;
    }
    if (method === "session/model/updated") {
      const model = z.string().min(1).max(1024).parse(params["model"]);
      if (model !== info.model) this.update(id, { model, updatedAt: info.updatedAt });
      return;
    }
    if (method === "session/controls/updated") {
      const controls = withClear(AgentControlsSchema.parse(params["controls"]), clearKey(info));
      // A CLI starts in its own default mode (Claude in Always ask, agy in its saved Agent Mode),
      // and the chat's next turn applies the mode chosen for it. So a freshly started CLI's mode
      // names the chat's mode only when none was chosen; after that, only a change the agent made
      // itself does, such as Claude leaving Plan once its plan is approved.
      const runtime = this.#runtimes.get(id);
      const started = !runtime?.modeReported;
      if (runtime && controls.currentMode) runtime.modeReported = true;
      const adopt =
        !!controls.currentMode &&
        (!info.settings?.nativeMode ||
          (!started && controls.currentMode !== info.controls?.currentMode));
      this.updateQuietly(id, {
        controls,
        ...(adopt
          ? {
              settings: { ...(info.settings ?? defaultSettings), nativeMode: controls.currentMode },
            }
          : {}),
      });
      return;
    }
    if (method === "thread/tokenUsage/updated") {
      const usage = z
        .object({
          last: z.object({ totalTokens: z.number().nonnegative() }),
          total: z.object({ totalTokens: z.number().nonnegative().nullable() }),
          modelContextWindow: z.number().positive().nullable(),
        })
        .safeParse(params["tokenUsage"]);
      if (usage.success)
        this.update(id, {
          context: {
            used: usage.data.last.totalTokens,
            total: usage.data.total.totalTokens,
            limit: usage.data.modelContextWindow,
          },
          updatedAt: info.updatedAt,
        });
      return;
    }
    if (method === "account/signInExpired") {
      this.update(id, { signInExpired: true, updatedAt: info.updatedAt });
      return;
    }
    if (method === "account/limitReached") {
      const resetsAt = z
        .string()
        .datetime()
        .nullable()
        .catch(null)
        .parse(params["resetsAt"] ?? null);
      this.update(id, { limit: { resetsAt }, updatedAt: info.updatedAt });
      return;
    }
    if (method === "turn/started") {
      const turn = Turn.parse(params["turn"]);
      if (this.#runtimes.get(id)?.cancelledTurn === turn.id) return;
      this.started(id, turn.id);
      return;
    }
    if (method === "serverRequest/resolved") {
      const runtime = this.#runtimes.get(id);
      if (!runtime) return;
      for (const [key, value] of runtime.pending)
        if (value.providerId === params["requestId"]) {
          runtime.pending.delete(key);
          value.reject(
            Object.assign(new Error("Request was resolved by the provider"), {
              name: "AgentInputResolvedError",
            }),
          );
        }
      const pending = info.pending.filter((p) => p.asynchronous || runtime.pending.has(p.id));
      if (pending.length !== info.pending.length)
        this.update(id, {
          pending,
          status: pending.some((p) => !p.asynchronous) ? "needs_input" : "working",
        });
      return;
    }
    if (method === "turn/completed") {
      const turn = Turn.parse(params["turn"]);
      if (turn.id !== info.turnId || !["starting", "working", "needs_input"].includes(info.status))
        return;
      const runtime = this.#runtimes.get(id);
      if (runtime?.cancelledTurn === turn.id) {
        turn.status = "interrupted";
        turn.error = null;
      }
      if (runtime) {
        for (const p of runtime.pending.values()) p.reject(new Error("Turn ended"));
        runtime.pending.clear();
      }
      for (const item of this.#store.agentTurnItems(id, turn.id)) {
        // A sub-agent sent to the background outlives its turn; it reports its own end.
        if (item.presentation?.background && item.status === "running") continue;
        const status =
          turn.status === "completed"
            ? "completed"
            : turn.status === "interrupted"
              ? "interrupted"
              : "failed";
        const children = item.presentation?.children?.map((child) =>
          status !== "completed" && ["running", "pending", "inProgress"].includes(child.status)
            ? { ...child, status }
            : child,
        );
        if (item.status === "running" || children)
          this.item(id, turn.id, {
            ...item,
            status: item.status === "running" ? status : item.status,
            ...(children && item.presentation
              ? { presentation: { ...item.presentation, children } }
              : {}),
          });
      }
      const duration = info.turnStartedAt
        ? Math.max(0, Math.round((Date.now() - Date.parse(info.turnStartedAt)) / 1000))
        : 0;
      // A reply that already gave the reason, as Claude's does at a plan limit, is not repeated.
      const plain = (text: string) =>
        text
          .trim()
          .replace(/[.!]+$/, "")
          .toLowerCase();
      const reply = this.#store
        .agentTurnItems(id, turn.id)
        .filter((item) => item.kind === "assistant")
        .at(-1)?.text;
      const said = (reason: string) => reply !== undefined && plain(reply) === plain(reason);
      this.item(id, turn.id, {
        id: `turn:${turn.id}`,
        kind: "system",
        title:
          turn.status === "completed"
            ? "Completed"
            : turn.status === "interrupted"
              ? "Interrupted"
              : "Failed",
        text: turn.error && !said(turn.error.message) ? turn.error.message : `${duration}s`,
        detail: "",
        status:
          turn.status === "completed"
            ? "completed"
            : turn.status === "interrupted"
              ? "interrupted"
              : "failed",
      });
      this.update(id, {
        status:
          turn.status === "completed"
            ? "done"
            : turn.status === "interrupted"
              ? "interrupted"
              : "failed",
        pending: info.pending.filter((p) => p.asynchronous),
        queuePaused: turn.status === "completed" ? (info.queuePaused ?? false) : true,
        error: turn.error?.message ?? null,
        // Codex names a plan limit on the failed turn itself; Claude reports it as it happens.
        ...(turn.error?.codexErrorInfo === "usageLimitExceeded"
          ? { limit: { resetsAt: null } }
          : {}),
      });
      // Its background sub-agents ran on the same account, so they stopped with it.
      const stopped = this.#store.agent(id);
      if (stopped.status === "failed" && stopped.limit) this.abandonBackground(stopped);
      this.waitForReset(id);
      // Codex leaves the reset out of the failed turn; its rate limits have it.
      if (turn.error?.codexErrorInfo === "usageLimitExceeded") {
        const read = this.#runtimes
          .get(id)
          ?.provider.planUsage?.bind(this.#runtimes.get(id)?.provider);
        void read?.().then(
          (usage) => {
            const current = this.#store.agents().find((agent) => agent.id === id);
            const resetsAt = exhaustedReset(usage);
            if (!resetsAt || !current?.limit || current.limit.resetsAt) return;
            if (current.status !== "failed" || current.turnId !== stopped.turnId) return;
            this.update(id, { limit: { resetsAt }, updatedAt: current.updatedAt });
            this.waitForReset(id);
          },
          // Without the reset the chat waits for its person, as it did.
          () => undefined,
        );
      }
      return;
    }
    if (method === "item/started" || method === "item/completed") {
      const raw = ObjectValue.parse(params["item"]);
      // A background sub-agent reports into the turn that started it, which may have ended since.
      if (raw["background"] === true) {
        const turnId = String(params["turnId"]),
          itemId = String(raw["id"]);
        const known = this.#store.agentItem(id, itemId);
        if (turnId !== info.turnId && known?.turnId !== turnId) return;
        // One the plan limit stopped stays stopped: a late report would show it finishing work
        // its chat has already been told to pick up again.
        if (known?.status === "interrupted" && !this.#runtimes.get(id)?.background.has(itemId))
          return;
        this.lifecycle(id, turnId, raw, method === "item/completed");
        this.backgroundChanged(id, itemId, method === "item/started");
        return;
      }
    }
    if (params["turnId"] !== info.turnId) return;
    if (this.#runtimes.get(id)?.cancelledTurn === params["turnId"]) return;
    if (method === "item/started" || method === "item/completed")
      this.lifecycle(id, String(params["turnId"]), params["item"], method === "item/completed");
    else if (
      [
        "item/agentMessage/delta",
        "item/plan/delta",
        "item/commandExecution/outputDelta",
        "item/reasoning/summaryTextDelta",
      ].includes(method)
    ) {
      const event = z
        .object({ itemId: z.string(), delta: z.string(), turnId: z.string() })
        .parse(params);
      const prior = this.#store.agentItem(id, event.itemId);
      const tool = method === "item/commandExecution/outputDelta";
      this.item(
        id,
        event.turnId,
        {
          id: event.itemId,
          kind:
            tool || method === "item/reasoning/summaryTextDelta"
              ? "tool"
              : method === "item/plan/delta"
                ? "plan"
                : "assistant",
          presentation:
            method === "item/reasoning/summaryTextDelta"
              ? { type: "thinking" }
              : prior?.presentation,
          title:
            prior?.title ??
            (tool
              ? "Run command"
              : method === "item/reasoning/summaryTextDelta"
                ? "Thinking"
                : agentProviderName(info.provider)),
          text: tool ? (prior?.text ?? "") : (prior?.text ?? "") + event.delta,
          detail: tool ? (prior?.detail ?? "") + event.delta : (prior?.detail ?? ""),
          // A server left running keeps writing after its turn settled it; output must not revive it.
          status: prior?.status ?? "running",
        },
        prior,
      );
    } else if (method === "item/reasoning/summaryPartAdded") {
      // Each summary part opens with its own bold heading; without a break it runs into the last.
      const event = z.object({ itemId: z.string(), turnId: z.string() }).parse(params);
      const prior = this.#store.agentItem(id, event.itemId);
      if (prior?.text.trim())
        this.item(id, event.turnId, { ...prior, text: `${prior.text}\n\n` }, prior);
    } else if (method === "turn/plan/updated") {
      const plan = z
        .array(z.object({ step: z.string(), status: z.string() }))
        .parse(params["plan"]);
      this.item(id, String(info.turnId), {
        id: `plan:${info.turnId}`,
        kind: "plan",
        title: "Progress",
        presentation: { type: "plan", steps: plan.slice(0, 100) },
        text: plan
          .map(
            (p) =>
              `${p.status === "completed" ? "✓" : p.status === "inProgress" ? "→" : "○"} ${p.step}`,
          )
          .join("\n"),
        detail: "",
        status: "running",
      });
    }
  }
  private approval(
    id: string,
    method: string,
    raw: unknown,
    providerId: string | number,
  ): Promise<unknown> {
    const params = ObjectValue.parse(raw);
    const info = this.#store.agent(id);
    const elicitation = method === "mcpServer/elicitation/request";
    const scope = Scope.parse(
      elicitation ? { ...params, turnId: params["turnId"] ?? info.turnId } : raw,
    );
    const runtime = this.#runtimes.get(id);
    if (
      !runtime ||
      info.threadId !== scope.threadId ||
      info.turnId !== scope.turnId ||
      !["working", "needs_input"].includes(info.status)
    )
      throw new Error("Approval is not for the active turn");
    const questions = method === "item/tool/requestUserInput" || method === "tool/requestUserInput";
    if (
      !questions &&
      !elicitation &&
      !["item/commandExecution/requestApproval", "item/fileChange/requestApproval"].includes(method)
    )
      throw new Error(`Unsupported input request: ${method}`);
    const tools = this.tools?.(info);
    const engine = info.engine ?? info.provider;
    if (
      (tools?.preapproved &&
        tools.mcp &&
        preapprovedTool(engine, tools.mcp.name, method, params)) ||
      (tools?.nextSteps &&
        preapprovedTool(engine, tools.nextSteps.mcp.name, method, params, "propose_next_steps")) ||
      // It only sets which folder Concors shows, and only while the project has none.
      (tools?.projectFolder &&
        tools.mcp &&
        preapprovedTool(engine, tools.mcp.name, method, params, PROJECT_FOLDER_TOOL))
    ) {
      if (elicitation) return Promise.resolve({ action: "accept", content: {} });
      const { actions, values } = approvalActions(params);
      const once = actions.find((action) => action.decision === "accept");
      return Promise.resolve(
        once
          ? { decision: values.get(once.id) ?? "accept", actionId: once.id }
          : { decision: "accept" },
      );
    }
    const pending: AgentPending = {
      id: randomUUID(),
      turnId: scope.turnId,
      kind: elicitation ? "elicitation" : questions ? "questions" : "approval",
      title: questions
        ? `${agentProviderName(info.provider)} needs your input`
        : method.includes("fileChange") ||
            ((info.engine ?? info.provider) === "claude" &&
              typeof params["reason"] === "string" &&
              FILE_TOOLS.has(params["reason"]))
          ? "Allow file changes?"
          : "Allow command execution?",
      summary: [
        // A file's whole content can come as the command; bounded alone, the lines after it
        // (which tool, which folder, network access) are kept.
        normalizeCommandExecutionCommand(params["command"])?.slice(0, 3000),
        typeof params["reason"] === "string" ? params["reason"] : "",
        typeof params["grantRoot"] === "string" ? `Folder: ${params["grantRoot"]}` : "",
        params["networkApprovalContext"]
          ? `Network access: ${JSON.stringify(params["networkApprovalContext"])}`
          : "",
      ]
        .filter(Boolean)
        .join("\n")
        .slice(0, 4000),
      detail: JSON.stringify(params, null, 2).slice(0, 16000),
      decisions: questions ? ["decline", "cancel"] : ["accept", "decline", "cancel"],
      questions: questions
        ? z
            .array(AgentQuestionSchema)
            .max(32)
            .parse(
              (Array.isArray(params["questions"]) ? params["questions"] : []).map((raw) => {
                const q = ObjectValue.parse(raw);
                return {
                  ...q,
                  ...(typeof q["isOther"] === "boolean" && q["allowOther"] === undefined
                    ? { allowOther: q["isOther"] }
                    : {}),
                };
              }),
            )
        : [],
    };
    if (elicitation) {
      const schema = ObjectValue.parse(params["requestedSchema"] ?? {});
      const url =
        typeof params["url"] === "string" && /^https?:\/\//i.test(params["url"])
          ? params["url"]
          : undefined;
      pending.title = `${String(params["serverName"] ?? "MCP server")} needs your input`;
      pending.summary = String(params["message"] ?? "").slice(0, 4000);
      pending.elicitation = { schema, ...(url ? { url } : {}) };
      pending.questions = elicitationQuestions(schema);
      pending.decisions = ["decline", "cancel"];
    }
    if (params["decisionLabels"])
      pending.decisionLabels = z
        .object({
          accept: z.string().max(100).optional(),
          decline: z.string().max(100).optional(),
          cancel: z.string().max(100).optional(),
        })
        .parse(params["decisionLabels"]);
    if (questions && !pending.decisionLabels?.decline)
      pending.decisionLabels = { ...pending.decisionLabels, decline: "Dismiss" };
    const choices = pending.kind === "approval" ? approvalActions(params) : undefined;
    if (choices) {
      pending.actions = choices.actions.map((action) => ({
        ...action,
        label: pending.decisionLabels?.[action.decision] ?? action.label,
      }));
      pending.decisions = [...new Set(choices.actions.map((action) => action.decision))];
      if (params["approvalKind"] === "plan" || params["approvalKind"] === "mode") {
        pending.approvalKind = params["approvalKind"];
        pending.title =
          params["approvalKind"] === "plan" ? "Review the agent’s plan" : "Change agent mode?";
        if (typeof params["plan"] === "string") pending.plan = params["plan"].slice(0, 16000);
      }
    }
    if (!choices && Array.isArray(params["availableDecisions"]))
      pending.decisions = pending.decisions.filter((d) =>
        (params["availableDecisions"] as unknown[]).includes(d),
      );
    const result = new Promise<unknown>((resolve, reject) =>
      runtime.pending.set(pending.id, {
        providerId,
        resolve,
        reject,
        ...(choices ? { nativeDecisions: choices.values } : {}),
      }),
    );
    this.update(id, { status: "needs_input", pending: [...info.pending, pending] });
    return result;
  }
  private async catalog(info: AgentInfo, selected?: string): Promise<AgentProviderCatalog[]> {
    // Subscriptions are a machine-wide choice made in Settings, never a per-chat one.
    // The main agents are offered even before their CLI is on the machine: choosing one opens a
    // chat whose install card installs it. Other providers appear once installed from Settings.
    const configs = this.registry
      .configs()
      .map((config) => ({ config, installed: this.registry.installed(config) }))
      .filter(
        ({ config, installed }) =>
          config.enabled &&
          !config.subscription &&
          (installed || OFFERED_UNINSTALLED.includes(config.id)),
      );
    return Promise.all(
      configs.map(async ({ config, installed }): Promise<AgentProviderCatalog> => {
        const id = config.id,
          label = config.label;
        const revision = `${this.registry.revision}:${this.catalogGeneration}`;
        if (!installed) return { id, label, revision, models: [], loaded: true, installed: false };
        const key = JSON.stringify([info.directory, id, revision]);
        const cached = this.catalogs.get(key);
        if (id !== selected) {
          if (cached?.result) return cached.result;
          if (id === info.provider && info.models?.length)
            return { id, label, revision, models: info.models, loaded: true };
          return { id, label, revision, models: [], loaded: false };
        }
        if (cached && cached.expires > Date.now()) {
          const result = (await cached.value)[0];
          if (
            id === info.provider &&
            result &&
            !result.error &&
            !this.#closed &&
            JSON.stringify(this.#store.agent(info.id).models) !== JSON.stringify(result.models)
          )
            this.update(info.id, {
              models: result.models,
              updatedAt: this.#store.agent(info.id).updatedAt,
            });
          return result ?? { id, label, revision, models: [], loaded: false };
        }
        const value = (async (): Promise<AgentProviderCatalog[]> => {
          let provider: AgentProvider | undefined, timer: ReturnType<typeof setTimeout> | undefined;
          try {
            // Reuse transports with a live model-list API. Claude's SDK caches
            // initialization models; probe a separate prompt-free process rather
            // than reinitializing the live query (which can cancel pending hooks).
            // Discovery for other providers never sends a prompt or approves a tool.
            const models = await Promise.race([
              (async () => {
                const current =
                  id === info.provider && config.engine !== "claude" && config.engine !== "acp"
                    ? await this.provider(info.id)
                    : (provider = this.#factory(
                        info.directory,
                        async () => {
                          throw new Error("Model discovery cannot approve tools or send prompts");
                        },
                        id,
                      ));
                if (provider) {
                  await current.initialize();
                  // OpenCode lists models without a session, and every session it starts is saved
                  // and would show up among the conversations to resume.
                  if (config.engine !== "opencode")
                    await current.request("thread/start", {
                      cwd: info.directory,
                      approvalPolicy: "on-request",
                      sandbox: "workspace-write",
                    });
                }
                return parseModels(await current.request("model/list", {}), config.models);
              })(),
              new Promise<never>((_, reject) => {
                timer = setTimeout(
                  () =>
                    reject(new Error("Model discovery timed out. Check the provider in Settings.")),
                  90000,
                );
              }),
            ]);
            if (id === info.provider && !this.#closed)
              this.update(info.id, { models, updatedAt: this.#store.agent(info.id).updatedAt });
            return [{ id, label, revision, models, loaded: true }];
          } catch (error) {
            return [
              {
                id,
                label,
                revision,
                models: cached?.result?.models ?? (id === info.provider ? (info.models ?? []) : []),
                loaded: true,
                error: error instanceof Error ? error.message : "Could not load provider models",
              },
            ];
          } finally {
            clearTimeout(timer);
            await provider?.close();
          }
        })();
        if (this.catalogs.size >= 128)
          this.catalogs.delete(this.catalogs.keys().next().value ?? "");
        // Keep a single in-flight discovery even if startup takes longer than the TTL.
        const entry: {
          expires: number;
          value: Promise<AgentProviderCatalog[]>;
          result?: AgentProviderCatalog;
        } = {
          expires: Infinity,
          value,
          ...(cached?.result ? { result: cached.result } : {}),
        };
        this.catalogs.set(key, entry);
        void value.then(
          ([result]) => {
            if (result) entry.result = result;
            entry.expires = Date.now() + (result?.error ? 5000 : 60000);
          },
          () => {
            if (this.catalogs.get(key) === entry) this.catalogs.delete(key);
          },
        );
        return (await value)[0] ?? { id, label, models: [], loaded: false };
      }),
    );
  }
  /** Follows a workspace edit: records chat names, then stops CLIs no pane shows any more. */
  workspaceEdited(): void {
    if (this.#closed) return;
    const snapshot = this.#store.snapshot();
    this.rememberNames(snapshot);
    this.releaseHidden(snapshot);
  }
  /**
   * Copies each chat pane's custom name, and its tab's when the pane is alone in a renamed tab,
   * onto the agent. Closing the pane discards both; reopening the chat restores them.
   */
  private rememberNames(snapshot: WorkspaceSnapshot): void {
    const agents = new Map(this.#store.agents().map((agent) => [agent.id, agent]));
    for (const tab of sessionProjects(snapshot).flatMap((project) => project.tabs)) {
      const panes = tab.nodes.flatMap((node) => (node.kind === "pane" ? [node] : []));
      for (const pane of panes) {
        const info = pane.profile === "chat" && pane.sessionId && agents.get(pane.sessionId);
        if (!info) continue;
        const tabName = panes.length === 1 && !isDefaultTabName(tab.name) ? tab.name : undefined;
        if (info.paneName === pane.name && info.tabName === tabName) continue;
        const next: AgentInfo = { ...info, revision: info.revision + 1 };
        delete next.paneName;
        delete next.tabName;
        if (pane.name) next.paneName = pane.name;
        if (tabName) next.tabName = tabName;
        this.#store.saveAgent(next);
        this.#emit({ type: "agent.state", agent: next });
      }
    }
  }
  /** Whether a chat on this provider's CLI is mid-turn or waiting for an answer. */
  usingProvider(baseId: string): boolean {
    return this.#store.agents().some((info) => {
      if (!["starting", "working", "needs_input"].includes(info.status)) return false;
      try {
        return this.registry.baseId(this.registry.config(info.provider)) === baseId;
      } catch {
        return false;
      }
    });
  }
  /**
   * Keeps the CLI up while a sub-agent it left in the background works, and lets it go, as any
   * finished chat, once the last one is done.
   */
  private backgroundChanged(id: string, itemId: string, live: boolean): void {
    const runtime = this.#runtimes.get(id);
    if (!runtime) return;
    const before = runtime.background.size;
    if (live) runtime.background.add(itemId);
    else runtime.background.delete(itemId);
    if (runtime.background.size === before) return;
    // Shown beside the chat's status; it is not activity of the chat's own, so its place in recent
    // lists stays. Once none are left, `update` lets a CLI waiting to reload go.
    this.update(id, {
      backgroundAgents: runtime.background.size,
      updatedAt: this.#store.agent(id).updatedAt,
    });
    if (!runtime.background.size) queueMicrotask(() => this.releaseHidden());
  }
  /**
   * Stops the CLI behind every agent that no pane shows any more, once it has nothing left to do.
   * Closing a tab only edits the workspace, so without this each closed chat kept its CLI (often
   * hundreds of MB) running until eight had piled up. The conversation stays saved: reopening it
   * resumes the thread in a fresh process, as after any other eviction. A turn still running, a
   * pending question, queued messages or a sub-agent working in the background keep the CLI until
   * they settle.
   */
  releaseHidden(snapshot: WorkspaceSnapshot = this.#store.snapshot()): void {
    if (this.#closed || !this.#runtimes.size) return;
    const shown = new Set(
      sessionProjects(snapshot)
        .flatMap((project) => project.tabs.flatMap((tab) => tab.nodes))
        .flatMap((node) => (node.kind === "pane" && node.sessionId ? [node.sessionId] : [])),
    );
    for (const [id, runtime] of this.#runtimes) {
      if (shown.has(id) || runtime.pending.size || runtime.background.size) continue;
      if (this.draining.has(id) || this.mutations.has(id)) continue;
      const info = this.#store.agent(id);
      if (["starting", "working", "needs_input"].includes(info.status)) continue;
      if (info.personalBot || info.pending.length || (info.queue?.length && !info.queuePaused))
        continue;
      runtime.closed = true;
      this.#runtimes.delete(id);
      void runtime.provider.close().catch(() => undefined);
    }
  }
  async close(): Promise<void> {
    if (this.#closed) return;
    this.#closed = true;
    await this.mcpApps.close();
    clearInterval(this.#memoryTimer);
    for (const timer of this.#limitTimers.values()) clearTimeout(timer);
    this.#limitTimers.clear();
    this.stopVersionWatch();
    await this.nativeSessions.close();
    await this.accounts.close();
    await Promise.all(
      [...this.#runtimes.values()].map(async (runtime) => {
        runtime.closed = true;
        for (const p of runtime.pending.values()) p.reject(new Error("Daemon is shutting down"));
        await runtime.provider.close();
      }),
    );
    this.#runtimes.clear();
  }
}
