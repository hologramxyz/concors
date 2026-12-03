import type { ChildProcessWithoutNullStreams } from "node:child_process";
import type { AgentPlanUsage } from "@concors/protocol";
import { object } from "../providers/contract.ts";
import { readCodexPlanUsage } from "../usage/codex-usage.ts";
import { AGENT_INSTRUCTIONS } from "../instructions.ts";
import { killTree } from "../../host/kill-tree.ts";
import { z } from "zod";
import { codexMcp } from "../providers/mcp.ts";
import type { McpServer } from "@concors/protocol";
import { AgentControlsSchema, MAX_AGENT_MODELS } from "@concors/protocol";
import { CODEX_LOCKDOWN_APPROVAL, codexLockdownThreadConfig } from "../providers/lockdown.ts";
import { teammateProfile } from "./teammate-permissions.ts";

const Frame = z.object({
  id: z.union([z.string(), z.number()]).optional(),
  method: z.string().optional(),
  params: z.unknown().optional(),
  result: z.unknown().optional(),
  error: z.object({ code: z.number().optional(), message: z.string() }).passthrough().optional(),
});
type RequestHandler = (
  method: string,
  params: unknown,
  requestId: string | number,
) => Promise<unknown>;
interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

/** Codex's newline-delimited JSON-RPC transport, following Paseo's app-server separation.
 * Owns only transport lifetime. Session persistence and UI decisions belong to the caller.
 */
/**
 * The largest line Codex may send. An image Codex generates arrives whole, as base64, in one
 * item frame, and a thread read repeats it for every image in the history; 2 MiB ended the whole
 * connection on the first picture. What the daemon writes to Codex stays at 2 MiB.
 */
const MAX_READ_FRAME = 64 * 1024 * 1024;

export class CodexAppServer {
  private mcp: McpServer[];
  /**
   * A bot answering a direct message: every thread and turn is read-only, offline and asks
   * nobody, whatever the chat's settings say (providers/lockdown.ts has the home it runs from).
   */
  readonly #lockdown: boolean;
  /**
   * Runs on a teammate's own login, started with the profiles that hide secret files
   * (teammate-permissions.ts `teammateCodexArgs`): a turn sent by someone below Admin runs in one.
   * Unset on the owner's runtime, whose turns are left as they were.
   */
  readonly #teammate: boolean;
  readonly #child: ChildProcessWithoutNullStreams;
  readonly #pending = new Map<number, Pending>();
  readonly #notifications = new Set<(method: string, params: unknown) => void>();
  readonly #requestHandler: RequestHandler | undefined;
  readonly #failures = new Set<(error: Error) => void>();
  #nextId = 0;
  /** The unfinished line so far, as the chunks it arrived in, and its size in bytes. */
  #partial: string[] = [];
  #partialBytes = 0;
  #stderr = "";
  #failure: Error | null = null;
  #ready = false;
  #autoReviewAvailable = false;
  #connecting: Promise<void> | null = null;
  #closing: Promise<void> | null = null;
  #exit: Promise<void>;
  #resolveExit: () => void = () => undefined;
  #incomingRequests = 0;
  #compactions = new Map<string, { id: string; turnId: string; completed: boolean }>();

