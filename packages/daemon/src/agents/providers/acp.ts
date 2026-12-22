import { randomUUID } from "node:crypto";
import { Readable, Writable } from "node:stream";
import { readFile, writeFile, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import spawn from "cross-spawn";
import { killTree } from "../../host/kill-tree.ts";
import {
  ClientSideConnection,
  ndJsonStream,
  PROTOCOL_VERSION,
  type AgentCapabilities,
  type ContentBlock,
  type SessionConfigOption,
  type SessionNotification,
  type Client,
  type RequestPermissionRequest,
  type StopReason,
} from "@agentclientprotocol/sdk";
import {
  SUB_AGENT_STEPS,
  subscriptionEngine,
  unsupportedPlanUsage,
  type AgentActivityStep,
  type AgentBilling,
  type AgentPlanUsage,
  type ProviderConfig,
} from "@concors/protocol";
import { antigravityReport } from "../usage/antigravity-usage.ts";
import {
  EventProvider,
  array,
  object,
  string,
  modelCatalog,
  type InputHandler,
} from "./contract.ts";
import { acpMcp, withProposalInstruction } from "./mcp.ts";
import type { NativeTurn } from "./history.ts";
import type { launch } from "./launch.ts";

const choices = (option: SessionConfigOption) =>
  option.type === "select"
    ? option.options
        .flatMap((o) => ("options" in o ? o.options : [o]))
        .map((o) => ({ id: o.value, label: o.name }))
    : [];

/**
 * Concors's own "run every tool" mode, offered beside the agent's modes as Claude Code offers
 * its own. Antigravity has no such mode over ACP: its `--dangerously-skip-permissions` covers the
 * whole process and overrides every mode, so a chat could never ask again. Here the agent runs in
 * its least-asking mode and Concors allows whatever it still asks.
 */
const BYPASS_MODE = {
  id: "bypassPermissions",
  label: "Bypass permissions",
  description: "Runs every tool without asking",
};
/**
 * The agent's own modes a bypassing chat can run in, least asking first; bypass approves whatever
 * they still ask. Never Antigravity's Auto: it runs commands in a sandbox, where headless Chrome,
 * for one, dies with SIGTRAP, and a bypassing chat should run commands as they are.
 */
const BYPASS_BASES = ["accept-edits", "default"];

/** Shared ACP transport for Copilot and configured agents. Controls come from the handshake. */
export class AcpProvider extends EventProvider {
  private child: ReturnType<typeof launch> | undefined;
  /** The mode the agent itself reports; the chat shows Concors's bypass in its place. */
  private agentMode: string | undefined;
  private bypass = false;
  private connection: ClientSideConnection | undefined;
  private capabilities: AgentCapabilities = {};
  private configOptions: SessionConfigOption[] = [];
  private models: { id: string; label: string }[] = [];
  private currentModel = "";
  private responseId = "";
  private responseText = "";
  private thoughtId = "";
  private thoughtText = "";
  private tools = new Map<string, Record<string, unknown>>();
  private activePrompt: Promise<void> | undefined;
  /** Counts the prompts sent; one a steer has superseded ends without ending the turn. */
  private promptCount = 0;
  private loading = false;
  private history: NativeTurn[] = [];
  private turnIndex = 0;
  private messageIndex = 0;
  /**
   * Whether this turn wrote a message or ran a tool, so one that ends with neither says so. Unset
   * for a slash command, which may rightly answer with nothing.
   */
  private replied = true;
  private thoughtIndex = 0;
  private lastUpdate = "";
  private commandsReceived = false;
  private commandsReady: (() => void) | undefined;
  private modelEfforts = new Map<string, { efforts: string[]; defaultEffort: string | null }>();
  private identity(type: string, index: number) {
    return `acp:${this.threadId}:${this.turnIndex}:${type}:${index}`;
  }
  private resetText() {
    this.responseId = "";
    this.responseText = "";
    this.thoughtId = "";
    this.thoughtText = "";
    this.messageIndex = 0;
    this.thoughtIndex = 0;
    this.tools.clear();
    this.subAgents = null;
  }
  /**
   * The sub-agents agy started in this turn. `invoke_subagent` returns at once, as each works in
   * the background, and the steps they take come through this session under tool call IDs
   * prefixed with their own conversation's (`<conversation>:call_…`). Nothing ties a conversation
   * to the call that started it, so the turn's sub-agents share one row, each conversation with
   * its own steps, rather than a guess at which step belongs to which role.
   */
  private subAgents: {
    id: string;
    launched: { call: string; role: string; prompt: string }[];
    conversations: string[];
    steps: AgentActivityStep[];
    failed: boolean;
  } | null = null;
  /** Routes agy's sub-agent calls and steps to the turn's sub-agent row; false for other tools. */
  private subAgentUpdate(
    id: string,
    tool: Record<string, unknown>,
    emit: (item: Record<string, unknown>, done?: boolean) => void,
  ): boolean {
    if (!this.antigravity) return false;
    if (tool["name"] === "invoke_subagent") {
      const input = object(tool["rawInput"] ?? {});
      this.subAgents ??= { id, launched: [], conversations: [], steps: [], failed: false };
      if (!this.subAgents.launched.some((a) => a.call === id))
        this.subAgents.launched.push({
          call: id,
          role: string(input["Role"]),
          prompt: string(input["Prompt"]),
        });
      if (tool["status"] === "failed") this.subAgents.failed = true;
      this.showSubAgents(emit);
      return true;
    }
    const split = id.lastIndexOf(":");
    const group = this.subAgents;
    if (split <= 0 || !group) return false;
    const conversation = id.slice(0, split);
    if (!group.conversations.includes(conversation)) group.conversations.push(conversation);
    const input = object(tool["rawInput"] ?? {});
    const step: AgentActivityStep = {
      id: id.slice(-200),
      title: (string(tool["name"]) || string(tool["kind"]) || "Tool").slice(0, 100),
      text: (
        string(input["CommandLine"]) ||
        string(input["command"]) ||
        string(input["path"]) ||
        string(tool["title"])
      ).slice(0, 300),
      status:
        tool["status"] === "completed"
          ? "completed"
          : tool["status"] === "failed"
            ? "failed"
            : "running",
      childId: conversation.slice(0, 200),
    };
    const known = group.steps.find((s) => s.id === step.id);
    if (known) Object.assign(known, step);
    else group.steps = [...group.steps, step].slice(-SUB_AGENT_STEPS);
    this.showSubAgents(emit);
    return true;
  }
  private showSubAgents(
    emit: (item: Record<string, unknown>, done?: boolean) => void,
    end?: "completed" | "failed" | "interrupted",
  ) {
    const group = this.subAgents;
    if (!group) return;
    // A replayed sub-agent is one that has finished.
    const status = end ?? (group.failed ? "failed" : this.loading ? "completed" : undefined);
    // Sub-agents that have taken no step yet are listed too, under the call that started them.
    const children = [
      ...group.conversations,
      ...group.launched.slice(group.conversations.length).map((a) => a.call),
    ];
    const single = group.launched.length === 1 ? group.launched[0] : undefined;
    emit(
      {
        id: group.id,
        type: "collabAgentToolCall",
        tool: "invoke_subagent",
        agentType: (single ? single.role : `${group.launched.length} sub-agents`).slice(0, 100),
        prompt: single
          ? single.prompt
          : group.launched.map((a) => a.role || "Sub-agent").join(", "),
        receiverThreadIds: children.map((child) => child.slice(0, 200)),
        agentsStates: Object.fromEntries(
          children.map((child) => [
            child.slice(0, 200),
            { status: status ?? "running", message: null },
          ]),
        ),
        activity: group.steps,
        status: status ?? "inProgress",
      },
      !!status,
    );
  }
  /** agy waits for its sub-agents before it ends a turn, so they are done when it ends. */
  protected override finish(error?: string) {
    if (this.turnId)
      this.showSubAgents(
        (item, done) => this.item(item, done),
        error ? "failed" : this.interrupted ? "interrupted" : "completed",
      );
    this.subAgents = null;
    super.finish(error);
  }
  private terminals = new Map<
    string,
    {
      child: ReturnType<typeof spawn>;
      output: string;
      truncated: boolean;
      exit?: { exitCode?: number; signal?: string } | undefined;
      done: Promise<{ exitCode?: number; signal?: string }>;
    }
  >();
  private cwd: string;
  private config: ProviderConfig;
  private launcher: typeof launch;
  /** Starts the agent's own CLI for its other commands, where it has any (Antigravity's `agy`). */
  private cli: typeof launch | undefined;
  /** Antigravity's folder (`--gemini_dir`), whose `config/mcp_config.json` names its own servers. */
  private geminiHome: string | undefined;
  /** The servers of `agy`'s own config when this session started: the ones it loaded. */
  private ownServersAtStart = new Set<string>();
  constructor(
    cwd: string,
    onInput: InputHandler,
    config: ProviderConfig,
    launcher: typeof launch,
    cli?: typeof launch,
    geminiHome?: string,
  ) {
    super(onInput);
    this.cwd = cwd;
    this.config = config;
    this.launcher = launcher;
    this.cli = cli;
    this.geminiHome = geminiHome;
  }
  /** `agy`'s own MCP servers (added with `agy mcp add`), by name, and whether each is turned on. */
  private async ownServers(): Promise<{ name: string; enabled: boolean }[]> {
    if (!this.geminiHome) return [];
    try {
      const config = object(
        JSON.parse(await readFile(join(this.geminiHome, "config", "mcp_config.json"), "utf8")),
      );
      return Object.entries(object(config["mcpServers"]))
        .slice(0, 100)
        .map(([name, server]) => ({ name, enabled: object(server)["disabled"] !== true }));
    } catch {
      return [];
    }
  }
  /** Antigravity, or one of the Google accounts added for it. */
  private get antigravity() {
    return subscriptionEngine(this.config) === "antigravity";
  }
  async planUsage(): Promise<AgentPlanUsage> {
    if (!this.antigravity || !this.cli)
      return unsupportedPlanUsage(this.config.engine, "This provider does not report plan limits.");
    const { usage, billing } = await antigravityReport(this.cli, this.cwd);
    this.reportBilling(billing);
    return usage;
  }
  /**
   * Whether agy bills a Google sign-in's quota or a Gemini API key, which its usage answer tells.
   * Asked once a chat's session starts, since it decides what every turn costs.
   */
  private checkBilling() {
    if (!this.antigravity || !this.cli) return;
    const thread = this.threadId;
    void antigravityReport(this.cli, this.cwd).then(
      ({ billing }) => {
        if (thread === this.threadId) this.reportBilling(billing);
      },
      () => undefined,
    );
  }
  private reportBilling(billing: AgentBilling | null) {
    if (this.closed || JSON.stringify(billing) === JSON.stringify(this.controls.billing)) return;
    this.controls.billing = billing;
    this.controlsChanged();
  }
  async initialize() {
    const child = this.launcher(this.config.id, [], this.cwd);
    this.child = child;
    child.stderr.resume();
    const client: Client = {
      sessionUpdate: async (notification) => this.update(notification),
      requestPermission: (request) => this.approve(request),
      readTextFile: async (p) => {
        this.checkSession(p.sessionId);
        const path = resolve(this.cwd, p.path);
        if ((await stat(path)).size > 2 * 1024 * 1024)
          throw new Error("File exceeds the 2 MB preview limit");
        const content = await readFile(path, "utf8");
        if (Buffer.byteLength(content) > 2 * 1024 * 1024)
          throw new Error("File exceeds the 2 MB preview limit");
        const lines = content.split("\n"),
          start = Math.max(0, (p.line ?? 1) - 1);
        return {
          content:
            p.line || p.limit
              ? lines.slice(start, p.limit ? start + p.limit : undefined).join("\n")
              : content,
        };
      },
      writeTextFile: async (p) => {
        this.checkSession(p.sessionId);
        if (Buffer.byteLength(p.content) > 2 * 1024 * 1024) throw new Error("File is too large");
        await writeFile(resolve(this.cwd, p.path), p.content);
        return {};
      },
      createTerminal: async (p) => {
        this.checkSession(p.sessionId);
        if (this.terminals.size >= 16) throw new Error("Too many agent terminals");
        const id = randomUUID(),
          child = spawn(p.command, p.args ?? [], {
            cwd: p.cwd ?? this.cwd,
            env: {
              ...process.env,
              ...this.config.env,
              ...Object.fromEntries(
                (p.env ?? []).map((e: { name: string; value: string }) => [e.name, e.value]),
              ),
            },
            stdio: "pipe",
            windowsHide: true,
          });
        const entry = {
          child,
          output: "",
          truncated: false,
          done: undefined as unknown as Promise<{ exitCode?: number; signal?: string }>,
          exit: undefined as { exitCode?: number; signal?: string } | undefined,
        };
        const limit = Math.min(p.outputByteLimit ?? 64000, 64000);
        const output = (chunk: Buffer) => {
          const bytes = Buffer.from(entry.output + chunk.toString());
          entry.truncated ||= bytes.length > limit;
          entry.output = bytes.subarray(-limit).toString();
          for (const [toolCallId, tool] of this.tools)
            if (array(tool["content"]).some((c) => object(c)["terminalId"] === id))
              this.update({
                sessionId: this.threadId,
                update: { sessionUpdate: "tool_call_update", toolCallId, rawOutput: entry.output },
              });
        };
        child.stdout?.on("data", output);
        child.stderr?.on("data", output);
        entry.done = new Promise((done) => {
          child.once("close", (code, signal) => {
            entry.exit = {
              ...(code === null ? {} : { exitCode: code }),
              ...(signal ? { signal } : {}),
            };
            done(entry.exit);
          });
          child.once("error", () => {
            entry.exit = { exitCode: 127 };
            done(entry.exit);
          });
        });
        this.terminals.set(id, entry);
        return { terminalId: id };
      },
      terminalOutput: async (p) => {
        const entry = this.terminal(p.sessionId, p.terminalId);
        return {
          output: entry.output,
          truncated: entry.truncated,
          ...(entry.exit ? { exitStatus: entry.exit } : {}),
        };
      },
      waitForTerminalExit: async (p) => this.terminal(p.sessionId, p.terminalId).done,
      killTerminal: async (p) => {
        killTree(this.terminal(p.sessionId, p.terminalId).child);
        return {};
      },
      releaseTerminal: async (p) => {
        const entry = this.terminal(p.sessionId, p.terminalId);
        killTree(entry.child);
        this.terminals.delete(p.terminalId);
        return {};
      },
      extNotification: async (method, params) => {
        // Kiro publishes commands through its ACP extension instead of the standard update.
        if (this.config.id === "acp-kiro" && method === "_kiro.dev/commands/available") {
          this.commands(
            [...array(params["commands"]), ...array(params["prompts"])].map((raw) => {
              const c = object(raw);
              return {
                ...c,
                kind: string(c["serverName"]).startsWith("skill:") ? "skill" : "command",
                input: { hint: object(c["meta"] ?? {})["hint"] },
              };
            }),
          );
        }
      },
    };
    const connection = new ClientSideConnection(
      () => client,
      ndJsonStream(
        Writable.toWeb(child.stdin),
        Readable.toWeb(child.stdout) as ReadableStream<Uint8Array>,
      ),
    );
    this.connection = connection;
    child.once("error", (error) => this.fail(error));
    child.once("close", () => {
      if (!this.closed) this.fail(new Error(`${this.config.label} disconnected`));
    });
    const response = await connection.initialize({
      protocolVersion: PROTOCOL_VERSION,
      clientInfo: { name: "concors", version: "0.2.0" },
      clientCapabilities: {
        fs: { readTextFile: true, writeTextFile: true },
        terminal: true,
        ...(this.config.id === "acp-cursor" ? { _meta: { parameterizedModelPicker: true } } : {}),
      },
    });
    this.capabilities = response.agentCapabilities ?? {};
    this.controls.history = !!this.capabilities.loadSession;
    this.controls.importSessions = !!this.capabilities.sessionCapabilities?.list;
    this.controls.fork = !!this.capabilities.sessionCapabilities?.fork;
    this.controls.mcp = this.config.params?.supportsMcpServers !== false;
    // agy reports no server's state, so Antigravity lists the servers it was started with, and
    // which were added since, to reload.
    this.controls.mcpStatus = this.antigravity && !!this.geminiHome;
    // agy takes a prompt sent mid-turn into the work it is doing: the running prompt ends and the
    // new one carries on from there. ACP does not promise this, so other agents queue instead.
    this.controls.steer = this.controls.steerAttachments = this.antigravity;
  }
  private mcpServers() {
    // Only pass built-in HTTP endpoints if the agent negotiated the transport.
    return acpMcp(
      (this.config.params?.mcpServers ?? []).filter(
        (server) =>
          !["concors-schedules", "concors-next-steps"].includes(server.name) ||
          (this.config.params?.supportsMcpServers !== false &&
            this.capabilities.mcpCapabilities?.http === true),
      ),
    );
  }
  private checkSession(id: string) {
    if (id !== this.threadId || this.closed || (!this.turnId && !this.loading))
      throw new Error("Agent session is not active");
  }
  private terminal(sessionId: string, id: string) {
    this.checkSession(sessionId);
    const entry = this.terminals.get(id);
    if (!entry) throw new Error("Unknown terminal");
    return entry;
  }
  private async approve(p: RequestPermissionRequest) {
    if (p.sessionId !== this.threadId || !this.turnId || this.interrupted)
      return { outcome: { outcome: "cancelled" as const } };
    const once =
        p.options.find((o) => o.kind === "allow_once") ??
        p.options.find((o) => o.kind === "allow_always"),
      deny =
        p.options.find((o) => o.kind === "reject_once") ??
        p.options.find((o) => o.kind === "reject_always");
    // Allowed once each time, so leaving the mode asks again from the next request on.
    if (this.bypass && once)
      return { outcome: { outcome: "selected" as const, optionId: once.optionId } };
    if (!once)
      return deny
        ? { outcome: { outcome: "selected" as const, optionId: deny.optionId } }
        : { outcome: { outcome: "cancelled" as const } };
    try {
      const response = object(
        await this.onInput(
          "item/commandExecution/requestApproval",
          {
            threadId: this.threadId,
            turnId: this.turnId,
            reason: p.toolCall.title ?? "Allow agent tool?",
            command: JSON.stringify(p.toolCall.rawInput ?? p.toolCall.content),
            actions: [
              ...p.options.map((option) => ({
                id: option.optionId,
                label:
                  option.name ||
                  (option.kind === "allow_once"
                    ? "Allow once"
                    : option.kind === "allow_always"
                      ? "Always allow"
                      : option.kind === "reject_always"
                        ? "Always reject"
                        : "Decline"),
                decision: option.kind.startsWith("allow") ? "accept" : "decline",
              })),
              { id: "concors:cancel", label: "Cancel turn", decision: "cancel" },
            ],
          },
          randomUUID(),
        ),
      );
      const selected = p.options.find((option) => option.optionId === response["actionId"]);
      const allowed = response["decision"] === "accept" && !this.closed;
      if (this.interrupted || response["decision"] === "cancel")
        return { outcome: { outcome: "cancelled" as const } };
      if (
        selected &&
        (selected.kind.startsWith("allow") ? allowed : response["decision"] === "decline")
      )
        return { outcome: { outcome: "selected" as const, optionId: selected.optionId } };
      return allowed
        ? { outcome: { outcome: "selected" as const, optionId: once.optionId } }
        : deny
          ? { outcome: { outcome: "selected" as const, optionId: deny.optionId } }
          : { outcome: { outcome: "cancelled" as const } };
    } catch {
      return { outcome: { outcome: "cancelled" as const } };
    }
  }
  private state(raw: unknown) {
    const state = object(raw),
      modes = object(state["modes"] ?? {}),
      models = object(state["models"] ?? {});
    if (modes["availableModes"])
      this.controls.modes = array(modes["availableModes"])
        .map(object)
        .map((m) => ({
          id: string(m["id"]),
          label: string(m["name"]),
          description: string(m["description"]),
        }));
    if (modes["currentModeId"]) this.agentMode = string(modes["currentModeId"]);
    if (models["availableModels"])
      this.models = array(models["availableModels"])
        .map(object)
        .map((m) => ({ id: string(m["modelId"]), label: string(m["name"]) }));
    if (models["currentModelId"]) this.currentModel = string(models["currentModelId"]);
    if (state["configOptions"])
      this.configOptions = state["configOptions"] as SessionConfigOption[];
    for (const c of this.configOptions) {
      if (c.category === "model" && c.type === "select") {
        this.models = choices(c);
        this.currentModel = c.currentValue;
      }
      if (c.category === "mode" && c.type === "select") {
        this.controls.modes = choices(c);
        this.agentMode = c.currentValue;
      }
    }
    this.controls.features = this.configOptions
      .filter((c) => !["model", "mode", "thought_level"].includes(c.category ?? ""))
      .map((c) => ({
        id: c.id,
        label: c.name,
        description: c.description ?? undefined,
        value: c.currentValue,
        ...(c.type === "select" ? { options: choices(c) } : {}),
      }));
    const effort = this.configOptions.find((c) => c.category === "thought_level");
    if (this.currentModel)
      this.modelEfforts.set(this.currentModel, {
        efforts: effort
          ? effort.type === "boolean"
            ? ["off", "on"]
            : choices(effort).map((o) => o.id)
          : [],
        defaultEffort: effort
          ? effort.type === "boolean"
            ? effort.currentValue
              ? "on"
              : "off"
            : effort.currentValue
          : null,
      });
    if (this.models.length)
      this.emit("session/models/updated", {
        models: modelCatalog(
          this.models.map((m) => ({
            ...m,
            ...(this.modelEfforts.get(m.id) ?? { efforts: [], defaultEffort: null }),
            supportsImages: this.capabilities.promptCapabilities?.image === true,
          })),
        ),
      });
    if (this.currentModel) this.emit("session/model/updated", { model: this.currentModel });
    this.showModes();
    this.controlsChanged();
  }
  private get offersBypass() {
    return this.antigravity;
  }
  private get bypassBase() {
    return BYPASS_BASES.find((id) => this.controls.modes.some((m) => m.id === id));
  }
  /** The agent's modes, with Concors's bypass after them where it is offered. */
  private showModes() {
    const modes = this.controls.modes.filter((m) => m.id !== BYPASS_MODE.id);
    this.controls.modes = this.offersBypass && this.bypassBase ? [...modes, BYPASS_MODE] : modes;
    const mode = this.bypass ? BYPASS_MODE.id : this.agentMode;
    if (mode) this.controls.currentMode = mode;
  }
  private commands(commands: unknown[]) {
    this.commandsReceived = true;
    this.commandsReady?.();
    this.controls.commands = commands
      .map(object)
      .filter((c) => c["name"])
      .map((c) => ({
        name: string(c["name"]).replace(/^\//, ""),
        description: string(c["description"]),
        argumentHint: string(object(c["input"] ?? {})["hint"]),
        kind: c["kind"] === "skill" ? "skill" : "command",
      }));
    this.controls.compact = this.controls.commands.some((c) => c.name === "compact");
    this.controlsChanged();
  }
  private update({ sessionId, update }: SessionNotification) {
    if (this.threadId && sessionId !== this.threadId) return;
    if (update.sessionUpdate === "available_commands_update") {
      this.commands(update.availableCommands);
      return;
    }
    if (update.sessionUpdate === "config_option_update") {
      this.state({ configOptions: update.configOptions });
      return;
    }
    if (update.sessionUpdate === "current_mode_update") {
      this.agentMode = update.currentModeId;
      this.showModes();
      this.controlsChanged();
      return;
    }
    if ((!this.turnId && !this.loading) || this.interrupted) return;
    const previousUpdate = this.lastUpdate;
    this.lastUpdate = update.sessionUpdate;
    if (this.loading && update.sessionUpdate === "user_message_chunk") {
      if (previousUpdate !== "user_message_chunk") {
        this.turnIndex++;
        this.resetText();
        this.history.push({
          id: `acp:${this.threadId}:${this.turnIndex}`,
          status: "completed",
          items: [{ id: this.identity("user", 0), type: "userMessage", content: [] }],
        });
      }
      const user = this.history.at(-1)?.items[0];
      if (user) (user["content"] as unknown[]).push(update.content);
      return;
    }
    const emit = (item: Record<string, unknown>, done = true) => {
      if (this.loading) {
        const turn = this.history.at(-1);
        if (!turn) return;
        const index = turn.items.findIndex((i) => i["id"] === item["id"]);
        const saved = {
          ...item,
          ...(item["status"] === "inProgress" ? { status: "interrupted" } : {}),
        };
        if (index < 0) turn.items.push(saved);
        else turn.items[index] = saved;
      } else this.item(item, done);
    };
    if (update.sessionUpdate === "agent_message_chunk" && update.content.type === "text") {
      if (update.content.text.trim()) this.replied = true;
      this.responseId ||= this.identity("message", ++this.messageIndex);
      this.responseText += update.content.text;
      emit({ id: this.responseId, type: "agentMessage", text: this.responseText }, false);
    }
    if (update.sessionUpdate === "agent_thought_chunk" && update.content.type === "text") {
      this.thoughtId ||= this.identity("thought", ++this.thoughtIndex);
      this.thoughtText += update.content.text;
      emit({ id: this.thoughtId, type: "reasoning", summary: [this.thoughtText] }, false);
    }
    if (update.sessionUpdate === "tool_call" || update.sessionUpdate === "tool_call_update") {
      this.replied = true;
      this.responseId = "";
      this.responseText = "";
      const tool = { ...this.tools.get(update.toolCallId), ...object(update) };
      this.tools.set(update.toolCallId, tool);
      if (this.subAgentUpdate(update.toolCallId, tool, emit)) return;
      const content = array(tool["content"]).map(object),
        done = tool["status"] === "completed" || tool["status"] === "failed";
      const diffs = content.filter((c) => c["type"] === "diff");
      const output =
        content
          .map((c) =>
            c["type"] === "terminal"
              ? (this.terminals.get(string(c["terminalId"]))?.output ?? "")
              : c["type"] === "content"
                ? string(object(c["content"])["text"])
                : "",
          )
          .filter(Boolean)
          .join("\n") || (typeof tool["rawOutput"] === "string" ? tool["rawOutput"] : "");
      emit(
        {
          id: update.toolCallId,
          type: diffs.length
            ? "fileChange"
            : tool["kind"] === "execute"
              ? "commandExecution"
              : tool["kind"] === "read"
                ? "fileRead"
                : tool["kind"] === "search"
                  ? "search"
                  : "mcpToolCall",
          tool: string(tool["title"]) || string(tool["kind"]),
          command: string(object(tool["rawInput"] ?? {})["command"]) || string(tool["title"]),
          aggregatedOutput: output,
          output,
          path: string(
            object(tool["rawInput"] ?? {})["path"] ??
              object(array(tool["locations"])[0] ?? {})["path"],
          ),
          query: string(object(tool["rawInput"] ?? {})["query"] ?? tool["title"]),
          arguments: tool["rawInput"],
          result: tool["rawOutput"] ?? content,
          ...(diffs.length
            ? {
                changes: diffs.map((d) => ({
                  path: d["path"],
                  diff:
                    string(d["oldText"])
                      .split("\n")
                      .map((line) => "-" + line)
                      .join("\n") +
                    "\n" +
                    string(d["newText"])
                      .split("\n")
                      .map((line) => "+" + line)
                      .join("\n"),
                })),
              }
            : {}),
          status: done ? tool["status"] : "inProgress",
        },
        done,
      );
    }
    if (update.sessionUpdate === "plan")
      emit(
        {
          id: this.identity("plan", 0),
          type: "plan",
          status: this.loading ? "completed" : "inProgress",
          steps: update.entries.map((e) => ({ step: e.content, status: e.status })),
        },
        this.loading,
      );
    if (update.sessionUpdate === "usage_update") {
      const usage = object(update);
      if (typeof usage["used"] === "number") {
        this.controls.contextUsage = true;
        this.usage(usage["used"], typeof usage["size"] === "number" ? usage["size"] : null);
      }
    }
  }
  async request(method: string, raw: unknown = {}) {
    const connection = this.connection,
      p = object(raw);
    if (!connection || this.closed)
      throw new Error("Agent is disconnected. Reopen this session to reconnect.");
    if (method === "session/list") {
      if (!this.capabilities.loadSession || !this.capabilities.sessionCapabilities?.list)
        throw new Error("This provider does not support listing and resuming saved sessions.");
      const response = await connection.listSessions({
        cwd: this.cwd,
        cursor: string(p["cursor"]) || undefined,
      });
      return {
        nextCursor: response.nextCursor ?? null,
        sessions: array(object(response)["sessions"])
          .slice(0, 100)
          .map(object)
          .map((s) => ({
            id: string(s["sessionId"]),
            title: string(s["title"]).slice(0, 4000) || "Agent session",
            directory: string(s["cwd"]),
            updatedAt: string(s["updatedAt"]) || new Date().toISOString(),
          })),
      };
    }
    if (method === "session/fork") {
      const response = await connection.unstable_forkSession({
        sessionId: this.threadId,
        cwd: this.cwd,
        mcpServers: this.mcpServers(),
      });
      return { thread: { id: response.sessionId, turns: [] } };
    }
    if (method === "session/controls") return this.controls;
    if (method === "mcp/status" && this.controls.mcpStatus) {
      const passed = this.mcpServers().map((server) => server.name);
      const own = (await this.ownServers()).filter((server) => !passed.includes(server.name));
      return {
        servers: [
          ...passed.map((name) => ({ name, status: "configured" })),
          ...own.map(({ name, enabled }) => ({
            name,
            status: !enabled
              ? "disabled"
              : this.ownServersAtStart.has(name)
                ? "configured"
                : "reload",
          })),
        ],
      };
    }
    if (method === "collaborationMode/list") return { data: [] };
    if (method === "model/list") {
      const effort = this.configOptions.find((c) => c.category === "thought_level");
      const thinking = () => {
        const e = this.configOptions.find((c) => c.category === "thought_level");
        return {
          efforts: e ? (e.type === "boolean" ? ["off", "on"] : choices(e).map((o) => o.id)) : [],
          defaultEffort: e
            ? e.type === "boolean"
              ? e.currentValue
                ? "on"
                : "off"
              : e.currentValue
            : null,
        };
      };
      if (this.currentModel) this.modelEfforts.set(this.currentModel, thinking());
      const modelOption = this.configOptions.find((c) => c.category === "model");
      // Kimi and Antigravity report the efforts of the session's current model only, so each
      // other model is chosen once to learn its own; otherwise a chat on any model but the one
      // the agent started on had no effort to pick.
      const perModel = this.config.id === "acp-kimi" || this.antigravity;
      if (perModel && modelOption && effort && !this.turnId) {
        const original = this.currentModel;
        try {
          for (const m of this.models)
            if (!this.modelEfforts.has(m.id)) {
              try {
                this.state(
                  await connection.setSessionConfigOption({
                    sessionId: this.threadId,
                    configId: modelOption.id,
                    value: m.id,
                  }),
                );
                this.modelEfforts.set(m.id, thinking());
              } catch (error) {
                // A model this account cannot use refuses to be chosen; it is listed without
                // efforts. Kimi's errors stay the model list's, as before.
                if (!this.antigravity) throw error;
                this.modelEfforts.set(m.id, { efforts: [], defaultEffort: null });
              }
            }
        } finally {
          if (original && this.currentModel !== original)
            this.state(
              await connection.setSessionConfigOption({
                sessionId: this.threadId,
                configId: modelOption.id,
                value: original,
              }),
            );
        }
      }
      return modelCatalog(
        this.models.map((m) => ({
          ...m,
          ...(this.modelEfforts.get(m.id) ?? { efforts: [], defaultEffort: null }),
          supportsImages: this.capabilities.promptCapabilities?.image === true,
        })),
      );
    }
    if (method === "thread/start" || method === "thread/resume") {
      this.loading = method === "thread/resume";
      this.history = [];
      this.turnIndex = 0;
      this.lastUpdate = "";
      this.resetText();
      this.interrupted = false;
      const args = { cwd: this.cwd, mcpServers: this.mcpServers() };
      if (this.controls.mcpStatus)
        this.ownServersAtStart = new Set(
          (await this.ownServers()).filter((s) => s.enabled).map((s) => s.name),
        );
      try {
        if (this.loading) {
          if (!this.capabilities.loadSession)
            throw new Error(
              `${this.config.label} cannot resume sessions through ACP. Start a new session.`,
            );
          this.threadId = string(p["threadId"]);
          this.state(await connection.loadSession({ ...args, sessionId: this.threadId }));
        } else {
          const response = await connection.newSession(args);
          this.threadId = response.sessionId;
          this.state(response);
          await this.switchMode(connection, await this.startingMode());
        }
      } catch (error) {
        // The SDK rejects with the bare JSON-RPC error object, not an Error instance.
        if (typeof error === "object" && error !== null && "code" in error && error.code === -32000)
          throw new Error(
            this.antigravity
              ? `${this.config.label} requires authentication. Connect your Google account, or run \`agy acp --login\` once on this machine.`
              : `${this.config.label} requires authentication. Sign in with its CLI on this machine.`,
            { cause: error },
          );
        throw error;
      } finally {
        this.loading = false;
      }
      // agy's replay runs consecutive user messages together, as after a prompt that got no
      // reply (an interrupted one, or Gemini's empty answers), and it marks no boundary between
      // them, so it can count fewer turns than were shown. Numbered from that count, the next
      // replies took the IDs of earlier ones and replaced them far up the chat, and nothing new
      // appeared. The chat says how far it got; new turns continue after that.
      this.turnIndex = Math.max(this.turnIndex, Number(p["turnFloor"]) || 0);
      this.checkBilling();
      if (
        ["acp-cursor", "acp-kiro", "acp-trae"].includes(this.config.id) &&
        !this.commandsReceived
      ) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          await new Promise<void>((resolve) => {
            this.commandsReady = resolve;
            timer = setTimeout(resolve, 10000);
          });
        } finally {
          if (timer) clearTimeout(timer);
          this.commandsReady = undefined;
        }
      }
      return {
        thread: {
          id: this.threadId,
          turns: this.history,
        },
        ...(this.currentModel ? { model: this.currentModel } : {}),
      };
    }
    if (method === "turn/interrupt") {
      this.interrupted = true;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const acknowledged = await Promise.race([
          (async () => {
            await connection.cancel({ sessionId: this.threadId });
            await this.activePrompt;
            return true;
          })(),
          new Promise<false>((resolve) => {
            timer = setTimeout(() => resolve(false), 5000);
          }),
        ]);
        this.finish();
        // Retire an unresponsive stream before another prompt can receive its late frames.
        if (!acknowledged) {
          this.disconnected();
          await this.close();
        }
      } finally {
        if (timer) clearTimeout(timer);
      }
      return {};
    }
    if (method === "session/steer") {
      if (!this.controls.steer || !this.turnId || p["turnId"] !== this.turnId)
        throw new Error("Steering is only available during an active turn.");
      const prompt = await this.promptBlocks(p);
      // The steered prompt continues the turn, but agy saves it as a turn of its own, which a
      // replay lists separately: number it as agy will, under the same turn, and start new
      // message items for it. Tools keep their state, as a running one finishes under it.
      this.flushText();
      this.turnIndex++;
      this.emit("turn/nativeIdentity", { nativeTurnId: `acp:${this.threadId}:${this.turnIndex}` });
      this.send(connection, prompt);
      return {};
    }
    if (method !== "turn/start" && method !== "command/execute")
      throw new Error(`Unsupported ACP operation: ${method}`);
    if (method === "command/execute") {
      if (!this.controls.commands.some((c) => c.name === p["name"]))
        throw new Error("This agent has not advertised that command");
      p["input"] = [
        { type: "text", text: `/${string(p["name"])}${p["args"] ? ` ${string(p["args"])}` : ""}` },
      ];
    }
    const writeConfig = async (c: SessionConfigOption, value: string | boolean) => {
      this.state(
        await connection.setSessionConfigOption({
          sessionId: this.threadId,
          configId: c.id,
          ...(typeof value === "boolean" ? { type: "boolean", value } : { value }),
        }),
      );
    };
    const model = string(p["model"]);
    if (model && model !== this.currentModel) {
      const option = this.configOptions.find((c) => c.category === "model");
      if (option) await writeConfig(option, model);
      else {
        await connection.unstable_setSessionModel({ sessionId: this.threadId, modelId: model });
        this.currentModel = model;
      }
    }
    const requested = string(p["nativeMode"]);
    if (requested)
      this.bypass =
        requested === BYPASS_MODE.id && this.controls.modes.some((m) => m.id === BYPASS_MODE.id);
    const mode = this.bypass
      ? (this.bypassBase ?? "")
      : requested === BYPASS_MODE.id
        ? ""
        : requested;
    await this.switchMode(connection, mode);
    this.showModes();
    const effort = this.configOptions.find((c) => c.category === "thought_level");
    if (effort && p["effort"] && p["effort"] !== effort.currentValue)
      await writeConfig(
        effort,
        effort.type === "boolean" ? p["effort"] === "on" : string(p["effort"]),
      );
    for (const [id, value] of Object.entries(object(p["features"] ?? {}))) {
      const c = this.configOptions.find((o) => o.id === id);
      if (c && c.currentValue !== value) await writeConfig(c, value as string | boolean);
    }
    const prompt = await this.promptBlocks(p);
    this.resetText();
    this.replied = method !== "turn/start";
    this.turnIndex++;
    const result = this.begin(),
      turnId = this.turnId;
    this.emit("turn/nativeIdentity", { nativeTurnId: `acp:${this.threadId}:${this.turnIndex}` });
    this.send(connection, prompt, turnId);
    return result;
  }
  private async switchMode(connection: ClientSideConnection, mode: string | undefined) {
    if (!mode || mode === this.agentMode) return;
    const option = this.configOptions.find((c) => c.category === "mode");
    if (option)
      this.state(
        await connection.setSessionConfigOption({
          sessionId: this.threadId,
          configId: option.id,
          value: mode,
        }),
      );
    else {
      await connection.setSessionMode({ sessionId: this.threadId, modeId: mode });
      this.agentMode = mode;
    }
  }
  /**
   * The mode agy's own app starts a session in, which its ACP server does not apply: the Agent Mode
   * saved in /config (an empty one is Default), else Auto where it is offered.
   */
  private async startingMode(): Promise<string | undefined> {
    if (!this.antigravity || !this.geminiHome) return undefined;
    let saved: unknown;
    try {
      const settings = await readFile(
        join(this.geminiHome, "antigravity-cli", "settings.json"),
        "utf8",
      );
      saved = object(JSON.parse(settings))["agentMode"];
    } catch {
      // No settings saved yet: agy's own default applies.
    }
    const mode = typeof saved === "string" ? saved || "default" : "auto";
    return this.controls.modes.some((m) => m.id === mode && m.id !== BYPASS_MODE.id)
      ? mode
      : undefined;
  }
  /** Sends a prompt; the turn ends with the last one sent, not with one a steer superseded. */
  private send(connection: ClientSideConnection, prompt: ContentBlock[], turnId = this.turnId) {
    const count = ++this.promptCount;
    const current = () => turnId === this.turnId && count === this.promptCount;
    this.activePrompt = connection
      .prompt({ sessionId: this.threadId, prompt })
      .then((response) => {
        if (!current()) return;
        if (response.stopReason === "cancelled") this.interrupted = true;
        this.flushText();
        this.finish(this.interrupted ? undefined : this.silence(response.stopReason));
      })
      .catch((error: Error) => {
        if (current()) this.finish(error.message);
        // agy's process for this session exited (as when it runs out of memory): the session is
        // gone from this connection, and every later prompt would fail with "Session not found".
        // Ending this agent lets the chat's next prompt resume the session in a fresh one.
        if (/exited unexpectedly|Session not found/i.test(String(error.message)))
          this.fail(new Error(error.message));
      });
  }
  /**
   * Why a turn ended short of the reply it was asked for. The model can decline, run out of output
   * or send back nothing at all (as Gemini sometimes does); the turn otherwise ends in silence,
   * which looks like the chat hanging.
   */
  private silence(stop: StopReason): string | undefined {
    const name = this.config.label;
    if (stop === "refusal")
      return `${name}'s model declined to answer. Rephrase the message, or try another model.`;
    if (stop === "max_tokens")
      return `${name} stopped because the reply reached the model's output limit. Send "continue" to carry on.`;
    if (stop === "max_turn_requests")
      return `${name} stopped because this turn reached its limit of model requests. Send "continue" to carry on.`;
    if (!this.replied)
      return `${name}'s model sent back an empty reply. This is usually temporary on the model's side: send the message again, or switch model.`;
    return undefined;
  }
  /** Completes the message and thought being written, so what follows starts new ones. */
  private flushText() {
    if (this.responseId)
      this.item({ id: this.responseId, type: "agentMessage", text: this.responseText });
    if (this.thoughtId)
      this.item({ id: this.thoughtId, type: "reasoning", summary: [this.thoughtText] });
    this.responseId = this.responseText = this.thoughtId = this.thoughtText = "";
    this.messageIndex = this.thoughtIndex = 0;
  }
  private async promptBlocks(p: Record<string, unknown>): Promise<ContentBlock[]> {
    const prompt: ContentBlock[] = [];
    const instruction =
      this.antigravity &&
      p["proposalInstruction"] &&
      this.mcpServers().some((server) => server.name === "concors-next-steps")
        ? p["proposalInstruction"]
        : undefined;
    for (const input of withProposalInstruction(p["input"], instruction).map(object)) {
      if (input["type"] === "text") prompt.push({ type: "text", text: string(input["text"]) });
      if (input["type"] === "localImage") {
        if (!this.capabilities.promptCapabilities?.image) {
          prompt.push({
            type: "text",
            text: `Image available on this machine at: ${string(input["path"])}`,
          });
          continue;
        }
        const bytes = await readFile(string(input["path"]));
        prompt.push({
          type: "image",
          data: bytes.toString("base64"),
          mimeType:
            bytes[0] === 0x89
              ? "image/png"
              : bytes[0] === 0xff
                ? "image/jpeg"
                : bytes[0] === 0x47
                  ? "image/gif"
                  : "image/webp",
        });
      }
    }
    return prompt;
  }
  async close() {
    this.closed = true;
    for (const entry of this.terminals.values()) killTree(entry.child);
    const child = this.child;
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    const exit = new Promise<void>((done) => child.once("close", () => done()));
    killTree(child);
    const timer = setTimeout(() => killTree(child, "SIGKILL"), 2000);
    try {
      await exit;
    } finally {
      clearTimeout(timer);
    }
  }
}
