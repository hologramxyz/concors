import { claudeBilling } from "../usage/billing.ts";
import { toolSummary } from "./tool-items.ts";
import { randomUUID } from "node:crypto";
import { unsupportedPlanUsage, type AgentPlanUsage } from "@concors/protocol";
import { readClaudePlanUsage } from "../usage/claude-usage.ts";
import { sessionOffset } from "./session-page.ts";
import { readFile } from "node:fs/promises";
import {
  query,
  getSessionMessages,
  getSubagentMessages,
  listSessions,
  forkSession,
  type SessionStore,
  type Query,
  type SDKUserMessage,
  type Options,
  type ModelInfo,
  type PermissionMode,
} from "@anthropic-ai/claude-agent-sdk";
import { AgentControlsSchema } from "@concors/protocol";
import { claudeMcp } from "./mcp.ts";
import type { McpServer } from "@concors/protocol";
import type { ToolRefusal } from "./index.ts";
import { claudeStore, TRANSCRIPT_READ_LIMIT, TranscriptTooLargeError } from "./claude-store.ts";
import { claudeTranscript, forkClaudeTranscript } from "./claude-fork.ts";
import { claudeHistory, claudeThinkingItems } from "./history.ts";
import { launch } from "./launch.ts";
import { AGENT_INSTRUCTIONS } from "../instructions.ts";
import { resolveProfile } from "../../terminal/profiles.ts";
import { killTree } from "../../host/kill-tree.ts";
import {
  EventProvider,
  array,
  object,
  string,
  textContent,
  modelCatalog,
  type InputHandler,
} from "./contract.ts";

const fable5: ModelInfo = {
  value: "claude-fable-5",
  resolvedModel: "claude-fable-5",
  displayName: "Fable 5",
  description: "Demanding reasoning and long-horizon agentic work",
  supportsEffort: true,
  supportedEffortLevels: ["low", "medium", "high", "xhigh", "max"],
  supportsAdaptiveThinking: true,
};
const canonicalClaudeModel = (value: string | undefined) => value?.replace(/\[1m\]$/, "");
/** Claude Code advertises a curated picker, which can omit valid explicit model IDs. */
function completeClaudeModels(models: ModelInfo[]): ModelInfo[] {
  if (
    models.some(
      (model) =>
        canonicalClaudeModel(model.value) === fable5.value ||
        canonicalClaudeModel(model.resolvedModel) === fable5.value,
    )
  )
    return models;
  const fable51 = models.findIndex((model) =>
    canonicalClaudeModel(model.resolvedModel ?? model.value)?.startsWith("claude-fable-5-1"),
  );
  return fable51 < 0
    ? [...models, fable5]
    : [...models.slice(0, fable51 + 1), fable5, ...models.slice(fable51 + 1)];
}

const AUTO_MODE = {
  id: "auto",
  label: "Auto review",
  description: "Claude reviews permission requests",
};
const BYPASS_MODE = {
  id: "bypassPermissions",
  label: "Bypass permissions",
  description: "Claude runs every tool without asking",
};
/**
 * Claude Code refuses to skip permissions as root outside a sandbox. Its flag is passed to every
 * session so the mode can be picked later, so on such a machine neither the flag nor the mode exist:
 * a choice that cannot work must not be able to stop every other chat from starting.
 */
export function canBypassPermissions(
  uid: number | undefined = process.getuid?.(),
  sandboxed: string | undefined = process.env["IS_SANDBOX"],
) {
  return uid !== 0 || sandboxed === "1";
}

/**
 * Claude Code's MCP sign-in calls, which its SDK has but does not declare yet (0.3.246); optional, so
 * an SDK without them reports that rather than failing on a missing method.
 */
type McpAuthQuery = Query & {
  mcpAuthenticate?: (server: string, redirectUri?: string) => Promise<unknown>;
  mcpSubmitOAuthCallbackUrl?: (server: string, callbackUrl: string) => Promise<unknown>;
};

/**
 * Claude Code's own replies, such as "You've hit your 5-hour limit", name their model
 * `<synthetic>`. Taken as the chat's model it made every later turn ask for a model named
 * "synthetic" and fail, leaving the chat unusable once a limit had passed.
 */
export function isPlaceholderModel(model: string): boolean {
  return /^<[^<>]*>$/.test(model.trim());
}

