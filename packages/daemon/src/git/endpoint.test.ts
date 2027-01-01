import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import WsClient from "ws";
import {
  AgentInfoSchema,
  GIT_REVIEW_CAPABILITY,
  PROTOCOL_VERSION,
  WS_PATH,
  parseDaemonMessage,
  type DaemonMessage,
  type GitOperation,
  type GitResult,
} from "@concors/protocol";
import { TestAgentProvider } from "../agents/testing/provider.ts";
import { loadDaemonConfig } from "../config.ts";
import { createDaemonServer } from "../server.ts";
import { WorkspaceStore } from "../workspace/store.ts";

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8", stdio: "pipe" }).trim();

// Each request starts Git several times, which takes seconds on a Windows runner, and so does
// starting the chat's provider for its first turn. Every wait below says so: vi.waitFor gives up
// after one second otherwise, whatever vitest.config.ts allows expect.poll.
const WAIT = { timeout: 30_000 };

it(
  "serves a chat's last turn, a commit and a push to a connected client",
  { timeout: 120_000 },
  async () => {
    const directory = await realpath(await mkdtemp(join(tmpdir(), "concors-git-endpoint-")));
    const repo = join(directory, "repo");
    const remote = join(directory, "remote.git");
    execFileSync("git", ["init", "--quiet", "--initial-branch=main", repo]);
    execFileSync("git", ["init", "--quiet", "--bare", remote]);
    for (const [key, value] of [
      ["user.name", "Test"],
      ["user.email", "test@example.com"],
      ["commit.gpgsign", "false"],
    ] as const)
      git(repo, "config", key, value);
    git(repo, "remote", "add", "origin", remote);
    writeFileSync(join(repo, "README.md"), "one\n");
    git(repo, "add", "--all");
    git(repo, "commit", "--quiet", "-m", "Initial");

    const path = join(directory, "workspace.sqlite");
    const store = new WorkspaceStore(path);
    const projectId = randomUUID();
    const sessionId = randomUUID();
    const epoch = store.snapshot().epoch;
    store.execute({
      type: "workspace.command",
      commandId: randomUUID(),
      epoch,
      operation: { kind: "project.add", projectId, name: "App", directory: repo },
    });
    const at = new Date().toISOString();
    store.createBackgroundAgent(
      AgentInfoSchema.parse({
        id: sessionId,
        projectId,
        provider: "codex",
        name: "Chat",
        directory: repo,
        model: null,
        threadId: null,
        turnId: null,
        status: "idle",
        error: null,
        startedAt: at,
        turnStartedAt: null,
        updatedAt: at,
        revision: 0,
        pending: [],
        attention: null,
      }),
    );
    store.close();
    const server = createDaemonServer(loadDaemonConfig({ port: 0, logLevel: "silent" }, {}), {
      workspacePath: path,
      agentProviderFactory: (_cwd, onRequest) => new TestAgentProvider(onRequest),
    });
    try {
      const url = await server.listen();
      const socket = new WsClient(`${url.replace(/^http/, "ws")}${WS_PATH}`);
      const received: DaemonMessage[] = [];
      socket.on("message", (data) => {
        const parsed = parseDaemonMessage(String(data));
        if (parsed.success) received.push(parsed.data);
      });
      await new Promise((resolve) => socket.on("open", resolve));
      socket.send(
        JSON.stringify({
          type: "client.hello",
          protocolVersion: PROTOCOL_VERSION,
          client: { kind: "test", name: "daemon-tests", version: "0.0.0" },
          capabilities: ["agent-providers-v2"],
        }),
      );
      await vi.waitFor(() => expect(received.map((m) => m.type)).toContain("daemon.ready"), WAIT);
      const ready = received.find((m) => m.type === "daemon.ready");
      expect(ready?.type === "daemon.ready" && ready.capabilities).toContain(GIT_REVIEW_CAPABILITY);
      socket.send(JSON.stringify({ type: "workspace.subscribe" }));
      await vi.waitFor(
        () => expect(received.map((m) => m.type)).toContain("workspace.snapshot"),
        WAIT,
      );
      const ask = async (operation: Record<string, unknown> & { kind: GitOperation["kind"] }) => {
        const requestId = randomUUID();
        socket.send(
          JSON.stringify({
            type: "git.request",
            requestId,
            operation: { epoch, projectId, ...operation },
          }),
        );
        let result: GitResult | undefined;
        await vi.waitFor(() => {
          result = received.find(
            (m): m is GitResult => m.type === "git.result" && m.requestId === requestId,
          );
          expect(result).toBeDefined();
        }, WAIT);
        return result!.outcome;
      };

      // Edited before the chat's turn: uncommitted, but not the turn's.
      writeFileSync(join(repo, "earlier.ts"), "earlier\n");
      expect(await ask({ kind: "changes", scope: "last-turn", sessionId })).toEqual({
        status: "no-turn",
      });
      socket.send(
        JSON.stringify({
          type: "agent.request",
          requestId: randomUUID(),
          operation: { kind: "send", sessionId, text: "Hello" },
        }),
      );
      await vi.waitFor(
        () =>
          expect(
            received.some(
              (m) =>
                m.type === "agent.state" && m.agent.id === sessionId && !!m.agent.turnStartedAt,
            ),
          ).toBe(true),
        WAIT,
      );
      await vi.waitFor(
        async () =>
          expect(await ask({ kind: "status", sessionId })).toMatchObject({
            state: { lastTurn: true, uncommitted: 1 },
          }),
        WAIT,
      );
      writeFileSync(join(repo, "in-turn.ts"), "written in the turn\n");
      expect(await ask({ kind: "changes", scope: "last-turn", sessionId })).toMatchObject({
        status: "changes",
        files: [{ path: "in-turn.ts", change: "added", additions: 1 }],
      });

      const committed = await ask({ kind: "commit", message: "Ship it", branch: "chat/ship" });
      expect(committed).toMatchObject({ status: "committed", state: { branch: "chat/ship" } });
      expect(await ask({ kind: "push" })).toMatchObject({
        status: "pushed",
        state: { upstream: { remote: "origin", branch: "chat/ship", ahead: 0 } },
      });
      expect(git(remote, "rev-parse", "chat/ship")).toBe(git(repo, "rev-parse", "HEAD"));
      socket.close();
    } finally {
      await server.close();
      await rm(directory, { recursive: true, force: true });
    }
  },
);
