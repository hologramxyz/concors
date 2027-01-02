import { setTimeout as pause } from "node:timers/promises";
import { agentProviderName, type AgentProviderId } from "@concors/protocol";
import type { AgentPlanUsage } from "@concors/protocol";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { AgentProvider, AgentProviderFactory } from "../manager.ts";

/** The command a fixture asks to run: one short, one long enough to wrap, any other a stand-in. */
const approvalCommand = (text: string) =>
  text === "Please approve the test command" ||
  text === "Please approve the test command EXPLAIN-PICK"
    ? "pnpm test"
    : text === "Please approve the long command"
      ? 'cd "/tmp/concors-fixture/star-catcher" && for i in $(seq 1 60); do if [ -s haiku.txt ]; then echo READY; exit 0; fi; sleep 10; done; echo TIMEOUT'
      : "echo test";

/**
 * A tool request as Claude Code sends one: the tool's input as the command, the tool as the
 * reason. The haiku prompts ask to write a file or to edit one, the described command to run its
 * shell tool with a description and a timeout; any other asks to run a command as Codex does.
 */
const fileRequest = (text: string, cwd: string) => {
  const file_path = `${cwd}/haiku.txt`;
  const input =
    text === "Please approve the haiku write"
      ? {
          file_path,
          content: "Maple leaves let go\ndrifting on the cooling wind\ndusk arrives sooner\n",
        }
      : text === "Please approve the haiku edit"
        ? { file_path, old_string: "dusk arrives sooner", new_string: "night arrives sooner" }
        : null;
  if (text === "Please approve the described command")
    return {
      reason: "Bash",
      command: JSON.stringify({
        command: "pnpm test",
        description: "Run the test suite",
        timeout: 120000,
      }),
    };
  if (!input) return null;
  return { reason: "content" in input ? "Write" : "Edit", command: JSON.stringify(input) };
};