export class ClaudeProvider extends EventProvider {
  private session: Query | undefined;
  private pending: SDKUserMessage[] = [];
  private wake: (() => void) | undefined;
  private generation = 0;
  /** The open session was created by `thread/resume`, so `thread/start` must not reuse it. */
  private resumed = false;
  /** When the plan limit this turn ran into resets, in seconds, as Claude reported it. */
  private limitResetsAt: number | undefined;
  private tools = new Map<string, { name: string; input: unknown }>();
  /** Tool calls sub-agents made that have not reported back yet. */
  private subAgentTools = new Set<string>();
  private messageId = "";
  private text = "";
  private thinking = new Map<number, string>();
  private completedThinking = new Map<string, number>();
  private models: ModelInfo[] = [];
  private currentModel = "";
  private currentUsed = 0;
  private readingContext = false;
  private contextLimit: number | null = null;
  private totalTokens: number | null = null;
  private compactCompleted = false;
  private activeCommand: string | null = null;
  private lastBoundary = "";
  /** The turn Claude Code started without a prompt from Concors, while it runs. */
  private selfStartedTurn = "";
  private readonly cwd: string;
  private launcher: typeof launch;
  private mcp: McpServer[];
  private transcriptStore: SessionStore | undefined;
  private readonly configDirectory: string | undefined;
  /** The end of what the running Claude Code printed to stderr, which says why it exited. */
  private stderr = "";
  private readonly createQuery: typeof query;
  /** Says why a tool call may not run in this chat, whatever its permission mode. */
  private readonly refuse: ToolRefusal | undefined;
  constructor(
    cwd: string,
    onInput: InputHandler,
    createQuery = query,
    launcher: typeof launch = launch,
    configDirectory?: string,
    mcp: McpServer[] = [],
    refuse?: ToolRefusal,
  ) {
    super(onInput);
    this.cwd = cwd;
    this.refuse = refuse;
    this.mcp = mcp;
    this.configDirectory = configDirectory;
    if (configDirectory) this.transcriptStore = claudeStore(configDirectory);
    this.launcher = launcher;
    this.createQuery = createQuery;
  }
  async initialize() {
    await this.open();
  }
  private async open(resume?: string) {
    this.generation++;
    this.session?.close();
    this.wake?.();
    this.pending = [];
    this.threadId = resume ?? randomUUID();
    this.resumed = !!resume;
    const generation = this.generation;
    const prompts = async function* (provider: ClaudeProvider): AsyncGenerator<SDKUserMessage> {
      while (!provider.closed && generation === provider.generation) {
        const item = provider.pending.shift();
        if (item) yield item;
        else
          await new Promise<void>((resolve) => {
            provider.wake = resolve;
          });
      }
    };
    const executable = this.launcher === launch ? resolveProfile("claude").command : "claude";
    const bypassable = canBypassPermissions();
    const options: Options = {
      cwd: this.cwd,
      pathToClaudeCodeExecutable: executable,
      spawnClaudeCodeProcess: ({ args, cwd, env, signal }) => {
        const child = this.launcher("claude", args, cwd ?? this.cwd, env);
        if (process.platform === "win32") {
          // The SDK stops Claude through this child's kill(), which on Windows would end only
          // the cmd.exe running npm's shim and leave Claude running (see host/kill-tree.ts).
          const kill = child.kill.bind(child);
          child.kill = (signal) => {
            const { pid, exitCode, signalCode } = child;
            killTree({ pid, exitCode, signalCode, kill }, signal);
            return true;
          };
        }
        const abort = () => {
          child.kill();
        };
        if (signal.aborted) abort();
        else signal.addEventListener("abort", abort, { once: true });
        child.once("close", () => signal.removeEventListener("abort", abort));
        // Read, so the pipe never fills, and kept: the SDK reports only "exited with code 1",
        // and the reason ("No conversation found with session ID: …") is here.
        this.stderr = "";
        child.stderr.setEncoding("utf8");
        child.stderr.on("data", (chunk: string) => {
          if (generation === this.generation) this.stderr = (this.stderr + chunk).slice(-4000);
        });
        return child;
      },
      includePartialMessages: true,
      enableFileCheckpointing: true,
      ...(this.mcp.length ? { mcpServers: claudeMcp(this.mcp) } : {}),
      settingSources: ["user", "project", "local"],
      // Left unset, the SDK uses its minimal agent prompt, without Claude Code's own instructions.
      systemPrompt: { type: "preset", preset: "claude_code", append: AGENT_INSTRUCTIONS },
      permissionMode: "default",
      // Only makes the mode available to pick; each session still starts in "default".
      ...(bypassable ? { allowDangerouslySkipPermissions: true } : {}),
      hooks: {
        // Runs before every tool call, so a refusal holds in every permission mode, even bypass.
        ...(this.refuse
          ? {
              PreToolUse: [
                {
                  hooks: [
                    async (input) => {
                      const call = object(input);
                      const reason = this.refuse?.(
                        string(call["tool_name"]),
                        object(call["tool_input"]),
                      );
                      return reason
                        ? {
                            hookSpecificOutput: {
                              hookEventName: "PreToolUse" as const,
                              permissionDecision: "deny" as const,
                              permissionDecisionReason: reason,
                            },
                          }
                        : {};
                    },
                  ],
                },
              ],
            }
          : {}),
        PostCompact: [
          {
            hooks: [
              async (input) => {
                if (!object(input)["agent_id"] && this.compactionId) {
                  this.endCompaction();
                  this.compactCompleted = true;
                }
                return {};
              },
            ],
          },
        ],
      },
      ...(resume ? { resume } : { sessionId: this.threadId }),
      onElicitation: async (request) => {
        const result = object(
          await this.onInput(
            "mcpServer/elicitation/request",
            { ...request, threadId: this.threadId, turnId: this.turnId },
            randomUUID(),
          ),
        );
        return {
          action: result["action"] as "accept" | "decline" | "cancel",
          ...(result["content"]
            ? {
                content: object(result["content"]) as Record<
                  string,
                  string | number | boolean | string[]
                >,
              }
            : {}),
        };
      },
      canUseTool: async (name, input) => {
        if (name === "AskUserQuestion") {
          const questions = array(input["questions"]).map((raw, index) => {
            const q = object(raw);
            return {
              id: String(index),
              header: string(q["header"]),
              question: string(q["question"]),
              allowOther: true,
              ...(typeof q["multiSelect"] === "boolean" ? { multiSelect: q["multiSelect"] } : {}),
              options: array(q["options"]).map((v) => {
                const o = object(v);
                return { label: string(o["label"]), description: string(o["description"]) };
              }),
            };
          });
          const response = object(
            await this.onInput(
              "item/tool/requestUserInput",
              { threadId: this.threadId, turnId: this.turnId, questions },
              randomUUID(),
            ),
          );
          if (response["decision"] === "decline" || response["decision"] === "cancel")
            return {
              behavior: "deny",
              message: "Question dismissed in Concors",
              ...(response["decision"] === "cancel" ? { interrupt: true } : {}),
            };
          const answers = object(response["answers"]);
          return {
            behavior: "allow",
            updatedInput: {
              ...input,
              answers: Object.fromEntries(
                questions.map((q) => [
                  q.question,
                  array(object(answers[q.id])["answers"]).join(", "),
                ]),
              ),
            },
          };
        }
        if (name === "ExitPlanMode") {
          const response = object(
            await this.onInput(
              "item/commandExecution/requestApproval",
              {
                threadId: this.threadId,
                turnId: this.turnId,
                approvalKind: "plan",
                plan: string(input["plan"]),
                reason: "Approve this plan to let Claude continue with implementation.",
                actions: [
                  { id: "implement", label: "Approve plan", decision: "accept" },
                  { id: "reject", label: "Request changes", decision: "decline" },
                  { id: "cancel", label: "Cancel turn", decision: "cancel" },
                ],
              },
              randomUUID(),
            ),
          );
          if (response["decision"] === "accept" && !this.interrupted) {
            await this.session?.setPermissionMode("default");
            this.controls.currentMode = "default";
            this.controlsChanged();
            return { behavior: "allow", updatedInput: input };
          }
          return {
            behavior: "deny",
            message: "Plan not approved. Ask the user what should change before implementing.",
            ...(response["decision"] === "cancel" ? { interrupt: true } : {}),
          };
        }
        return (await this.permission(name, input))
          ? { behavior: "allow", updatedInput: input }
          : { behavior: "deny", message: "Declined in Concors" };
      },
    };
    const session = this.createQuery({ prompt: prompts(this), options });
    this.session = session;
    void (async () => {
      try {
        for await (const message of session) {
          if (generation !== this.generation || this.closed) return;
          this.event(object(message));
        }
        if (generation === this.generation && this.turnId)
          this.finish("Claude Code stopped before completing the turn");
      } catch (error) {
        // A session that never initialized is reported by `open`'s caller, which may recover
        // (a missing empty conversation is started afresh); failing it here would end the agent.
        const initialized = await session.initializationResult().then(
          () => true,
          () => false,
        );
        if (initialized && generation === this.generation && !this.closed) {
          if (this.interrupted) this.finish();
          else this.fail(this.explain(error));
        }
      }
    })();
    const initial = await session.initializationResult().catch((error: unknown) => {
      throw this.explain(error);
    });
    this.models = completeClaudeModels(initial.models ?? []);
    this.currentModel = string(object(initial)["model"]);
    // Modern initialize responses contain models but no selected model. Read the CLI's
    // effective configuration without sending a prompt or guessing from its recommended alias.
    if (!this.currentModel && session.getContextUsage) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const context = await Promise.race([
          session.getContextUsage(),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error("Model lookup timed out")), 5000);
          }),
        ]);
        this.currentModel = string(context.model);
      } catch {
        // Older CLIs report their effective model in the first system/init message.
      } finally {
        clearTimeout(timer);
      }
    }
    this.controls = AgentControlsSchema.parse({
      billing: claudeBilling(object(initial)["account"]),
      history: true,
      childHistory: true,
      steer: true,
      steerAttachments: true,
      importSessions: true,
      fork: true,
      forkFromTurn: true,
      rewind: ["files"],
      compact: true,
      contextUsage: true,
      mcp: true,
      mcpStatus: true,
      mcpSignIn: true,
      modes: [
        { id: "default", label: "Always ask" },
        { id: "plan", label: "Plan", description: "Analyze before making changes" },
        {
          id: "acceptEdits",
          label: "Accept edits",
          description: "Approve edits automatically; other tools still follow Claude permissions",
        },
        ...(bypassable ? [BYPASS_MODE] : []),
      ],
      currentMode: "default",
      commands: [
        {
          name: "compact",
          description: "Summarize earlier context",
          argumentHint: "[instructions]",
        },
      ],
    });
    // A fresh session already holds a system prompt and its tools; show that before the first
    // turn rather than an empty ring.
    void this.refreshContext();
    if (session.supportedCommands) {
      const commands = await session.supportedCommands();
      this.controls.commands = [
        { name: "compact", description: "Summarize earlier context", kind: "command" },
        ...commands
          .filter((c) => c.name !== "compact")
          .map((c) => ({
            name: c.name,
            description: c.description,
            argumentHint: c.argumentHint,
            kind: "command" as const,
          })),
      ];
    }
  }
  async request(method: string, raw: unknown = {}) {
    const p = object(raw),
      session = this.session;
    if (method === "mcp/status" && session)
      return {
        servers: (await session.mcpServerStatus()).map((s) => ({ name: s.name, status: s.status })),
      };
    if (
      (method === "mcp/authenticate" ||
        method === "mcp/oauthCallback" ||
        method === "mcp/reconnect") &&
      session
    )
      return this.mcpAuth(session as McpAuthQuery, method, string(p["server"]), p);
    if (method === "session/child-history")
      return {
        thread: {
          id: string(p["childId"]),
          turns: claudeHistory(
            await getSubagentMessages(this.threadId, string(p["childId"]), {
              dir: this.cwd,
              limit: 1000,
              // A non-default account keeps its transcripts in its own directory.
              ...(this.transcriptStore ? { sessionStore: this.transcriptStore } : {}),
            }),
          ),
        },
      };
    if (method === "session/folders") {
      // Every project's transcripts, newest first; folders are what setup offers as projects.
      const sessions = await listSessions({
        limit: 500,
        includeWorktrees: false,
        ...(this.transcriptStore ? { sessionStore: this.transcriptStore } : {}),
      });
      return {
        folders: sessions.flatMap((s) =>
          s.cwd ? [{ directory: s.cwd, updatedAt: new Date(s.lastModified).toISOString() }] : [],
        ),
      };
    }
    if (method === "session/list") {
      const offset = sessionOffset(p["cursor"]);
      const sessions = await listSessions({
        dir: this.cwd,
        limit: 101,
        offset,
        includeWorktrees: false,
        ...(this.transcriptStore ? { sessionStore: this.transcriptStore } : {}),
      });
      return {
        nextCursor: sessions.length > 100 ? String(offset + 100) : null,
        sessions: sessions.slice(0, 100).map((s) => ({
          id: s.sessionId,
          title: (s.customTitle ?? s.summary).slice(0, 4000),
          directory: s.cwd ?? this.cwd,
          updatedAt: new Date(s.lastModified).toISOString(),
        })),
      };
    }
    if (!session) throw new Error("Claude Code is disconnected");
    if (method === "session/fork") {
      const store = this.transcriptStore ? { sessionStore: this.transcriptStore } : {};
      const before = p["before"] ? string(object(p["before"])["nativeTurnId"]) : undefined;
      // A transcript too large to read into the daemon is forked one line at a time instead.
      const source = this.configDirectory
        ? await claudeTranscript(this.configDirectory, this.threadId)
        : null;
      if (source && source.size > TRANSCRIPT_READ_LIMIT)
        return {
          thread: { id: await forkClaudeTranscript(source, this.threadId, before), turns: [] },
        };
      let upToMessageId: string | undefined;
      if (before) {
        // The transcript is cut just before the prompt that starts the first dropped turn.
        const messages = await getSessionMessages(this.threadId, { dir: this.cwd, ...store });
        upToMessageId = messages[messages.findIndex((m) => m.uuid === before) - 1]?.uuid;
        if (!upToMessageId)
          throw new Error("Claude Code no longer has that point in its transcript");
      }
      const result = await forkSession(this.threadId, {
        dir: this.cwd,
        ...(upToMessageId ? { upToMessageId } : {}),
        ...store,
      });
      return { thread: { id: result.sessionId, turns: [] } };
    }
    if (method === "session/rewind") {
      const result = await session.rewindFiles(string(p["nativeTurnId"]));
      if (!result.canRewind)
        throw new Error(result.error ?? "No file checkpoint is available for this turn");
      return {};
    }
    if (method === "session/controls") return this.controls;
    if (method === "model/list") {
      this.models = completeClaudeModels(await session.supportedModels());
      if (this.models.some((m) => m.supportsAutoMode))
        // Least to most permissive, so bypass stays last.
        this.controls.modes = [
          ...this.controls.modes.filter((m) => m.id !== AUTO_MODE.id && m.id !== BYPASS_MODE.id),
          AUTO_MODE,
          ...this.controls.modes.filter((m) => m.id === BYPASS_MODE.id),
        ];
      this.updateModelFeatures();
      return modelCatalog(
        this.models.map((m) => ({
          id: m.value,
          label: m.displayName,
          ...(m.resolvedModel ? { resolvedModel: m.resolvedModel } : {}),
          isDefault: m.value === "default",
          description: m.description,
          efforts: m.supportedEffortLevels ?? [],
        })),
      );
    }
    if (method === "collaborationMode/list") return { data: [] };
    if (method === "thread/resume") await this.open(string(p["threadId"]));
    if (method === "thread/start" && this.resumed) await this.open();
    if (
      (method === "thread/start" || method === "thread/resume") &&
      p["model"] &&
      !isPlaceholderModel(string(p["model"]))
    ) {
      await this.session?.setModel(string(p["model"]));
      this.currentModel = string(p["model"]);
    }
    if (method === "thread/start" || method === "thread/resume")
      return {
        ...(this.currentModel ? { model: this.currentModel } : {}),
        thread: {
          id: this.threadId,
          turns:
            method === "thread/resume"
              ? this.restoredHistory(claudeHistory(await this.resumedMessages()))
              : [],
        },
      };
    if (method === "turn/interrupt") {
      this.interrupted = true;
      const ended = this.waitForEnd();
      await session.interrupt();
      if (!(await ended)) {
        this.finish();
        this.disconnected();
      }
      this.finish();
      return {};
    }
    if (method === "session/steer") {
      if (!this.turnId || p["turnId"] !== this.turnId)
        throw new Error("Steering is only available during an active turn.");
      // Claude Code reads a "next" message at its next step, inside the running turn, as its own
      // terminal does with a message typed while it works. Should the turn end first, it runs as
      // a turn of its own, which arrives like any turn Claude starts by itself.
      //
      // That late case is saved in the transcript as an ordinary prompt under the message's uuid.
      // Naming the uuid here and tying it to the turn being steered lets a later replay know the
      // prompt was already shown, as a steer. Left to Claude Code, the uuid is random and the
      // replay adds the message again, as a new prompt under whatever was sent last.
      const uuid = randomUUID();
      this.emit("turn/nativeIdentity", { nativeTurnId: uuid });
      this.pending.push({
        type: "user",
        uuid,
        session_id: this.threadId,
        parent_tool_use_id: null,
        priority: "next",
        message: {
          role: "user",
          content: p["input"]
            ? await this.content(array(p["input"]))
            : [{ type: "text", text: string(p["text"]) }],
        },
      });
      this.wake?.();
      return {};
    }
    if (method !== "turn/start" && method !== "command/execute")
      throw new Error(`Unsupported Claude operation: ${method}`);
    if (method === "command/execute") {
      if (!this.controls.commands.some((c) => c.name === p["name"]))
        throw new Error("Unknown Claude command");
      p["input"] = [
        { type: "text", text: `/${string(p["name"])}${p["args"] ? ` ${string(p["args"])}` : ""}` },
      ];
    }
    // A chat that took a placeholder before it was refused here (see `isPlaceholderModel`) goes
    // back to the default model, and its next reply names the real one.
    const model =
      typeof p["model"] === "string" && !isPlaceholderModel(p["model"]) ? p["model"] : undefined;
    await session.setModel(model);
    if (model) this.currentModel = model;
    this.updateModelFeatures();
    if (object(p["sandboxPolicy"])["type"] === "dangerFullAccess")
      throw new Error("Claude Code uses its normal tool approvals in Concors");
    const mode = string(p["nativeMode"]) || "default";
    if (!this.controls.modes.some((m) => m.id === mode))
      throw new Error("Unsupported Claude permission mode");
    await session.setPermissionMode(mode as PermissionMode);
    this.controls.currentMode = mode;
    if (session.applyFlagSettings) {
      const effort = p["effort"];
      if (effort && !["low", "medium", "high", "xhigh", "max"].includes(string(effort)))
        throw new Error("Unsupported Claude thinking effort");
      await session.applyFlagSettings({
        effortLevel: effort ? (effort as "low" | "medium" | "high" | "xhigh" | "max") : null,
      });
      const features = object(p["features"] ?? {});
      const fast = features["fast_mode"];
      if (fast !== undefined) {
        if (fast && !this.controls.features.some((f) => f.id === "fast_mode"))
          throw new Error("Fast mode is not available for this Claude model");
        await session.applyFlagSettings({ fastMode: fast === true });
        const feature = this.controls.features.find((f) => f.id === "fast_mode");
        if (feature) feature.value = fast === true;
      }
    }
    this.controlsChanged();
    const command = method === "command/execute" ? string(p["name"]) : null;
    const content = await this.content(array(p["input"]));
    // A message sent just as Claude woke up by itself waits behind that turn in Claude Code, and
    // its reply arrives as the next turn Claude starts.
    const result =
      this.turnId && this.turnId === this.selfStartedTurn
        ? { turn: { id: this.turnId, status: "inProgress", items: [] } }
        : this.startTurn(command);
    this.pending.push({
      type: "user",
      uuid: this.turnId as `${string}-${string}-${string}-${string}-${string}`,
      session_id: this.threadId,
      parent_tool_use_id: null,
      message: { role: "user", content },
    });
    this.wake?.();
    return result;
  }
  /**
   * Signing in to an MCP server, as Claude Code's own /mcp does. A claude.ai connector signs in on
   * claude.ai and needs no answer; another server's page returns to a port Claude Code listens on,
   * which only a browser on this machine reaches, so elsewhere the address is handed over instead.
   */
  /**
   * What the transcript adds to the history Concors kept, read when a chat's session resumes.
   * Claude Code resumes from its own transcript whatever this returns, so one too large to read
   * here only means nothing is added; the chat must not fail to resume over it.
   */
  private async resumedMessages() {
    try {
      return await getSessionMessages(this.threadId, {
        dir: this.cwd,
        includeSystemMessages: true,
        ...(this.transcriptStore ? { sessionStore: this.transcriptStore } : {}),
      });
    } catch (error) {
      if (error instanceof TranscriptTooLargeError) return [];
      throw error;
    }
  }

  private async mcpAuth(
    session: McpAuthQuery,
    method: string,
    server: string,
    p: Record<string, unknown>,
  ) {
    if (!server) throw new Error("Name the MCP server to sign in to.");
    if (method === "mcp/reconnect") {
      await session.reconnectMcpServer(server);
      return {};
    }
    if (!session.mcpAuthenticate || !session.mcpSubmitOAuthCallbackUrl)
      throw new Error("This version of Claude Code cannot sign in to MCP servers here.");
    if (method === "mcp/oauthCallback") {
      let result: Record<string, unknown>;
      try {
        result = object(await session.mcpSubmitOAuthCallbackUrl(server, string(p["callbackUrl"])));
      } catch (error) {
        result = { error: error instanceof Error ? error.message : String(error) };
      }
      // Claude Code's own words ("OAuth state mismatch") say little to someone who pasted an address.
      if (typeof result["error"] === "string")
        throw new Error(
          `That address did not finish signing in to ${server}. Copy it again from the page the sign-in ended on (${result["error"]}).`,
        );
      return {};
    }
    const result = object(await session.mcpAuthenticate(server));
    if (typeof result["error"] === "string") throw new Error(result["error"]);
    const url = string(result["authUrl"]);
    if (!url) throw new Error(`${server} did not offer a page to sign in on.`);
    return { url, callback: result["callbackExpected"] === true };
  }
  /** The SDK's "process exited with code 1", with the reason Claude Code gave on stderr. */
  private explain(error: unknown): unknown {
    return explainExit(error, this.stderr);
  }
  /** Message content from Concors input items; images go as images to models that read them. */
  private async content(input: unknown[]): Promise<SDKUserMessage["message"]["content"]> {
    const content: SDKUserMessage["message"]["content"] = [];
    for (const value of input) {
      const item = object(value);
      if (item["type"] === "text") content.push({ type: "text", text: string(item["text"]) });
      if (item["type"] === "localImage") {
        const model = this.models.find((m) => m.value === this.currentModel);
        if (
          !/^(?:claude-)?(?:opus|sonnet|haiku|fable|mythos)(?:-|$)/.test(
            model?.resolvedModel ?? this.currentModel,
          )
        ) {
          content.push({
            type: "text",
            text: `Image available on this machine at: ${string(item["path"])}`,
          });
          continue;
        }
        const bytes = await readFile(string(item["path"]));
        const mime =
          bytes[0] === 0x89
            ? "image/png"
            : bytes[0] === 0xff
              ? "image/jpeg"
              : bytes[0] === 0x47
                ? "image/gif"
                : "image/webp";
        content.push({
          type: "image",
          source: { type: "base64", media_type: mime, data: bytes.toString("base64") },
        });
      }
    }
    return content;
  }
  private startTurn(command: string | null = null) {
    const result = this.begin();
    this.limitResetsAt = undefined;
    this.activeCommand = command;
    this.compactCompleted = false;
    // A sub-agent left working in the background still reports to the call that started it.
    for (const id of this.tools.keys()) if (!this.inBackground(id)) this.tools.delete(id);
    this.messageId = "";
    this.text = "";
    return result;
  }
  private event(m: Record<string, unknown>) {
    const turnStart = m["type"] === "system" && m["subtype"] === "init" && !m["parent_tool_use_id"];
    if (turnStart && m["model"]) this.reportModel(string(m["model"]));
    // Each turn names the key it is charged to; an older CLI's initialization did not.
    if (turnStart && !this.controls.billing) {
      const billing = claudeBilling({ apiKeySource: m["apiKeySource"] });
      if (billing) {
        this.controls.billing = billing;
        this.controlsChanged();
      }
    }
    // Claude Code starts a turn of its own when a background command, monitor or sub-agent it
    // left running reports back. Without a turn here, all of that work would go unseen.
    if (turnStart && !this.turnId) this.selfStartedTurn = this.startTurn().turn.id;
    const parent = string(m["parent_tool_use_id"]);
    // A background sub-agent keeps working after the turn that started it has ended.
    if (
      m["type"] === "system" &&
      m["subtype"] === "task_notification" &&
      this.inBackground(string(m["tool_use_id"]))
    ) {
      const call = string(m["tool_use_id"]),
        owner = this.tools.get(call);
      this.subAgentReport(call, string(m["summary"]), false);
      if (owner) this.tool(call, owner.name, owner.input, null, true, m["status"] !== "completed");
      this.tools.delete(call);
      return;
    }
    if (!this.turnId && !(parent && this.inBackground(parent))) return;
    // A sub-agent's task id is its agent id, which names its transcript; the tool call only
    // reports it when the sub-agent finishes. Nested sub-agents stay steps of their parent.
    if (
      m["type"] === "system" &&
      m["subtype"] === "task_started" &&
      m["task_type"] === "local_agent" &&
      (m["spawn_depth"] ?? 1) === 1
    ) {
      const call = string(m["tool_use_id"]),
        owner = this.tools.get(call);
      this.subAgentStarted(call, string(m["task_id"]));
      if (owner) this.tool(call, owner.name, owner.input, null, false);
      return;
    }
    if (m["type"] === "rate_limit_event") {
      const info = object(m["rate_limit_info"]);
      if (info["status"] === "rejected")
        this.reportLimit(typeof info["resetsAt"] === "number" ? info["resetsAt"] : undefined);
    }
    // Claude's own "You've hit your limit" reply; its text stays in the conversation as usual.
    if (m["type"] === "assistant" && m["error"] === "rate_limit" && !parent) this.reportLimit();
    if (parent) {
      // A sub-agent's own tool calls are steps of the tool call that started it, shown on its
      // row rather than as the main conversation's. Its final report is that call's result.
      const owner = this.tools.get(parent);
      if (m["type"] === "assistant") {
        const content = array(object(m["message"])["content"]);
        this.subAgentReport(
          parent,
          textContent(content.filter((v) => object(v)["type"] === "text")),
        );
        for (const value of content) {
          const c = object(value);
          if (c["type"] !== "tool_use") continue;
          const id = string(c["id"]);
          this.subAgentTools.add(id);
          this.subAgentStep(parent, {
            id,
            title: string(c["name"]).slice(0, 100) || "Tool",
            text: toolSummary(c["input"]),
            status: "running",
          });
        }
      }
      if (m["type"] === "user")
        for (const value of array(object(m["message"])["content"])) {
          const c = object(value);
          if (c["type"] === "tool_result" && this.subAgentTools.delete(string(c["tool_use_id"])))
            this.subAgentStep(parent, {
              id: string(c["tool_use_id"]),
              status: c["is_error"] === true ? "failed" : "completed",
            });
        }
      if (owner) this.tool(parent, owner.name, owner.input, null, false);
      return;
    }
    if (m["type"] === "system") {
      if (m["subtype"] === "status" && m["status"] === "compacting") {
        this.compactCompleted = false;
        this.startCompaction();
      }
      if (m["subtype"] === "compact_boundary" && this.lastBoundary !== string(m["uuid"])) {
        this.lastBoundary = string(m["uuid"]);
        if (!this.compactCompleted) {
          this.startCompaction();
          this.endCompaction();
        }
        this.compactCompleted = true;
        const tokens = object(m["compact_metadata"] ?? {})["post_tokens"];
        if (typeof tokens === "number") {
          this.currentUsed = tokens;
          this.usage(tokens, this.contextLimit, this.totalTokens);
        }
      }
      if (m["subtype"] === "local_command_output")
        this.item({
          id: string(m["uuid"]) || randomUUID(),
          type: "agentMessage",
          text: string(m["content"]),
        });
    }
    if (m["type"] === "stream_event") {
      const e = object(m["event"]);
      if (e["type"] === "message_start") {
        this.messageId = string(object(e["message"])["id"]);
        this.text = "";
        this.thinking.clear();
      }
      if (e["type"] === "content_block_delta") {
        const d = object(e["delta"]);
        if (d["type"] === "thinking_delta") {
          const index = Number(e["index"] ?? 0),
            value = (this.thinking.get(index) ?? "") + string(d["thinking"]);
          this.thinking.set(index, value);
          // Numbered like claudeThinkingItems so the completed block replaces this one, not joins it.
          const ordinal = [...this.thinking.keys()].indexOf(index);
          this.item(
            { id: `${this.messageId}:thinking:${ordinal}`, type: "reasoning", summary: [value] },
            false,
          );
        }
        if (d["type"] === "text_delta") {
          this.text += string(d["text"]);
          this.item({ id: this.messageId, type: "agentMessage", text: this.text }, false);
        }
      }
    }
    if (m["type"] === "assistant") {
      const message = object(m["message"]);
      if (message["model"]) this.reportModel(string(message["model"]));
      const usage = object(message["usage"] ?? {});
      if (Object.keys(usage).length) {
        this.currentUsed = [
          "input_tokens",
          "cache_read_input_tokens",
          "cache_creation_input_tokens",
          "output_tokens",
        ].reduce((n, key) => n + (typeof usage[key] === "number" ? usage[key] : 0), 0);
        this.usage(this.currentUsed, this.contextLimit, this.totalTokens);
      }
      const id = string(message["id"]);
      const content = array(message["content"]);
      if (!this.completedThinking.has(id)) this.completedThinking = new Map([[id, 0]]);
      for (const item of claudeThinkingItems(content.map(object), id, this.completedThinking))
        this.item(item);
      const text = textContent(content.filter((v) => object(v)["type"] === "text"));
      if (text) this.item({ id, type: "agentMessage", text });
      for (const value of content) {
        const c = object(value);
        if (c["type"] === "tool_use") {
          const tool = { name: string(c["name"]), input: c["input"] };
          this.tools.set(string(c["id"]), tool);
          this.tool(string(c["id"]), tool.name, tool.input, null, false);
        }
      }
    }
    if (m["type"] === "user")
      for (const value of array(object(m["message"])["content"])) {
        const c = object(value);
        if (c["type"] !== "tool_result") continue;
        const id = string(c["tool_use_id"]),
          tool = this.tools.get(id),
          // A failed tool's result is its error text, a string, not an object.
          result = m["tool_use_result"];
        // A sub-agent sent to the background answers at once; its row stays live until it is done.
        if (
          tool &&
          typeof result === "object" &&
          result !== null &&
          (result as Record<string, unknown>)["status"] === "async_launched"
        ) {
          this.subAgentLaunched(id);
          this.tool(id, tool.name, tool.input, null, false);
        } else if (tool)
          this.tool(
            id,
            tool.name,
            tool.input,
            { content: c["content"], details: m["tool_use_result"] },
            true,
            c["is_error"] === true,
          );
      }
    if (m["type"] === "result") {
      const commandResult = string(m["result"]);
      if (this.activeCommand && commandResult && !this.text)
        this.item({
          id: string(m["uuid"]) || randomUUID(),
          type: "agentMessage",
          text: commandResult,
        });
      if (this.activeCommand === "compact" && !this.compactCompleted) {
        const reason =
          commandResult ||
          array(m["errors"]).map(String).join("\n") ||
          "Claude did not report a compaction result.";
        this.endCompaction(reason);
        this.finish(reason);
        return;
      }

      const modelUsage = object(m["modelUsage"] ?? {});
      const entries: (Record<string, unknown> & { id: string })[] = Object.entries(modelUsage).map(
        ([id, usage]) => ({ id, ...object(usage) }),
      );
      const current =
        entries.find(
          (u) => u.id === this.currentModel || u["canonicalModel"] === this.currentModel,
        ) ?? (entries.length === 1 ? entries[0] : undefined);
      if (current && typeof current["contextWindow"] === "number")
        this.contextLimit = current["contextWindow"];
      if (entries.length)
        this.totalTokens = entries.reduce(
          (n, u) =>
            n +
            [
              "inputTokens",
              "outputTokens",
              "cacheReadInputTokens",
              "cacheCreationInputTokens",
            ].reduce((sum, key) => sum + (typeof u[key] === "number" ? u[key] : 0), 0),
          0,
        );
      if (this.currentUsed) this.usage(this.currentUsed, this.contextLimit, this.totalTokens);
      void this.refreshContext();
      this.finish(
        m["is_error"] === true
          ? array(m["errors"]).map(String).join("\n") || "Claude Code failed"
          : undefined,
      );
    }
  }
  /**
   * A plan limit belongs to the account, not the conversation, so it goes out beside the turn
   * rather than as its error: the chat uses it to offer the machine's other subscriptions.
   */
  private reportLimit(resetsAt?: number) {
    if (resetsAt) this.limitResetsAt = resetsAt;
    this.emit("account/limitReached", {
      resetsAt: this.limitResetsAt ? new Date(this.limitResetsAt * 1000).toISOString() : null,
    });
  }
  private reportModel(model: string) {
    if (!model || isPlaceholderModel(model)) return;
    this.currentModel = model;
    this.emit("session/model/updated", { model });
  }
  private updateModelFeatures() {
    const model = this.models.find(
      (m) => m.value === this.currentModel || m.resolvedModel === this.currentModel,
    );
    const previous = this.controls.features.find((f) => f.id === "fast_mode")?.value ?? false;
    this.controls.features = model?.supportsFastMode
      ? [
          {
            id: "fast_mode",
            label: "Fast mode",
            description: "Uses Claude's faster service tier; additional usage may apply",
            value: previous,
          },
        ]
      : [];
  }
  /**
   * Claude reports plan limits through the session's own control channel, so nothing reads the
   * CLI's credentials. API-key sessions report that plan limits do not apply.
   */
  /**
   * What Claude Code itself counts as context, which is what `/context` shows. Summing a
   * message's tokens cannot know the compaction boundary or the window a 1M model actually runs
   * with, so the streamed sum is only a stand-in between turns.
   */
  private async refreshContext() {
    const session = this.session;
    if (!session?.getContextUsage || this.readingContext || this.closed) return;
    this.readingContext = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      // Older CLIs may never answer; the ring keeps the streamed figure rather than stalling.
      const context = await Promise.race([
        session.getContextUsage(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("Context usage timed out")), 5000);
        }),
      ]);
      // A reply for a session replaced meanwhile (a model switch, a resume) is not this one's.
      if (this.session !== session || this.closed) return;
      if (typeof context.maxTokens === "number" && context.maxTokens > 0)
        this.contextLimit = context.maxTokens;
      if (typeof context.totalTokens === "number" && context.totalTokens >= 0)
        this.currentUsed = context.totalTokens;
      this.usage(this.currentUsed, this.contextLimit, this.totalTokens);
    } catch {
      // An older CLI or a closed session keeps the streamed estimate.
    } finally {
      clearTimeout(timer);
      this.readingContext = false;
    }
  }

  async planUsage(): Promise<AgentPlanUsage> {
    const session = this.session;
    // Transient, so neither the machine nor clients keep it as the account's answer.
    if (!session) throw new Error("Claude Code is still starting. Try again in a moment.");
    const read = session.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET;
    if (!read)
      return unsupportedPlanUsage(
        "claude",
        "Update Claude Code on this machine to see plan usage.",
      );
    return readClaudePlanUsage(await read.call(session));
  }

  async close() {
    this.closed = true;
    this.generation++;
    this.wake?.();
    this.session?.close();
  }
}

/**
 * Adds Claude Code's own last word to the SDK's bare exit error. Kept as Claude Code wrote it,
 * because callers recognise some reasons, such as a conversation it no longer has.
 */
export function explainExit(error: unknown, stderr: string): unknown {
  if (!(error instanceof Error) || !/process exited with code/i.test(error.message)) return error;
  const reason = stderr
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .at(-1);
  return reason ? new Error(`${error.message}: ${reason.slice(0, 500)}`) : error;
}
