import { randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import {
  SupervisorBriefNextStepsSchema,
  SupervisorNextStepsProposalSchema,
  subscriptionEngine,
  type ProviderConfig,
  type AgentInfo,
  type TaskProposal,
} from "@concors/protocol";
import { z } from "zod";
import type { WorkspaceStore } from "../workspace/store.ts";
import type { AgentToolContext } from "../agents/providers/index.ts";

const name = "concors-next-steps";
const inputSchema = SupervisorNextStepsProposalSchema.extend({
  turnToken: z.string().length(32).describe("The opaque token supplied in the current turn."),
});
interface Turn {
  token: string;
  turnId?: string;
  status: "starting" | "working" | "blocked" | "done";
  steps?: TaskProposal;
}

export class NextStepTools {
  private readonly sessions = new Map<string, string>();
  private readonly tokens = new Map<string, string>();
  private readonly turns = new Map<string, Turn>();
  private origin = "";
  private readonly server = createServer((req, res) => void this.handle(req, res));

  private readonly store: Pick<WorkspaceStore, "saveTaskProposal" | "taskProposal"> | undefined;

  constructor(store?: Pick<WorkspaceStore, "saveTaskProposal" | "taskProposal">) {
    this.store = store;
  }

  async start() {
    this.server.requestTimeout = 15000;
    this.server.headersTimeout = 10000;
    await new Promise<void>((resolve, reject) => {
      this.server.once("error", reject);
      this.server.listen(0, "127.0.0.1", () => {
        this.server.off("error", reject);
        resolve();
      });
    });
    const address = this.server.address();
    if (!address || typeof address === "string") throw new Error("Next-step tools could not start");
    this.origin = `http://127.0.0.1:${address.port}`;
  }

  context(agent: AgentInfo, config?: ProviderConfig): AgentToolContext {
    if (!this.origin || config?.params?.supportsMcpServers === false) return {};
    const engine = config?.engine ?? agent.engine ?? agent.provider;
    const antigravity = config
      ? subscriptionEngine(config) === "antigravity"
      : agent.provider === "antigravity";
    if (!antigravity && !["claude", "codex", "opencode"].includes(engine)) return {};
    let authorization = this.sessions.get(agent.id);
    if (!authorization) {
      authorization = "Bearer " + randomBytes(32).toString("hex");
      this.sessions.set(agent.id, authorization);
      this.tokens.set(authorization, agent.id);
    }
    return {
      nextSteps: {
        mcp: {
          name,
          type: "http",
          url: this.origin + "/mcp",
          headers: { Authorization: authorization },
        },
        begin: () => {
          // A session credential alone cannot distinguish a delayed call from an earlier turn.
          const token = randomBytes(16).toString("hex");
          this.turns.set(agent.id, { token, status: "starting" });
          return `Before your final answer, call propose_next_steps once with a task object. Give it a short plain-text title, a oneLiner stating exactly what the user should decide or do next (or the outcome if finished), and a summary in one or two short paragraphs (under 80 words). Lead with the outcome or blocker, then state any uncertainty and the decision needed. Avoid bullet lists, headings, raw URLs and repeated instructions. Keep details in the chat. Optionally list up to three relevant files or screenshots already attached this turn in attachmentNames. Only include nextSteps when you need a specific decision from the user to continue. Offer up to three distinct actions with a recommendedStepId. Each label must name the action and its target. Clicking it sends the exact reply to you immediately, so make the reply concise and match its scope to the label. Omit nextSteps for completed work, status reports and optional follow-ups. Never invent a task to fill this list. Use turnToken "${token}". Do not repeat the token in chat. Keep your normal final answer.`;
        },
      },
    };
  }

  observe(agent: AgentInfo) {
    const turn = this.turns.get(agent.id);
    if (!turn) return;
    if (turn.status === "starting" && agent.status === "starting") return;
    if (turn.status === "starting" && agent.status === "working" && agent.turnId) {
      turn.turnId = agent.turnId;
      turn.status = "working";
      return;
    }
    if (
      turn.turnId !== agent.turnId ||
      !["working", "needs_input", "done"].includes(agent.status)
    ) {
      this.turns.delete(agent.id);
      return;
    }
    if (agent.status === "done" && !turn.steps) {
      this.turns.delete(agent.id);
      return;
    }
    if (agent.status === "done" && turn.status !== "done" && turn.turnId && turn.steps) {
      try {
        this.store?.saveTaskProposal(agent.id, turn.turnId, turn.steps);
      } catch {
        // An optional review preview must never interrupt the agent event stream.
      }
    }
    turn.status =
      agent.status === "done" ? "done" : agent.status === "working" ? "working" : "blocked";
  }

  retire(sessionId: string) {
    this.turns.delete(sessionId);
    const token = this.sessions.get(sessionId);
    if (token) this.tokens.delete(token);
    this.sessions.delete(sessionId);
  }

  read(sessionId: string, turnId: string): TaskProposal | undefined {
    const turn = this.turns.get(sessionId);
    if (turn) return turn.turnId === turnId && turn.status === "done" ? turn.steps : undefined;
    try {
      return this.store?.taskProposal(sessionId, turnId);
    } catch {
      // Keep showing the saved chat reply if the optional proposal is unreadable.
      return undefined;
    }
  }

  private async handle(req: IncomingMessage, res: ServerResponse) {
    const send = (status: number) => res.writeHead(status).end();
    const sessionId = this.tokens.get(req.headers.authorization ?? "");
    if (!sessionId || req.headers.origin || req.headers.host !== new URL(this.origin).host) {
      send(401);
      return;
    }
    if (req.method !== "POST" || req.url !== "/mcp") {
      send(405);
      return;
    }
    try {
      let bytes = 0;
      const chunks: Buffer[] = [];
      for await (const chunk of req) {
        bytes += chunk.length;
        if (bytes > 32768) {
          send(413);
          return;
        }
        chunks.push(chunk);
      }
      const body: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      const mcp = new McpServer({ name, version: "1.0.0" });
      mcp.registerTool(
        "propose_next_steps",
        {
          description:
            "Record the task brief and any concrete choices needed from the user. Does not send messages or perform any actions.",
          inputSchema,
        },
        (args) => {
          const turn = this.turns.get(sessionId);
          const steps = SupervisorBriefNextStepsSchema.parse(args);
          if (
            turn?.status !== "working" ||
            turn.token !== args.turnToken ||
            (!steps.task && !steps.nextSteps) ||
            steps.nextSteps?.length !== args.nextSteps?.length ||
            steps.recommendedStepId !== args.recommendedStepId
          )
            return {
              isError: true,
              content: [{ type: "text", text: "Invalid proposal or inactive turn." }],
            };
          turn.steps = steps;
          return { content: [{ type: "text", text: "Recorded." }] };
        },
      );
      const transport = new StreamableHTTPServerTransport({ enableJsonResponse: true });
      res.on("close", () => {
        void transport.close();
        void mcp.close();
      });
      await mcp.connect(transport as Parameters<McpServer["connect"]>[0]);
      await transport.handleRequest(req, res, body);
    } catch {
      if (!res.headersSent) send(400);
      else res.end();
    }
  }

  async close() {
    this.origin = "";
    this.sessions.clear();
    this.tokens.clear();
    this.turns.clear();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }
}