/** Deterministic provider used only by integration tests and the acceptance-test server. */
export class TestAgentProvider implements AgentProvider {
  static turns = 0;
  /** Like Codex, takes attachments mid-turn; a test turns it off for agents that cannot. */
  static steerAttachments = true;
  /** Per provider id, the folders `session/folders` reports, as a CLI's own history would. */
  static recentFolders: Record<string, { directory: string; updatedAt: string }[]> = {};
  /**
   * Servers configured outside Concors (as \`claude mcp add\` does). Read when the fixture starts,
   * as a CLI reads its configuration, so a running one does not see servers added later.
   */
  static addedMcpServers: string[] = [];
  private readonly addedMcpServers = [...TestAgentProvider.addedMcpServers];
  readonly listeners = new Set<(method: string, params: unknown) => void>();
  readonly onRequest: Parameters<AgentProviderFactory>[1];
  readonly requests: { method: string; params: unknown }[] = [];
  threadId = "fixture-thread";
  cwd = process.cwd();
  turnId = "";
  closed = false;
  private childReads = 0;
  private mcpSignedIn = false;
  private reviewTurn: string | undefined;
  readonly provider: AgentProviderId;
  private readonly tools?: Parameters<AgentProviderFactory>[3] | undefined;
  constructor(
    onRequest: Parameters<AgentProviderFactory>[1],
    provider: AgentProviderId = "codex",
    tools?: Parameters<AgentProviderFactory>[3],
  ) {
    this.provider = provider;
    this.tools = tools;
    this.onRequest = onRequest;
  }
  async initialize(): Promise<void> {
    /* No handshake needed for this test fixture. */
  }
  onNotification(listener: (method: string, params: unknown) => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  onFailure(): void {
    /* Failures are modeled as turn events in this fixture. */
  }
  emit(method: string, params: Record<string, unknown>) {
    if (!this.closed)
      for (const listener of this.listeners)
        listener(method, { threadId: this.threadId, turnId: this.turnId, ...params });
  }
  private async supervisorControl(operation: Record<string, unknown>) {
    const url = this.tools?.env?.CONCORS_CONTROL_URL;
    const token = this.tools?.env?.CONCORS_CONTROL_TOKEN;
    if (!url || !token) throw new Error("Fixture Supervisor tools unavailable");
    const response = await fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ operation }),
    });
    if (!response.ok) throw new Error("Fixture Supervisor control failed");
    return response.json();
  }
  private async checkBoard(turnId: string) {
    const url = this.tools?.env?.CONCORS_SCHEDULE_URL?.replace(/\/schedules$/, "/mcp");
    if (!url) throw new Error("Missing fixture MCP");
    const response = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + this.tools?.env?.CONCORS_SCHEDULE_TOKEN,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "concors_kanban",
          arguments: { action: "create", title: "Check onboarding", stage: "working" },
        },
      }),
    });
    if (!response.ok || !(await response.text()).includes("Check onboarding"))
      throw new Error("Board update failed");
    this.reply(turnId, "Added the onboarding check.");
  }
  private async makeWebhook(turnId: string) {
    const url = this.tools?.env?.CONCORS_SCHEDULE_URL?.replace(/\/schedules$/, "/webhooks");
    const token = this.tools?.env?.CONCORS_SCHEDULE_TOKEN;
    if (!url || !token) throw new Error("Fixture webhook tools unavailable");
    const response = await fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create", name: "ChatGPT inbound", prompt: "Act on it." }),
    });
    if (!response.ok) throw new Error("Fixture webhook creation failed");
    this.reply(
      turnId,
      "Your webhook is ready. In Concors, open Webhooks and get its URL and secret there.",
    );
  }
  async request(method: string, params: unknown = {}): Promise<unknown> {
    this.requests.push({ method, params });
    if (method === "session/controls")
      return {
        ...(this.provider === "claude"
          ? {
              modes: [
                { id: "default", label: "Always ask" },
                { id: "bypassPermissions", label: "Bypass permissions" },
              ],
              currentMode: "default",
            }
          : {}),
        // As the harnesses report it: a Claude Max sign-in, Codex on an OpenAI API key, and
        // nothing said by the others.
        billing:
          this.provider === "claude"
            ? { kind: "subscription", plan: "Max", source: null }
            : this.provider === "codex"
              ? { kind: "api", plan: null, source: "OpenAI API key" }
              : null,
        importSessions: true,
        fork: true,
        forkFromTurn: true,
        rewind: ["conversation"],
        steer: true,
        steerAttachments: TestAgentProvider.steerAttachments,
        mcpStatus: true,
        mcpSignIn: true,
        compact: true,
        childHistory: true,
        commands: [
          { name: "compact", description: "Summarize earlier context" },
          { name: "review", description: "Review a change", argumentHint: "<target>" },
        ],
      };
    // Statuses as Claude Code reports them: Concors's own tools connect, a server needs sign-in.
    // A server whose sign-in page returns to the machine, as an OAuth MCP server's does.
    if (method === "mcp/authenticate")
      return { url: "https://example.com/oauth/github", callback: true };
    if (method === "mcp/oauthCallback") {
      const url = new URL((params as { callbackUrl: string }).callbackUrl);
      if (url.searchParams.get("code") !== "fixture-code") throw new Error("Invalid sign-in code");
      this.mcpSignedIn = true;
      return {};
    }
    if (method === "mcp/reconnect") return {};
    if (method === "mcp/status")
      return {
        servers: [
          { name: "concors-schedules", status: "connected" },
          { name: "github", status: this.mcpSignedIn ? "connected" : "needs-auth" },
          ...this.addedMcpServers.map((name) => ({ name, status: "connected" })),
        ],
      };
    if (method === "session/child-history") {
      // The sub-agent's conversation grows between reads, as a running one does.
      const reads = ++this.childReads;
      const items: Record<string, unknown>[] = [
        {
          id: "child-prompt",
          type: "userMessage",
          content: [{ type: "text", text: "Check the test coverage" }],
        },
        {
          id: "child-read",
          type: "commandExecution",
          command: "rg --files tests",
          status: "completed",
          aggregatedOutput: "tests/app.test.ts",
        },
        {
          id: "child-plan",
          type: "plan",
          steps: [
            { step: "List the tests", status: "completed" },
            { step: "Measure coverage", status: "in_progress" },
          ],
        },
      ];
      if (reads > 1)
        items.push({ id: "child-reply", type: "agentMessage", text: "Coverage is **82%**." });
      return {
        thread: {
          id: (params as { childId?: string }).childId,
          turns: [{ id: "child-turn", status: "inProgress", items }],
        },
      };
    }
    if (method === "command/execute") {
      // Mirrors a native compaction: a turn whose only item is the compaction's running/result.
      this.turnId = `turn-${++TestAgentProvider.turns}`;
      const item = { id: `compact-${this.turnId}`, type: "contextCompaction" };
      this.emit("turn/started", { turn: { id: this.turnId, status: "inProgress", items: [] } });
      this.emit("item/started", { item: { ...item, status: "inProgress" } });
      setTimeout(() => {
        this.emit("item/completed", { item: { ...item, status: "completed" } });
        this.finish();
      }, 150);
      return { turn: { id: this.turnId, status: "inProgress", items: [] } };
    }
    // Folders a test says this CLI was used in; see the fixture daemon's /e2e/recent-folders.
    if (method === "session/folders")
      return { folders: TestAgentProvider.recentFolders[this.provider] ?? [] };
    if (method === "session/list") {
      const offset = Number((params as { cursor?: string }).cursor ?? 0);
      return {
        sessions: Array.from({ length: 125 }, (_, index) => ({
          id: index ? `external-thread-${index + 1}` : "external-thread",
          title: index ? `Older CLI session ${index + 1}` : "CLI session",
          directory: this.cwd,
          updatedAt: new Date(Date.UTC(2026, 8, 12) - index * 60_000).toISOString(),
        })).slice(offset, offset + 100),
        nextCursor: offset + 100 < 125 ? String(offset + 100) : null,
      };
    }
    if (method === "session/fork") return { thread: { id: "forked-thread", turns: [] } };
    if (method === "session/rewind" || method === "session/steer") return {};
    if (method === "collaborationMode/list")
      return { data: this.provider === "codex" ? [{ mode: "plan" }, { mode: "default" }] : [] };
    if (method === "model/list")
      return {
        data: [
          {
            model: this.provider === "codex" ? "fixture" : `fixture-${this.provider}`,
            displayName:
              this.provider === "codex" ? "Fixture model" : `Fixture ${this.provider} model`,
            serviceTiers: [
              {
                id: "fast",
                name: "Fast",
                description: "Faster responses; additional usage may apply.",
              },
            ],
            supportedReasoningEfforts: [{ reasoningEffort: "low" }, { reasoningEffort: "high" }],
            defaultReasoningEffort: "high",
          },
        ],
      };
    const input = params as Record<string, unknown>;
    if (method === "thread/resume" && typeof input["threadId"] === "string")
      this.threadId = input["threadId"];
    // A folder named for it starts slowly, as a real CLI does while it signs in and loads tools.
    if (method === "thread/start" && this.cwd.includes("concors-slow-start"))
      await new Promise((resolve) => setTimeout(resolve, 3000));
    if (method === "thread/start" || method === "thread/resume")
      return {
        thread: {
          id: this.threadId,
          turns:
            this.threadId === "external-thread-77"
              ? // A long session, for checking that resuming opens at its latest messages.
                Array.from({ length: 80 }, (_, index) => ({
                  id: `long-turn-${index + 1}`,
                  status: "completed",
                  items: [
                    {
                      id: `long-user-${index + 1}`,
                      type: "userMessage",
                      content: [{ type: "text", text: `Long session prompt ${index + 1}` }],
                    },
                    {
                      id: `long-assistant-${index + 1}`,
                      type: "agentMessage",
                      text: `Long session response ${index + 1}\n\n${"A paragraph of history. ".repeat(40)}`,
                    },
                  ],
                }))
              : this.threadId.startsWith("external-thread")
                ? [
                    {
                      id: "native-turn",
                      status: "completed",
                      items: [
                        {
                          id: "native-user",
                          type: "userMessage",
                          content: [{ type: "text", text: "Saved CLI prompt" }],
                        },
                        {
                          id: "native-assistant",
                          type: "agentMessage",
                          text: "Saved CLI response",
                        },
                      ],
                    },
                  ]
                : [],
        },
        model: this.provider === "codex" ? "fixture" : `fixture-${this.provider}`,
      };
    if (method === "turn/interrupt") {
      this.reviewTurn = undefined;
      this.finish("interrupted");
      return {};
    }
    if (method !== "turn/start") throw new Error(`Unexpected method: ${method}`);
    this.turnId = `turn-${++TestAgentProvider.turns}`;
    this.emit("turn/started", { turn: { id: this.turnId, status: "inProgress", items: [] } });
    const prompt = (input["input"] as { text: string }[])[0]?.text ?? "";
    const proposal =
      typeof input["proposalInstruction"] === "string" ? input["proposalInstruction"] : "";
    const text = prompt.replace(/^<concors-tools>[\s\S]*?<\/concors-tools>\n\n/, "");
    if (text.includes("NEXT-STEPS-DEMO")) {
      const turnId = this.turnId;
      void this.proposeNextSteps(proposal, {
        title: "Checkout palette review",
        oneLiner: "Verify that the blue button meets the contrast requirement.",
        summary:
          "**Both palettes use the same layout.** Test the primary action.\n\nprintf '%s\\n' \\\n  'Checkout ready'",
      })
        .then(() =>
          this.reply(
            turnId,
            "The sample checkout mockup is ready for review. The two palettes use the same layout.\n\n" +
              "printf '%s\\n' \\\n  'Checkout ready'",
          ),
        )
        .catch(() => this.finish("failed", turnId));
      return { turn: { id: turnId, status: "inProgress", items: [] } };
    }
    if (text === "Review the workspace and recommend what to do next") {
      const turnId = this.turnId;
      this.reviewTurn = turnId;
      void this.reviewWorkspace(turnId).catch(() => this.finish("failed", turnId));
      return { turn: { id: turnId, status: "inProgress", items: [] } };
    }
    if (
      this.tools?.env?.CONCORS_CONTROL_URL &&
      text === "Check the game and the release notes. Tell me when anything needs my approval."
    ) {
      const turnId = this.turnId;
      void this.supervisorDelegationFixture(turnId).catch(() => this.finish("failed", turnId));
      return { turn: { id: turnId, status: "inProgress", items: [] } };
    }
    if (text === "Record an onboarding check on the team board.") {
      const turnId = this.turnId;
      void this.checkBoard(turnId).catch(() => this.finish("failed", turnId));
      return { turn: { id: turnId, status: "inProgress", items: [] } };
    }
    if (this.tools?.env?.CONCORS_SCHEDULE_URL && text.startsWith("Make me a webhook")) {
      // As an agent asked for one would: through its Concors tools, for its own chat.
      const turnId = this.turnId;
      void this.makeWebhook(turnId).catch(() => this.finish("failed", turnId));
      return { turn: { id: turnId, status: "inProgress", items: [] } };
    }
    if (this.tools?.env?.CONCORS_CONTROL_URL && text === "Send the approval samples") {
      const turnId = this.turnId;
      void this.supervisorApprovalSamples(turnId).catch(() => this.finish("failed", turnId));
      return { turn: { id: turnId, status: "inProgress", items: [] } };
    }
    if (this.tools?.env?.CONCORS_CONTROL_URL && text === "Send the explained approval") {
      const turnId = this.turnId;
      void this.supervisorExplainedApproval(turnId).catch(() => this.finish("failed", turnId));
      return { turn: { id: turnId, status: "inProgress", items: [] } };
    }
    if (this.tools?.env?.CONCORS_CONTROL_URL && text === "primitive-control-run") {
      const turnId = this.turnId;
      void this.supervisorControlRun(turnId).catch(() => this.finish("failed", turnId));
      return { turn: { id: turnId, status: "inProgress", items: [] } };
    }
    if (text.startsWith("release-checklist")) {
      const turnId = this.turnId;
      void this.releaseChecklist(turnId, text.includes("without Linux")).catch(() =>
        this.finish("failed", turnId),
      );
      return { turn: { id: turnId, status: "inProgress", items: [] } };
    }
    if (text.startsWith("Try that again")) {
      // Long enough to be stopped.
      const turnId = this.turnId;
      setTimeout(() => this.reply(turnId, "The nightly build passes again."), 4000);
      return { turn: { id: turnId, status: "inProgress", items: [] } };
    }
    if (text === "signed-out") {
      const turnId = this.turnId;
      setTimeout(
        () =>
          this.emit("turn/completed", {
            turn: {
              id: turnId,
              status: "failed",
              items: [],
              error: { message: "Not logged in. Please run codex login." },
            },
          }),
        1500,
      );
      return { turn: { id: turnId, status: "inProgress", items: [] } };
    }
    if (text === "primitive-usage-limit") {
      // The account ran out: how Codex fails a turn when the plan's limit is reached.
      const turnId = this.turnId;
      setTimeout(
        () =>
          this.emit("turn/completed", {
            turn: {
              id: turnId,
              status: "failed",
              items: [],
              error: {
                message: "You've hit your usage limit.",
                codexErrorInfo: "usageLimitExceeded",
              },
            },
          }),
        50,
      );
      return { turn: { id: this.turnId, status: "inProgress", items: [] } };
    }
    if (text === "primitive-usage-limit-codex-resets") {
      // As Codex runs out: the failed turn names no reset, and the rate limits show the full window.
      const turnId = this.turnId;
      this.exhaustedUntil = Date.now() + 10_000;
      setTimeout(
        () =>
          this.emit("turn/completed", {
            turn: {
              id: turnId,
              status: "failed",
              items: [],
              error: {
                message: "You've hit your usage limit.",
                codexErrorInfo: "usageLimitExceeded",
              },
            },
          }),
        50,
      );
      return { turn: { id: this.turnId, status: "inProgress", items: [] } };
    }
    if (text === "primitive-usage-limit-resets") {
      // As Claude runs out: it names the reset as it happens, says so, and the turn fails.
      const turnId = this.turnId;
      this.emit("account/limitReached", {
        resetsAt: new Date(Date.now() + 10_000).toISOString(),
      });
      setTimeout(() => {
        this.emit("item/completed", {
          turnId,
          item: {
            id: `limit-${turnId}`,
            type: "agentMessage",
            text: "You've hit your 5-hour limit",
          },
        });
        this.emit("turn/completed", {
          turn: {
            id: turnId,
            status: "failed",
            items: [],
            error: { message: "Usage limit reached" },
          },
        });
      }, 50);
      return { turn: { id: this.turnId, status: "inProgress", items: [] } };
    }
    if (text === "primitive-long-question") {
      // A question and a list of choices both taller than a short phone screen.
      void this.onRequest(
        "item/tool/requestUserInput",
        {
          threadId: this.threadId,
          turnId: this.turnId,
          questions: [
            {
              id: "validation",
              header: "Release",
              question: Array(6)
                .fill(
                  "Which validation should run before we release? Consider the behavior in light and dark mode, on narrow displays, and when switching projects.",
                )
                .join(" "),
              multiSelect: true,
              options: Array.from({ length: 14 }, (_, index) => ({
                label: `Validation ${index + 1}`,
                description: "Run it before the release",
              })),
            },
          ],
        },
        "primitive-long-question",
      )
        .then(() => this.finish())
        .catch(() => undefined);
    } else if (text === "primitive-form") {
      void this.onRequest(
        "item/tool/requestUserInput",
        {
          threadId: this.threadId,
          turnId: this.turnId,
          questions: [
            {
              id: "checks",
              header: "Checks",
              question: "Which checks should run?",
              multiSelect: true,
              allowOther: true,
              options: [
                { label: "Unit tests", description: "Run the focused suite" },
                { label: "Type check", description: "Verify types" },
              ],
            },
            {
              id: "notes",
              header: "Notes",
              question: "Additional notes",
              required: false,
              multiline: true,
              defaultValue: "Keep the public API stable.",
              options: [],
            },
          ],
        },
        "primitive-form",
      )
        .then(() => this.finish())
        .catch(() => undefined);
    } else if (text === "primitive-plan") {
      void this.onRequest(
        "item/commandExecution/requestApproval",
        {
          threadId: this.threadId,
          turnId: this.turnId,
          approvalKind: "plan",
          plan: "## Implementation plan\n\nAdd regression coverage before changing the handler.",
          actions: [
            { id: "implement", label: "Approve plan", decision: "accept" },
            { id: "reject", label: "Request changes", decision: "decline" },
            { id: "cancel", label: "Cancel turn", decision: "cancel" },
          ],
        },
        "primitive-plan",
      )
        .then(() => this.finish())
        .catch(() => undefined);
    } else if (text === "primitive-tool-run") {
      // What Claude Code reports when Supervisor polls its chats: one tool, called back to back.
      const call = (id: string, tool: string, args: unknown) =>
        this.emit("item/completed", {
          item: {
            id: `${id}-${this.turnId}`,
            type: "mcpToolCall",
            status: "completed",
            tool,
            arguments: args,
            result: "ok",
          },
        });
      call("tool-search", "ToolSearch", { query: "select:concors_control" });
      for (const kind of ["workspaces", "sessions", "status"])
        call(`control-${kind}`, "mcp__concors-supervisor__concors_control", {
          operation: { kind },
        });
      this.finish();
    } else if (text === "primitive-read") {
      this.emit("item/completed", {
        item: {
          id: `read-${this.turnId}`,
          type: "fileRead",
          path: "src/app.ts",
          output: "export const previewWorks = true;",
        },
      });
      this.finish();
    } else if (text === "primitive-rich-reply") {
      // A reply with what a finished fix usually holds: an edit, code, a table and its pull request.
      this.emit("item/completed", {
        item: {
          id: `edit-${this.turnId}`,
          type: "fileChange",
          changes: [
            {
              path: "src/money.ts",
              diff: "-return round(cents) + tax;\n+return round(cents + tax);",
            },
            { path: "src/money.test.ts", diff: "+test('rounds once', () => {});\n+// after tax" },
          ],
        },
      });
      this.reply(
        this.turnId,
        [
          "The total was rounded **before** tax was added.",
          "",
          "```ts",
          "export function orderTotal(cents: number, rate: number) {",
          "  return formatMoney(Math.round(cents + cents * rate)); // rounds once, after tax, so no order loses a cent",
          "}",
          "```",
          "",
          "| Order | Before | After |",
          "| :-- | --: | --: |",
          "| #1042 | $19.98 | $19.99 |",
          "| #1057 | $7.48 | $7.49 |",
          "",
          "Opened [Round order totals once](https://github.com/hologramxyz/concors/pull/512) with the fix.",
        ].join("\n"),
      );
    } else if (text === "primitive-empty-reply") {
      // A reply that says nothing, as Claude gives one to a message that asked for none.
      this.reply(this.turnId, "No response requested.");
    } else if (text === "primitive-activity-recovery") {
      const turnId = this.turnId;
      const shell = (id: string, command: string) => ({
        id: `${id}-${turnId}`,
        type: "commandExecution",
        cwd: this.cwd,
        command,
      });
      this.emit("item/completed", {
        item: { ...shell("before", "git status --short"), status: "completed", exitCode: 0 },
      });
      this.emit("item/completed", {
        item: {
          ...shell("failed", "pnpm test"),
          aggregatedOutput: "Error: fixture could not load\nTests: 1 failed",
          status: "failed",
          exitCode: 103,
        },
      });
      this.emit("item/completed", {
        item: {
          id: `progress-${turnId}`,
          type: "agentMessage",
          text: "I found the issue and will retry the command.",
        },
      });
      this.emit("item/completed", {
        item: { ...shell("after", "git diff --stat"), status: "completed", exitCode: 0 },
      });
      const retry = shell("retry", "pnpm test --run");
      this.emit("item/started", { item: { ...retry, status: "inProgress" } });
      void this.onRequest(
        "item/commandExecution/requestApproval",
        { threadId: this.threadId, turnId, itemId: retry.id, command: retry.command },
        "activity-retry-approval",
      )
        .then(() => {
          this.emit("item/completed", {
            item: { ...retry, status: "completed", exitCode: 0, aggregatedOutput: "Tests passed" },
          });
          this.reply(turnId, "The retry passed.");
        })
        .catch(() => undefined);
    } else if (text === "primitive-failed-command") {
      // A command that exits non-zero with an error line, as a failed test run reports one.
      this.emit("item/completed", {
        item: {
          id: `failed-${this.turnId}`,
          type: "commandExecution",
          command: "pnpm --filter @concors/desktop test src/agents/step-groups.test.ts",
          cwd: this.cwd,
          aggregatedOutput:
            "FAIL src/agents/step-groups.test.ts\nError: expected 'Ran a command' to be 'Ran pnpm test'\nTests  1 failed | 35 passed (36)",
          exitCode: 1,
          status: "failed",
        },
      });
      this.reply(this.turnId, "The step-groups test failed; I will look at it.");
    } else if (text.includes("approve")) {
      // "limit-reached" has the account run out while the turn waits, as Claude reports it.
      if (text.includes("limit-reached")) this.emit("account/limitReached", { resetsAt: null });
      const file = fileRequest(text, this.cwd);
      if (!file)
        this.emit("item/started", {
          item: {
            id: `tool-${this.turnId}`,
            type: "commandExecution",
            command: approvalCommand(text),
            status: "inProgress",
          },
        });
      void this.onRequest(
        "item/commandExecution/requestApproval",
        {
          threadId: this.threadId,
          turnId: this.turnId,
          itemId: `tool-${this.turnId}`,
          ...(file ?? { command: approvalCommand(text) }),
          // A command runs in a folder, which the long one's details say.
          ...(text === "Please approve the long command" ? { cwd: this.cwd } : {}),
        },
        "approval-1",
      )
        .then((result) => {
          this.emit("item/completed", {
            item: {
              id: `tool-${this.turnId}`,
              type: "commandExecution",
              command: "echo test",
              aggregatedOutput: JSON.stringify(result),
              status: "completed",
            },
          });
          if (text.includes("Verify release notes") && text.includes("Done when Version matches")) {
            // A tool acknowledgement alone is not evidence for a planning step.
            if (
              typeof result === "object" &&
              result &&
              "decision" in result &&
              result.decision === "accept"
            )
              this.reply(this.turnId, "The release note version matches the package version.");
            else this.finish();
          } else if (text === "Please approve the test command") {
            this.reply(this.turnId, "The fixture test suite finished. All checks passed.");
          } else this.finish();
        })
        .catch(() => undefined);
    } else if (text === "primitive-open-question") {
      // A question with no choices: the person types the answer.
      void this.onRequest(
        "item/tool/requestUserInput",
        {
          threadId: this.threadId,
          turnId: this.turnId,
          itemId: "open-question",
          questions: [
            { id: "name", header: "Name", question: "What should the release be called?" },
          ],
        },
        "open-question-1",
      )
        .then(() => this.finish())
        .catch(() => undefined);
    } else if (text.includes("question")) {
      const checkout = text.includes("EXPLAIN-CHECKOUT");
      const checkoutSummary =
        "The checkout mockup is ready for review. The two palette options use the same layout so the color choice is easier to compare.\n\n" +
        "Blue makes the primary action easier to pick out. The neutral palette keeps the focus on the order summary, but the button is less distinct.\n\n" +
        "The attached mockup is for this checkout review. Compare both versions before choosing the palette.";
      if (text.includes("CHECKOUT-HISTORY"))
        for (let index = 0; index < 80; index++)
          this.emit("item/completed", {
            item: {
              id: `checkout-check-${this.turnId}-${index}`,
              type: "commandExecution",
              command: "echo check",
              status: "completed",
            },
          });
      if (checkout)
        this.emit("item/completed", {
          item: { id: `checkout-${this.turnId}`, type: "agentMessage", text: checkoutSummary },
        });
      void this.onRequest(
        "item/tool/requestUserInput",
        {
          threadId: this.threadId,
          turnId: this.turnId,
          itemId: "question",
          questions: [
            {
              id: "color",
              header: "Color",
              question: "Which color?",
              options: [
                { label: "Blue", description: "Use blue" },
                ...(checkout ? [{ label: "Neutral", description: "Use a neutral palette" }] : []),
              ],
            },
          ],
        },
        "question-1",
      )
        .then(async () => {
          if (checkout) {
            const turnId = this.turnId;
            await this.proposeNextSteps(proposal);
            this.reply(turnId, checkoutSummary);
          } else this.finish();
        })
        .catch(() => {
          if (checkout) this.finish("failed");
        });
    } else if (text.includes("fail")) {
      // "fail after 250 steps" leaves its prompt further back than a chat loads by itself.
      const steps = Number(/after (\d+) steps/.exec(text)?.[1] ?? 0);
      for (let step = 1; step <= steps; step++)
        this.emit("item/completed", {
          item: {
            id: `step-${step}-${this.turnId}`,
            type: "commandExecution",
            command: `pnpm test --shard ${step}/${steps}`,
            cwd: this.cwd,
            status: "completed",
            exitCode: 0,
          },
        });
      this.finish("failed");
    } else if (text.includes("long-summary")) {
      // One long opening sentence, which Overview keeps whole and clamps at two lines.
      this.reply(
        this.turnId,
        "Reviewed the release notes for 2.4, fixed three broken links, tightened the upgrade section and flagged the pricing table, which still lists last year's plans and needs a decision from you.",
      );
    } else if (text.includes("whole-live")) {
      // A harness that hands over its whole reply in one piece while the turn is still running.
      const turnId = this.turnId;
      const reply = Array.from(
        { length: text.includes("whole-live-long") ? 30 : 6 },
        (_, i) =>
          `${turnId} part ${i + 1}: reviewed the release notes, fixed the broken links and tightened the upgrade section so it reads in one pass.`,
      ).join("\n\n");
      const hand = () => {
        this.emit("item/started", {
          item: { id: `message-${turnId}`, type: "agentMessage", text: "" },
        });
        this.emit("item/agentMessage/delta", { itemId: `message-${turnId}`, delta: reply });
        setTimeout(() => this.reply(turnId, reply), text.includes("whole-live-quick") ? 150 : 1500);
      };
      // "whole-live-worked" works for a second first, as an agent does before it writes; the
      // others hand the reply over the moment the turn starts.
      if (text.includes("whole-live-worked")) setTimeout(hand, 1000);
      else hand();
    } else if (text.includes("haiku") || text.includes("long-reply")) {
      // A final reply over several lines, as Supervisor's notice of a finished chat quotes it.
      const haiku = "Maple leaves let go\ndrifting on the cooling wind\ndusk arrives sooner";
      const steps = Array.from({ length: 10 }, (_, i) => `${i + 1}. Checked step ${i + 1}.`);
      this.reply(
        this.turnId,
        text.includes("haiku")
          ? `I saved this haiku to \`haiku.txt\`:\n\n${haiku}`
          : `Release notes reviewed:\n\n${steps.join("\n")}\n\nAll ten steps pass.`,
      );
    } else {
      if (text.includes("background")) {
        // A sub-agent left working in the background, as Claude Code runs them: the turn that
        // started it ends first, and it keeps reporting into that turn until it is done.
        const turnId = this.turnId;
        const row = (activity: Record<string, unknown>[], message: string | null) => ({
          id: `background-${turnId}`,
          type: "collabAgentToolCall",
          tool: "Agent",
          agentType: "Explore",
          prompt: "Check the test coverage",
          background: true,
          receiverThreadIds: ["child-thread"],
          agentsStates: { "child-thread": { status: message ? "completed" : "running", message } },
          activity,
        });
        this.emit("item/started", { item: row([], null) });
        setTimeout(() => {
          this.emit("item/started", {
            turnId,
            item: row(
              [{ id: "step", title: "Bash", text: "pnpm test --coverage", status: "running" }],
              null,
            ),
          });
        }, 1500);
        setTimeout(
          () => {
            this.emit("item/completed", {
              turnId,
              item: row(
                [{ id: "step", title: "Bash", text: "pnpm test --coverage", status: "completed" }],
                "Coverage is 82%.",
              ),
            });
          },
          text === "background pinned controls" ? 7000 : 3500,
        );
      }
      if (text.includes("siblings")) {
        // One call that starts two sub-agents: the first ends (or fails) while the second works on.
        const first = text.includes("error")
          ? { status: "failed", message: "No access to the repository." }
          : text.includes("stopped")
            ? { status: "interrupted", message: null }
            : { status: "completed", message: "Coverage is 82%." };
        const row = (one: { status: string; message: string | null }) => ({
          id: "siblings",
          type: "collabAgentToolCall",
          tool: "wait",
          receiverThreadIds: ["first-thread", "second-thread"],
          agentsStates: {
            "first-thread": one,
            "second-thread": { status: "running", message: null },
          },
          prompt: "Check coverage and lint",
        });
        this.emit("item/started", { item: row({ status: "running", message: null }) });
        setTimeout(() => this.emit("item/started", { item: row(first) }), 1500);
        // "siblings-end": the second then finishes, and the call and its turn with it.
        if (text.includes("siblings-end"))
          setTimeout(() => {
            this.emit("item/completed", {
              item: {
                ...row(first),
                agentsStates: {
                  "first-thread": first,
                  "second-thread": { status: "completed", message: "Lint passed." },
                },
              },
            });
            this.finish();
          }, 3500);
      }
      if (text.includes("spawn-wait")) {
        // As Codex runs two sub-agents: a spawn call that never hears how they ended, then a wait
        // that does, and then the turn ends.
        const call = (id: string, tool: string, done: boolean) => ({
          id,
          type: "collabAgentToolCall",
          tool,
          receiverThreadIds: ["alpha-thread", "beta-thread"],
          agentsStates: {
            "alpha-thread": done
              ? { status: "completed", message: "Alpha approved." }
              : { status: "running", message: null },
            "beta-thread": done
              ? { status: "completed", message: "Beta approved." }
              : { status: "running", message: null },
          },
          prompt: tool === "wait" ? "Wait for the reviewers" : "Start the reviewers",
          // A step stays on the call that was the latest when it was taken.
          activity: [
            tool === "wait"
              ? {
                  id: "late",
                  title: "Bash",
                  text: "pnpm lint",
                  status: done ? "completed" : "running",
                }
              : { id: "early", title: "Read", text: "README.md", status: "completed" },
          ].map((step) => ({ ...step, childId: "alpha-thread" })),
        });
        this.emit("item/completed", { item: call("spawn", "spawnAgent", false) });
        this.emit("item/started", { item: call("wait", "wait", false) });
        setTimeout(
          () => {
            this.emit("item/completed", { item: call("wait", "wait", true) });
            this.finish();
          },
          text.includes("steps") ? 5000 : 1500,
        );
      }
      if (text.includes("quoted-prompt")) {
        this.emit("item/completed", {
          item: {
            id: `quoted-${this.turnId}`,
            type: "agentMessage",
            text: [
              "Here's the prompt:",
              "",
              "---",
              "",
              "> Put the site live at [the domain](https://example.com).",
              '::browser-complete{title="Checked development app startup"}',
              "> Then check that it responds.",
              ">",
              "> **Part 1: Railway**",
              ">",
              "> 1. Open the project.",
              '>    ::browser-complete{title="Checked project"}',
              "> 2. Click **+ New**.",
              ">",
              "> > A note inside the prompt.",
              '> > ::browser-complete{title="Checked prompt"}',
              "",
              "That's all.",
            ].join("\n"),
          },
        });
      }
      if (text.includes("nested-link")) {
        this.emit("item/completed", {
          item: {
            id: `nested-link-${this.turnId}`,
            type: "agentMessage",
            text: "Rendered [the clip](clips/render.txt).",
          },
        });
      }
      if (text === "Show browser-check results") {
        this.emit("item/completed", {
          item: {
            id: `browser-check-${this.turnId}`,
            type: "agentMessage",
            text: [
              "I checked the development app startup.",
              '::browser-complete{title="Checked development app startup"}',
              "The first request took longer than expected.",
              "",
              '::browser-complete{title="Found a startup delay"}',
              "",
              'Inline example: `::browser-complete{title="Example"}`.',
              "",
              "```",
              '::browser-complete{title="Example"}',
              "```",
            ].join("\n"),
          },
        });
      }
      if (text.includes("file-links")) {
        this.emit("item/completed", {
          item: {
            id: `files-link-${this.turnId}`,
            type: "agentMessage",
            text: "Read [the README](README.md) or [the code](src/main.ts#L2), not [the screenshot](/tmp/concors-shot.png).",
          },
        });
      }
      if (text.includes("web-links")) {
        this.emit("item/completed", {
          item: {
            id: `web-links-${this.turnId}`,
            type: "agentMessage",
            text: "See [the plain site](http://example.com/page) or [the secure site](https://example.com/page).",
          },
        });
      }
      if (text === "Publish the demo and download") {
        this.emit("item/completed", {
          item: {
            id: `deliverables-${this.turnId}`,
            type: "agentMessage",
            text: "[Download prototype](attachment:prototype.zip) · [Try the demo](attachment:demo.html)",
          },
        });
      }
      if (text.includes("file-mentions")) {
        this.emit("item/completed", {
          item: {
            id: `file-mentions-${this.turnId}`,
            type: "agentMessage",
            text: "Files are in notes:\n\n- notes/plan.md\n- `src/main.ts`\n- todo.md\n- notes/shot.png\n- notes/big.log\n\nBuilt on Node.js; the shot is /tmp/concors-shot.png.",
          },
        });
      }
      if (text.includes("generate-image")) {
        // Codex's image generation sends the picture inline and names the file it saved, which
        // sits outside the project and may have spaces in its path.
        this.emit("item/completed", {
          item: {
            id: `generated-${this.turnId}`,
            type: "imageGeneration",
            status: "completed",
            revisedPrompt: "A brand library",
            result:
              "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==",
            savedPath: "/home/ubuntu/.codex/generated images/ig_1.png",
          },
        });
      }
      if (text.includes("rich")) {
        this.emit("item/completed", {
          item: {
            id: `markdown-${this.turnId}`,
            type: "agentMessage",
            text: "## Preview\n\nA **formatted** response.\n\n```ts\nconst ready = true;\n```\n\n| Item | Status |\n| --- | --- |\n| Preview | Ready |",
          },
        });
        this.emit("turn/plan/updated", {
          plan: [
            { step: "Inspect the project", status: "completed" },
            { step: "Implement the change", status: "inProgress" },
          ],
        });
        this.emit("item/started", {
          item: {
            id: "thinking",
            type: "reasoning",
            summary: ["Checking the implementation"],
            content: [],
          },
        });
        this.emit("item/started", {
          item: {
            id: "shell",
            type: "commandExecution",
            command: "echo fixture",
            cwd: "/project",
            status: "inProgress",
          },
        });
        this.emit("item/commandExecution/outputDelta", {
          itemId: "shell",
          delta: "fixture output",
        });
        this.emit("item/completed", {
          item: {
            id: "files",
            type: "fileChange",
            changes: [{ path: "example.ts", diff: "-old line\n+new line" }],
          },
        });
        // "crowd" starts two dozen sub-agents at once, more than a short screen has room for.
        const crew = text.includes("crowd")
          ? Array.from({ length: 24 }, (_, index) =>
              index ? `child-thread-${index}` : "child-thread",
            )
          : ["child-thread"];
        this.emit("item/started", {
          item: {
            id: "child",
            type: "collabAgentToolCall",
            tool: "spawnAgent",
            receiverThreadIds: crew,
            agentsStates: Object.fromEntries(
              crew.map((thread) => [thread, { status: "running", message: "Inspecting tests" }]),
            ),
            prompt: "Check the test coverage",
          },
        });
        // The sub-agent's own steps arrive on its thread, as Codex reports them.
        this.emit("item/completed", {
          threadId: "child-thread",
          item: {
            id: "child-read",
            type: "commandExecution",
            command: "rg --files tests",
            status: "completed",
          },
        });
        this.emit("item/started", {
          threadId: "child-thread",
          item: {
            id: "child-run",
            type: "commandExecution",
            command: "pnpm test --coverage",
            status: "inProgress",
          },
        });
        this.emit("thread/tokenUsage/updated", {
          tokenUsage: {
            last: { totalTokens: 32000 },
            total: { totalTokens: 64000 },
            modelContextWindow: 128000,
          },
        });
      }
      this.emit("item/started", {
        item: { id: `message-${this.turnId}`, type: "agentMessage", text: "" },
      });
      this.emit("item/agentMessage/delta", {
        itemId: `message-${this.turnId}`,
        delta: "Hello from ",
      });
      if (!text.includes("hold"))
        setTimeout(() => {
          this.emit("item/completed", {
            item: {
              id: `message-${this.turnId}`,
              type: "agentMessage",
              // The images are the turn's last reply, so Supervisor's notice of it quotes them;
              // the second sits in a sentence.
              text: text.includes("show-image")
                ? "Here is the page:\n\n![The pricing page](shot.png)\n\nAnd ![a missing one](gone.png)."
                : `Hello from ${agentProviderName(this.provider)}`,
            },
          });
          this.finish();
        }, 150);
    }
    return { turn: { id: this.turnId, status: "inProgress", items: [] } };
  }
  /** A bot's coding chat in a channel: a plan it works through, with one question on the way. */
  private async releaseChecklist(turnId: string, followUp: boolean) {
    if (followUp) {
      await pause(1500);
      return this.reply(turnId, "Checklist is ready: 8 items, Linux left out.");
    }
    const steps = ["Read open pull requests", "Check the runners", "Write the list", "Share it"];
    const plan = (active: number) =>
      this.emit("turn/plan/updated", {
        plan: steps.map((step, index) => ({
          step,
          status: index < active ? "completed" : index === active ? "inProgress" : "pending",
        })),
      });
    const read = { id: `release-read-${turnId}`, type: "fileRead", path: "CHANGELOG.md" };
    const pace = Number(process.env["CONCORS_RELEASE_PACE_MS"] ?? 8000);
    plan(0);
    await pause(pace / 2);
    plan(1);
    this.emit("item/started", { item: { ...read, status: "inProgress" } });
    await pause(pace);
    this.emit("item/completed", { item: { ...read, output: "0.21" } });
    plan(2);
    await this.onRequest(
      "item/tool/requestUserInput",
      {
        threadId: this.threadId,
        turnId,
        itemId: "release-question",
        questions: [
          {
            id: "windows",
            header: "Windows",
            question: "Should the Windows runner failure block the release?",
          },
        ],
      },
      "release-question-1",
    );
    plan(3);
    await pause(pace);
    this.reply(turnId, "Checklist is ready: 9 items, 2 still failing on main.");
  }
  private async reviewWorkspace(turnId: string) {
    const itemId = `review-${turnId}`;
    const commands = ["rg --files", "pnpm test", "pnpm lint"];
    const steps = [
      "Inspect the workspace",
      "Check the regression coverage",
      "Review release notes",
    ];
    const sections = [
      [
        "Workspace layout",
        "The project has a shared chat surface, a daemon that handles provider events, and a browser acceptance suite that exercises the whole flow.",
      ],
      [
        "Where the work starts",
        "The composer sends a prompt to the local daemon. The daemon updates the turn and then streams tool calls and assistant messages back to the chat.",
      ],
      [
        "What I looked for",
        "I traced updates that might arrive while someone is reading a long response. The chat history and the current turn can move independently, even in the same pane.",
      ],
      [
        "Scroll behavior",
        "Following the newest output is helpful until the reader scrolls back. Taking them back to the bottom after every tool update would make the transcript hard to read.",
      ],
      [
        "Coverage gaps",
        "The existing scenarios exercise tool disclosure and interrupting a running turn. Tests should also cover what stays visible when the first activity row scrolls out of view.",
      ],
      [
        "Keyboard paths",
        "The composer and its buttons need to remain usable while a turn is running. Reduced motion should preserve the working label and the elapsed time.",
      ],
      [
        "Release notes",
        "The notes should explain that the plan and live status now follow the composer instead of getting pushed offscreen by the response.",
      ],
      [
        "Recommendation",
        "Start with regression coverage for the live status, then document how to follow a plan from a long conversation.",
      ],
    ];
    const delay = process.env["CONCORS_RECORD_PINNED_PLAN"] === "1" ? 4050 : 900;
    const plan = (active: number) =>
      this.emit("turn/plan/updated", {
        plan: steps.map((step, index) => ({
          step,
          status: index < active ? "completed" : index === active ? "inProgress" : "pending",
        })),
      });
    const command = (index: number, done = false) =>
      this.emit(done ? "item/completed" : "item/started", {
        item: {
          id: `review-tool-${index}-${turnId}`,
          type: "commandExecution",
          command: commands[index],
          status: done ? "completed" : "inProgress",
        },
      });
    plan(0);
    command(0);
    this.emit("item/started", { item: { id: itemId, type: "agentMessage", text: "" } });
    let message = "";
    for (const [index, [title, detail]] of sections.entries()) {
      if (this.closed || this.turnId !== turnId || this.reviewTurn !== turnId) return;
      if (index === 3 || index === 6) {
        const next = index / 3;
        command(next - 1, true);
        plan(next);
        command(next);
      }
      const delta = `## ${title}\n\n${detail}\n\n> Review checkpoint ${index + 1} of ${sections.length}: ${steps[Math.floor(index / 3)]}.\n\n`;
      message += delta;
      this.emit("item/agentMessage/delta", { itemId, delta });
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
    if (this.closed || this.turnId !== turnId || this.reviewTurn !== turnId) return;
    command(2, true);
    plan(steps.length);
    this.emit("item/completed", {
      item: {
        id: itemId,
        type: "agentMessage",
        text:
          message +
          "The workspace review is complete. I found one gap in scroll coverage and a small update for the release notes.\n\nWhat would you like me to do next?\n\n- Add regression tests\n- Update the release notes",
      },
    });
    this.reviewTurn = undefined;
    this.finish("completed", turnId);
  }
  private async supervisorDelegationFixture(turnId: string) {
    const { sessions } = (await this.supervisorControl({ kind: "sessions" })) as {
      sessions: { id: string; name: string }[];
    };
    const messages = [
      { name: "Game QA", text: "Please approve the test command" },
      { name: "HUD polish", text: "Review the HUD and hold for feedback" },
      { name: "Release editor", text: "Check the release notes" },
    ];
    for (const task of messages) {
      const target = sessions.find((session) => session.name === task.name);
      if (!target) throw new Error("Fixture worker not found");
      await this.supervisorControl({ kind: "send", sessionId: target.id, text: task.text });
      if (task.name === "HUD polish")
        await this.supervisorControl({
          kind: "send",
          sessionId: target.id,
          text: "Check touch targets after the HUD review",
        });
    }
    this.reply(
      turnId,
      "I sent work to **Game QA**, **HUD polish**, and the **Release editor**. I’ll bring blockers and results back here.",
    );
  }
  /**
   * Supervisor sends the fixture's workers one approval each: a file to write, a file to edit and
   * a long command, so its chat shows a pending request of every shape the approval card draws.
   */
  private async supervisorApprovalSamples(turnId: string) {
    const { sessions } = (await this.supervisorControl({ kind: "sessions" })) as {
      sessions: { id: string; name: string }[];
    };
    for (const [name, text] of [
      ["Game QA", "Please approve the haiku write"],
      ["HUD polish", "Please approve the haiku edit"],
      ["Release editor", "Please approve the long command"],
    ] as const) {
      const target = sessions.find((session) => session.name === name);
      if (!target) throw new Error("Fixture worker not found");
      await this.supervisorControl({ kind: "send", sessionId: target.id, text });
    }
    this.reply(turnId, "I asked **Game QA**, **HUD polish** and the **Release editor** to start.");
  }
  /** Supervisor asks Game QA for an approval whose Needs you card has a written explanation. */
  private async supervisorExplainedApproval(turnId: string) {
    const { sessions } = (await this.supervisorControl({ kind: "sessions" })) as {
      sessions: { id: string; name: string }[];
    };
    const target = sessions.find((session) => session.name === "Game QA");
    if (!target) throw new Error("Fixture worker not found");
    await this.supervisorControl({
      kind: "send",
      sessionId: target.id,
      text: "Please approve the test command EXPLAIN-OK",
    });
    this.reply(turnId, "I asked **Game QA** to run the tests.");
  }
  /**
   * Supervisor's calls as Claude Code reports them, on the fixture's real chats: shown, not run,
   * so the workers' state stays as the delegation fixture left it.
   */
  private async supervisorControlRun(turnId: string) {
    const { sessions } = (await this.supervisorControl({ kind: "sessions" })) as {
      sessions: { id: string; projectId: string; name: string }[];
    };
    const chat = (name: string) => {
      const found = sessions.find((session) => session.name === name);
      if (!found) throw new Error("Fixture worker not found");
      return found;
    };
    const qa = chat("Game QA"),
      hud = chat("HUD polish"),
      notes = chat("Release editor");
    const operations = [
      { kind: "sessions", query: "touch targets" },
      { kind: "send", sessionId: hud.id, text: "Check touch targets on the pause menu too" },
      { kind: "start", projectId: qa.projectId, provider: "codex", name: "Level QA" },
      { kind: "send", sessionId: qa.id, text: "Run the full suite", whenBusy: "steer" },
      { kind: "wait", sessionIds: [qa.id, hud.id], timeoutMs: 20000 },
      { kind: "read", sessionId: notes.id },
      { kind: "capabilities" },
    ];
    for (const [index, operation] of operations.entries())
      this.emit("item/completed", {
        item: {
          id: `control-${index}-${turnId}`,
          type: "mcpToolCall",
          status: "completed",
          tool: "mcp__concors-supervisor__concors_control",
          arguments: { operation },
          result: "ok",
        },
      });
    this.reply(turnId, "Both chats are on it.");
  }
  private async proposeNextSteps(
    prompt: string,
    task?: { title: string; oneLiner: string; summary: string },
  ) {
    const mcp = this.tools?.nextSteps?.mcp;
    const turnToken = /Use turnToken "([a-f0-9]{32})"/.exec(prompt)?.[1];
    if (!mcp || mcp.type !== "http" || !turnToken) return;
    const client = new Client({ name: this.provider, version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(new URL(mcp.url), {
      requestInit: { headers: mcp.headers ?? {} },
    });
    try {
      await client.connect(transport as Parameters<typeof client.connect>[0]);
      const result = await client.callTool({
        name: "propose_next_steps",
        arguments: {
          turnToken,
          task,
          nextSteps: [
            {
              id: "contrast",
              label: "Check the blue button’s contrast.",
              reply: "Check the blue button’s contrast against AA and report the ratio.",
            },
            {
              id: "neutral",
              label: "Compare the neutral palette.",
              reply: "Compare the neutral palette with the blue one.\nKeep the layout unchanged.",
            },
            {
              id: "reference",
              label: "Read https://example.test/checkout",
              reply: "Compare the mockup with https://example.test/checkout. Do not publish it.",
            },
          ],
          recommendedStepId: "contrast",
        },
      });
      if (result.isError) throw new Error("The fixture proposal was rejected");
    } finally {
      await client.close();
    }
  }

  private reply(turnId: string, text: string) {
    if (this.turnId !== turnId || this.closed) return;
    this.emit("item/completed", {
      item: { id: `message-${turnId}`, type: "agentMessage", text },
    });
    this.finish("completed", turnId);
  }
  finish(status = "completed", turnId = this.turnId) {
    this.emit("turn/completed", {
      turn: {
        id: turnId,
        status,
        items: [],
        error: status === "failed" ? { message: "Fixture failure" } : null,
      },
    });
  }
  /** Until when the session window reads as used up. */
  private exhaustedUntil = 0;
  /** Fixed windows, including a model-scoped weekly one, so tests can read real bars. */
  async planUsage(): Promise<AgentPlanUsage> {
    return {
      provider: "codex",
      status: "available",
      planLabel: "Max 20x",
      message: null,
      windows: [
        {
          id: "five-hour",
          label: "Session",
          usedPercent: this.exhaustedUntil > Date.now() ? 100 : 42,
          resetsAt: new Date(
            this.exhaustedUntil > Date.now() ? this.exhaustedUntil : Date.now() + 2 * 3_600_000,
          ).toISOString(),
        },
        {
          id: "weekly",
          label: "Weekly",
          usedPercent: 13,
          resetsAt: new Date(Date.now() + 3 * 86_400_000).toISOString(),
        },
        { id: "weekly-fable", label: "Weekly · Fable", usedPercent: 91, resetsAt: null },
      ],
      fetchedAt: Date.now(),
    };
  }

  async close(): Promise<void> {
    this.closed = true;
  }
}
