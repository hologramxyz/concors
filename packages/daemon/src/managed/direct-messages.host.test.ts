import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { WebSocket } from "ws";
import { AgentInfoSchema, PROTOCOL_VERSION } from "@concors/protocol";

import { loadDaemonConfig } from "../config.ts";
import { createDaemonServer, type DaemonServer } from "../server.ts";
import { encodeIdentity, IDENTITY_HEADER } from "../access/identity.ts";
import { WorkspaceStore } from "../workspace/store.ts";
import { createLogger } from "./log.ts";
import { createDirectMessages } from "./direct-messages.ts";

/*
 * A tag reaches a real session host the way the gateway sends it: on a connection with the
 * tagger's identity marked as a direct message, which the policy lets through to the bots.
 */

const SECRET = "host-secret";
let server: DaemonServer | undefined;
let directory = "";
afterEach(async () => {
  await server?.close();
  if (directory) await rm(directory, { recursive: true, force: true });
});

const roles = ["owner", "teammate"] as const;
it.each(roles)("%s tags reach the session host's bots with a visible chat", async (role) => {
  directory = await mkdtemp(join(tmpdir(), "concors-dm-host-"));
  const workspacePath = join(directory, "state.db");
  const projectId = randomUUID();
  const store = new WorkspaceStore(workspacePath);
  store.execute({
    type: "workspace.command",
    commandId: randomUUID(),
    epoch: store.snapshot().epoch,
    operation: { kind: "project.add", projectId, name: "Launch", directory },
  });
  const now = new Date().toISOString();
  store.createBackgroundAgent(
    AgentInfoSchema.parse({
      id: randomUUID(),
      projectId,
      provider: "claude",
      name: "Existing chat",
      directory,
      model: null,
      threadId: null,
      turnId: null,
      status: "idle",
      error: null,
      startedAt: now,
      turnStartedAt: null,
      updatedAt: now,
      revision: 0,
      pending: [],
      attention: null,
    }),
  );
  store.close();
  server = createDaemonServer(loadDaemonConfig({ port: 0, logLevel: "silent" }, {}), {
    workspacePath,
    internalToken: SECRET,
  });
  const port = Number(new URL(await server.listen()).port);
  const posted: unknown[] = [];
  let served = false;
  const dm = createDirectMessages({
    controlPlaneUrl: "https://api.concors.test",
    machineId: "m1",
    agentToken: "secret",
    verifier: {
      verify: async () => ({
        userId: "u-dashk",
        sessionId: "control-plane:dm-tag",
        organizationId: "org",
        expiresAt: Date.now() + 60_000,
        access:
          role === "owner"
            ? { kind: "owner" }
            : { kind: "guest", grants: [{ p: projectId, r: "admin" }] },
        name: "Dashk",
      }),
    },
    host: async () => ({ port, token: SECRET }) as never,
    logger: createLogger(() => undefined),
    fetchImpl: (async (url: string, init?: RequestInit) => {
      if (String(url).includes("/inbox")) {
        if (served)
          await new Promise((_, reject) =>
            init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))),
          );
        served = true;
        return Response.json({
          tags: [
            {
              id: "44444444-4444-4444-8444-444444444444",
              conversationId: "55555555-5555-4555-8555-555555555555",
              conversationName: "Launch crew",
              botId: "66666666-6666-4666-8666-666666666666",
              text: "@Growthooor hi",
              by: { kind: "person", name: "Dashk" },
              tagger: { userId: "u-dashk", name: "Dashk" },
              token: "t",
              context: [],
              members: [],
            },
          ],
          cards: [],
        });
      }
      posted.push(JSON.parse(String(init?.body)));
      return new Response(null, { status: 204 });
    }) as typeof fetch,
  });
  dm.start();
  await expect.poll(() => posted.length, { timeout: 10_000 }).toBe(1);
  await dm.stop();
  // The bots answered (this machine has no such bot): the policy let the request through.
  expect(posted[0]).toEqual({ status: "failed", text: "I am no longer on this machine." });

  // A device's connection, even the owner's, cannot send the same request.
  const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`, {
    headers: {
      authorization: `Bearer ${SECRET}`,
      [IDENTITY_HEADER]: encodeIdentity({
        person: { id: "u-tong", name: "Tong", owner: true },
        owner: true,
        grants: [],
      }),
    },
  });
  const replies: string[] = [];
  socket.on("message", (data) => {
    const text = data.toString();
    replies.push(text);
    if (text.includes('"daemon.ready"')) {
      socket.send(JSON.stringify({ type: "workspace.subscribe" }));
      socket.send(
        JSON.stringify({
          type: "bot.request",
          requestId: "88888888-8888-4888-8888-888888888888",
          operation: {
            kind: "answer-tag",
            tagId: "44444444-4444-4444-8444-444444444445",
            botId: "66666666-6666-4666-8666-666666666666",
            conversationId: "55555555-5555-4555-8555-555555555555",
            conversationName: "x",
            text: "hi",
            by: { kind: "person", name: "Tong" },
            context: [],
            members: [],
          },
        }),
      );
    }
  });
  socket.on("open", () =>
    socket.send(
      JSON.stringify({
        type: "client.hello",
        capabilities: ["bots-v1", "agent-providers-v2"],
        protocolVersion: PROTOCOL_VERSION,
        client: { kind: "test", name: "device", version: "0.0.0" },
      }),
    ),
  );
  await expect
    .poll(() => replies.find((r) => r.includes("Bots answer direct messages through Concors")))
    .toBeTruthy();
  socket.close();
});