  constructor(
    child: ChildProcessWithoutNullStreams,
    onRequest?: RequestHandler,
    mcp: McpServer[] = [],
    options: { lockdown?: boolean; teammate?: boolean } = {},
  ) {
    this.#child = child;
    this.mcp = mcp;
    this.#lockdown = !!options.lockdown;
    this.#teammate = !options.lockdown && !!options.teammate;
    this.#requestHandler = onRequest;
    this.#exit = new Promise((resolve) => {
      this.#resolveExit = resolve;
    });
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (data: string) => this.read(data));
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (data: string) => {
      this.#stderr = (this.#stderr + data).slice(-4096);
    });
    child.stdin.on("error", (error: Error) => this.fail(error));
    child.on("error", (error: Error) => this.fail(error));
    child.on("close", (code, signal) => {
      this.fail(
        new Error(`Codex app server exited (${signal ?? code ?? "unknown"}). ${this.#stderr}`),
      );
      this.#resolveExit();
    });
  }
  onFailure(listener: (error: Error) => void): void {
    this.#failures.add(listener);
  }
  initialize(): Promise<void> {
    this.#connecting ??= (async () => {
      const response = await this.rpc("initialize", {
        clientInfo: { name: "concors", title: "Concors", version: "0.1.0" },
        capabilities: { experimentalApi: true },
      });
      const hello = z.object({ userAgent: z.string() }).safeParse(response);
      const version = hello.success ? /\/(\d+)\.(\d+)\.(\d+)/.exec(hello.data.userAgent) : null;
      this.#autoReviewAvailable =
        !!version && (Number(version[1]) > 0 || Number(version[2]) >= 115);
      this.write({ method: "initialized", params: {} });
      this.#ready = true;
    })();
    return this.#connecting;
  }
  onNotification(listener: (method: string, params: unknown) => void): () => void {
    this.#notifications.add(listener);
    return () => {
      this.#notifications.delete(listener);
    };
  }
  /** Account-wide, so it answers whether or not a thread is running. */
  async planUsage(): Promise<AgentPlanUsage> {
    const response = object(
      await this.request("account/rateLimits/read", { excludeResetCreditDetails: true }, 10000),
    );
    return readCodexPlanUsage(response["rateLimits"]);
  }

  request(method: string, params: unknown = {}, timeoutMs = 30000): Promise<unknown> {
    if (!this.#ready) return Promise.reject(new Error("Initialize the Codex app server first"));
    // A locked-down thread or turn names no sandbox: naming one would replace the permission
    // profile its home sets, which reads nothing outside its folder (providers/lockdown.ts).
    if (this.#lockdown && ["thread/start", "thread/resume", "session/fork"].includes(method)) {
      const { sandbox: _sandbox, ...rest } = params as Record<string, unknown>;
      params = rest;
    }
    if (method === "turn/start") {
      // Below Admin, a turn on a teammate's login runs with secret files hidden from its commands.
      const { secretGuard, ...rest } = params as Record<string, unknown>;
      params =
        secretGuard === true && this.#teammate
          ? (({ sandboxPolicy, ...turn }) => ({
              ...turn,
              permissions: teammateProfile(sandboxPolicy),
            }))(rest)
          : rest;
    }
    if (method === "turn/start" && this.#lockdown) {
      const { sandboxPolicy: _sandboxPolicy, ...rest } = params as Record<string, unknown>;
      params = {
        ...rest,
        approvalPolicy: CODEX_LOCKDOWN_APPROVAL,
        approvalsReviewer: "user",
      };
    }
    if (["thread/start", "thread/resume", "session/fork"].includes(method))
      params = {
        ...(params as Record<string, unknown>),
        developerInstructions: AGENT_INSTRUCTIONS,
        ...(this.mcp.length || this.#lockdown
          ? {
              config: {
                ...(this.#lockdown ? codexLockdownThreadConfig() : {}),
                ...(this.mcp.length ? { mcp_servers: codexMcp(this.mcp) } : {}),
              },
            }
          : {}),
        ...(this.#lockdown
          ? { approvalPolicy: CODEX_LOCKDOWN_APPROVAL, approvalsReviewer: "user" }
          : {}),
      };
    if (method === "mcp/status")
      return this.rpc("mcpServerStatus/list", { limit: 100 }).then((raw) => ({
        servers: z
          .object({
            data: z.array(z.object({ name: z.string(), authStatus: z.string().optional() })),
          })
          .parse(raw)
          .data.map((s) => ({ name: s.name, status: s.authStatus ?? "configured" })),
      }));
    if (method === "session/child-history")
      return this.rpc("thread/read", {
        threadId: (params as { childId: string }).childId,
        includeTurns: true,
      });
    if (method === "model/list") return this.models();
    if (method === "session/folders")
      // Without a cwd, Codex lists its threads in every folder.
      return this.rpc("thread/list", { limit: 100, archived: false }).then((raw) => ({
        folders: z
          .object({ data: z.array(z.object({ cwd: z.string(), updatedAt: z.number() })) })
          .parse(raw)
          .data.map((thread) => ({
            directory: thread.cwd,
            updatedAt: new Date(thread.updatedAt * 1000).toISOString(),
          })),
      }));
    if (method === "session/list")
      return this.rpc("thread/list", {
        cwd: (params as { cwd: string }).cwd,
        limit: 100,
        archived: false,
        cursor: (params as { cursor?: string }).cursor,
      }).then((raw) => {
        const response = z
          .object({
            data: z.array(
              z.object({
                id: z.string(),
                preview: z.string().default(""),
                cwd: z.string(),
                updatedAt: z.number(),
              }),
            ),
            nextCursor: z.string().nullable().optional(),
          })
          .parse(raw);
        return {
          sessions: response.data.map((s) => ({
            id: s.id,
            title: s.preview.slice(0, 150),
            directory: s.cwd,
            updatedAt: new Date(s.updatedAt * 1000).toISOString(),
          })),
          nextCursor: response.nextCursor ?? null,
        };
      });
    if (method === "session/fork") {
      const { before, ...fork } = params as { before?: { numTurns: number } };
      return this.rpc("thread/fork", fork).then(async (raw) => {
        if (!before) return raw;
        const threadId = z.object({ thread: z.object({ id: z.string() }) }).parse(raw).thread.id;
        await this.rpc("thread/rollback", { threadId, numTurns: before.numTurns });
        return raw;
      });
    }
    if (method === "session/rewind") {
      const p = params as { threadId: string; numTurns: number };
      return this.rpc("thread/rollback", { threadId: p.threadId, numTurns: p.numTurns });
    }
    if (method === "session/steer") {
      const p = params as { threadId: string; turnId: string; text: string; input?: unknown[] };
      // turn/steer takes the same input items as turn/start, so images arrive as they would there.
      return this.rpc("turn/steer", {
        threadId: p.threadId,
        expectedTurnId: p.turnId,
        input: p.input ?? [{ type: "text", text: p.text }],
      });
    }
    if (method === "session/controls")
      return Promise.resolve(
        AgentControlsSchema.parse({
          compact: true,
          contextUsage: true,
          history: true,
          childHistory: true,
          importSessions: true,
          fork: true,
          forkFromTurn: true,
          rewind: ["conversation"],
          steer: true,
          steerAttachments: true,
          mcp: true,
          mcpStatus: true,
          commands: [{ name: "compact", description: "Summarize earlier context in this session" }],
        }),
      );
    if (method === "command/execute") {
      const command = z
        .object({ threadId: z.string(), name: z.literal("compact"), args: z.string().default("") })
        .parse(params);
      if (command.args)
        return Promise.reject(
          new Error("Codex compaction does not accept additional instructions."),
        );
      return this.compact(command.threadId);
    }
    if (
      method === "turn/start" &&
      !this.#autoReviewAvailable &&
      z.object({ approvalsReviewer: z.literal("auto_review") }).safeParse(params).success
    )
      return Promise.reject(
        new Error(
          "Auto-review requires Codex 0.115.0 or newer. Update Codex on this machine or choose Default permissions.",
        ),
      );
    return this.rpc(method, params, timeoutMs);
  }
  private async models(): Promise<unknown> {
    const data: unknown[] = [];
    const cursors = new Set<string>();
    let cursor: string | null = null;
    do {
      const page = z
        .object({
          data: z.array(z.unknown()),
          nextCursor: z.string().nullable().optional(),
        })
        .parse(
          await this.rpc("model/list", {
            limit: Math.min(100, MAX_AGENT_MODELS - data.length),
            includeHidden: false,
            ...(cursor ? { cursor } : {}),
          }),
        );
      data.push(...page.data);
      if (data.length > MAX_AGENT_MODELS)
        throw new Error(`Codex reported more than ${MAX_AGENT_MODELS} models`);
      cursor = page.nextCursor ?? null;
      if (cursor && data.length >= MAX_AGENT_MODELS)
        throw new Error(`Codex reported more than ${MAX_AGENT_MODELS} models`);
      if (cursor && cursors.has(cursor)) throw new Error("Codex repeated a model catalog cursor");
      if (cursor) cursors.add(cursor);
    } while (cursor);
    return { data, nextCursor: null };
  }
  private compact(threadId: string): Promise<unknown> {
    // Native compaction starts a real Codex turn. Wait for its identity rather
    // than creating a second synthetic turn or treating /compact as a prompt.
    return new Promise((resolve, reject) => {
      const cleanup = () => {
        clearTimeout(timer);
        this.#notifications.delete(notified);
        this.#failures.delete(failed);
      };
      const failed = (error: Error) => {
        cleanup();
        reject(error);
      };
      const notified = (method: string, raw: unknown) => {
        const result = z
          .object({ threadId: z.string(), turn: z.object({ id: z.string(), status: z.string() }) })
          .safeParse(raw);
        if (method === "turn/started" && result.success && result.data.threadId === threadId) {
          cleanup();
          resolve({ turn: result.data.turn });
        }
      };
      const timer = setTimeout(
        () =>
          failed(new Error("Codex compaction did not report a turn. Reconnect before retrying.")),
        30000,
      );
      this.#notifications.add(notified);
      this.#failures.add(failed);
      void this.rpc("thread/compact/start", { threadId }).catch(failed);
    });
  }
  private rpc(method: string, params: unknown, timeoutMs = 30000): Promise<unknown> {
    if (this.#failure) return Promise.reject(this.#failure);
    if (this.#pending.size >= 64)
      return Promise.reject(new Error("Too many pending Codex requests"));
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0)
      return Promise.reject(new Error("Invalid request timeout"));
    return new Promise((resolve, reject) => {
      const id = ++this.#nextId;
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        reject(
          new Error(
            `Codex ${method} timed out; outcome is unknown. Requests are not retried automatically.`,
          ),
        );
      }, timeoutMs);
      this.#pending.set(id, { resolve, reject, timer });
      try {
        this.write({ id, method, params });
      } catch (error) {
        clearTimeout(timer);
        this.#pending.delete(id);
        reject(error);
      }
    });
  }
  private write(value: unknown): void {
    if (this.#failure) throw this.#failure;
    const frame = JSON.stringify(value) + "\n";
    if (
      Buffer.byteLength(frame) > 2 * 1024 * 1024 ||
      this.#child.stdin.writableLength > 2 * 1024 * 1024
    )
      throw new Error("Codex transport write limit exceeded");
    this.#child.stdin.write(frame);
  }
  private read(chunk: string): void {
    if (this.#failure) return;
    // Only the new chunk is searched and measured, so a multi-megabyte frame (a generated image)
    // costs time in proportion to its size rather than to its size squared.
    let start = 0;
    let boundary: number;
    while ((boundary = chunk.indexOf("\n", start)) >= 0) {
      const tail = chunk.slice(start, boundary);
      const bytes = this.#partialBytes + Buffer.byteLength(tail);
      const line = this.#partial.length ? this.#partial.join("") + tail : tail;
      this.#partial = [];
      this.#partialBytes = 0;
      start = boundary + 1;
      if (bytes > MAX_READ_FRAME) {
        this.fail(new Error("Codex frame exceeds 64 MiB"));
        return;
      }
      if (!line.trim()) continue;
      try {
        this.receive(Frame.parse(JSON.parse(line)));
      } catch {
        this.fail(new Error("Invalid Codex app-server frame"));
        return;
      }
    }
    const rest = chunk.slice(start);
    if (!rest) return;
    this.#partial.push(rest);
    this.#partialBytes += Buffer.byteLength(rest);
    if (this.#partialBytes > MAX_READ_FRAME) this.fail(new Error("Codex frame exceeds 64 MiB"));
  }
  private receive(frame: z.infer<typeof Frame>): void {
    if (frame.method) {
      if (frame.id !== undefined) {
        if (this.#incomingRequests >= 16) {
          this.fail(new Error("Too many Codex input requests"));
          return;
        }
        this.#incomingRequests++;
        const method = frame.method;
        const requestId = frame.id;
        // Unknown approval/input requests are errors, never implicit approvals.
        void Promise.resolve()
          .then(() => {
            if (!this.#requestHandler)
              throw new Error(`Unsupported Codex request: ${frame.method}`);
            return this.#requestHandler(method, frame.params, requestId);
          })
          .then(
            (result) => {
              if (!this.#failure) {
                const value =
                  result && typeof result === "object" ? (result as Record<string, unknown>) : {};
                const nativeResult = method.endsWith("/requestUserInput")
                  ? { answers: value["answers"] ?? {} }
                  : method.endsWith("/requestApproval")
                    ? { decision: value["decision"] }
                    : result;
                this.write({ id: frame.id, result: nativeResult });
              }
            },
            (error: unknown) => {
              if (!this.#failure)
                this.write({
                  id: frame.id,
                  error: {
                    code: -32601,
                    message: error instanceof Error ? error.message : "Input request failed",
                  },
                });
            },
          )
          .catch((error: unknown) =>
            this.fail(error instanceof Error ? error : new Error("Codex response failed")),
          )
          .finally(() => {
            this.#incomingRequests--;
          });
      } else {
        const p = z.record(z.string(), z.unknown()).parse(frame.params ?? {});
        const item = z
          .object({ id: z.string(), type: z.string() })
          .passthrough()
          .safeParse(p["item"]);
        const threadId = String(p["threadId"] ?? "");
        if (frame.method === "turn/started") this.#compactions.delete(threadId);
        let compaction = this.#compactions.get(threadId);
        if (item.success && item.data.type === "contextCompaction") {
          if (compaction?.id !== item.data.id) {
            compaction = { id: item.data.id, turnId: String(p["turnId"] ?? ""), completed: false };
            this.#compactions.set(threadId, compaction);
          }
          if (frame.method === "item/completed") {
            if (compaction.completed) return;
            compaction.completed = true;
          }
        }
        if (frame.method === "thread/compacted") {
          if (compaction?.completed) return;
          const turnId = String(p["turnId"] ?? compaction?.turnId ?? "");
          compaction = { id: compaction?.id ?? `compact:${turnId}`, turnId, completed: true };
          this.#compactions.set(threadId, compaction);
          for (const listener of this.#notifications)
            listener("item/completed", {
              ...p,
              turnId,
              item: { id: compaction.id, type: "contextCompaction", status: "completed" },
            });
          return;
        }
        for (const listener of this.#notifications) listener(frame.method, frame.params);
      }
      return;
    }
    if (frame.id === undefined || (!("result" in frame) && !frame.error))
      throw new Error("Invalid response");
    const pending = typeof frame.id === "number" ? this.#pending.get(frame.id) : undefined;
    if (!pending) return; // A response can arrive after its caller timed out.
    this.#pending.delete(Number(frame.id));
    clearTimeout(pending.timer);
    if (frame.error) pending.reject(new Error(frame.error.message));
    else pending.resolve(frame.result);
  }
  private fail(error: Error): void {
    if (this.#failure) return;
    this.#failure = error;
    this.#ready = false;
    for (const pending of this.#pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.#pending.clear();
    this.#partial = [];
    this.#partialBytes = 0;
    for (const listener of this.#failures) listener(error);
    this.#failures.clear();
    if (this.#child.exitCode === null && !this.#child.killed) killTree(this.#child);
  }
  close(): Promise<void> {
    this.#closing ??= (async () => {
      this.fail(new Error("Codex connection closed"));
      this.#child.stdin.end();
      const timer = setTimeout(() => {
        killTree(this.#child, "SIGKILL");
      }, 2000);
      try {
        await this.#exit;
      } finally {
        clearTimeout(timer);
        this.#notifications.clear();
      }
    })();
    return this.#closing;
  }
}
