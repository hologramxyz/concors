import { randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import {
  SupervisorBriefNextStepsSchema,
  SupervisorNextStepsProposalSchema,
  type AgentInfo,
  type SupervisorBrief,
} from "@concors/protocol";
import { z } from "zod";
import type { AgentToolContext } from "../agents/providers/index.ts";

const name = "concors-next-steps";
const inputSchema = SupervisorNextStepsProposalSchema.extend({
  turnToken: z.string().length(32).describe("The opaque token supplied in the current turn."),
});
type Steps = Pick<SupervisorBrief, "nextSteps" | "recommendedStepId">;
interface Turn {
  token: string;
  turnId?: string;
  status: "starting" | "working" | "blocked" | "done";
  steps?: Steps;
}

export class NextStepTools {
  private readonly sessions = new Map<string, string>();
  private readonly tokens = new Map<string, string>();
  private readonly turns = new Map<string, Turn>();
  private origin = "";
  private readonly server = createServer((req, res) => void this.handle(req, res));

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

  context(agent: AgentInfo): AgentToolContext {
    if (!this.origin || !["claude", "codex", "opencode"].includes(agent.engine ?? agent.provider))
      return {};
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
          return `At the end of this turn, if you have useful follow-ups, call propose_next_steps with up to four of your own options, their suggested user replies, and your recommendedStepId. Use turnToken "${token}". Do not repeat the token in chat. Keep your normal final answer.`;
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
    turn.status =
      agent.status === "done" ? "done" : agent.status === "working" ? "working" : "blocked";
  }

  retire(sessionId: string) {
    this.turns.delete(sessionId);
    const token = this.sessions.get(sessionId);
    if (token) this.tokens.delete(token);
    this.sessions.delete(sessionId);
  }

  read(sessionId: string, turnId: string): Steps | undefined {
    const turn = this.turns.get(sessionId);
    return turn?.turnId === turnId && turn.status === "done" ? turn.steps : undefined;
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
            "Record optional follow-up choices for the user. Does not send messages or perform any actions.",
          inputSchema,
        },
        (args) => {
          const turn = this.turns.get(sessionId);
          const steps = SupervisorBriefNextStepsSchema.parse(args);
          if (
            turn?.status !== "working" ||
            turn.token !== args.turnToken ||
            steps.nextSteps?.length !== args.nextSteps.length ||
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
