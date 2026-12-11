import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AGENT_SESSION_LIMIT,
  SUPERVISOR_FINISHED_TITLE,
  SUPERVISOR_LEFT_TITLE,
  SUPERVISOR_RESULT_TITLE,
  SupervisorLeftSchema,
  SUPERVISOR_STATUS_TITLE,
  SupervisorStatusSchema,
  SupervisorControlSchema,
  supervisorExplainKey,
  type AgentOperation,
  type SupervisorDelivery,
  type SupervisorRequest,
} from "@concors/protocol";
import type { z } from "zod";
import { WorkspaceStore } from "../workspace/store.ts";
import { AgentManager } from "../agents/manager.ts";
import { ProviderRegistry } from "../agents/providers/registry.ts";
import { TestAgentProvider } from "../agents/testing/provider.ts";
import {
  FRESH_CONVERSATION_RECORD,
  HANDOFF_DEDUPE_RECORD,
  TITLE_RECORD,
  SupervisorManager,
  changedFiles,
  emptyReply,
  handoffRepeats,
} from "./manager.ts";
import {
  OVERVIEW_SOURCE,
  REPLY_STYLE,
  SupervisorTools,
  teamInstructions,
  workspaceWorkInstructions,
} from "./tools.ts";
import type { ExplainModel } from "./explain.ts";
import { RISK_REASONS, UNCHECKED_REASON } from "./risk.ts";
import { WATCH_LIMIT, busy } from "./watch.ts";
import { OVERVIEW_HEADING } from "./status.ts";

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  vi.restoreAllMocks();
});
/** With `overview`, the original Supervisor's messages carry the Overview, as the daemon wires it. */
async function setup(model?: ExplainModel, overview = false) {
  const directory = await mkdtemp(join(tmpdir(), "concors-supervisor-"));
  const store = new WorkspaceStore(join(directory, "workspace.sqlite"));
  const registry = new ProviderRegistry(join(directory, "providers"));
  vi.spyOn(registry, "installed").mockReturnValue(true);
  const providers: TestAgentProvider[] = [];
  let manager: SupervisorManager | undefined;
  const agents = new AgentManager(
    store,
    (event) => {
      queueMicrotask(() => manager?.observe(event));
    },
    () => undefined,
    (cwd, handler, id) => {
      const provider = new TestAgentProvider(handler, id);
      provider.cwd = cwd;
      providers.push(provider);
      return provider;
    },
    registry,
    undefined,
    // As the daemon wires it: Supervisor's own tool server is preapproved.
    (info) =>
      info.supervisor
        ? {
            mcp: { name: "concors-supervisor", type: "http", url: "http://127.0.0.1:9/mcp" },
            preapproved: true,
            ...(overview
              ? {
                  // What the original Supervisor is told about the Overview, as it really is.
                  instructions: `You are Supervisor in Concors.${OVERVIEW_SOURCE}`,
                  turnContext: () => manager!.overviewContext(),
                }
              : {}),
          }
        : {},
  );
  const createManager = () =>
    new SupervisorManager(
      store,
      agents,
      registry,
      () => undefined,
      (command) => store.execute(command, { preserveSelection: true }).result,
      model,
    );
  manager = createManager();
  const projectId = randomUUID();
  store.execute({
    type: "workspace.command",
    commandId: randomUUID(),
    epoch: store.snapshot().epoch,
    operation: { kind: "project.add", projectId, name: "App", directory },
  });
  const project = store.ensureSupervisor(),
    tab = project.tabs[0]!,
    pane = tab.nodes[0]!;
  const request = (operation: AgentOperation) =>
    agents.request({ type: "agent.request", requestId: randomUUID(), operation });
  const start = await request({
    kind: "start",
    epoch: store.snapshot().epoch,
    expectedVersion: project.version,
    projectId: project.id,
    tabId: tab.id,
    paneId: pane.id,
    provider: "codex",
  });
  expect(start.outcome).toMatchObject({ status: "ok" });
  const source = store.agents().find((a) => a.supervisor)!;
  await expect.poll(() => store.agent(source.id).status).toBe("idle");
  cleanups.push(async () => {
    manager?.close();
    manager = undefined;
    await agents.close();
    registry.close();
    store.close();
    await rm(directory, { recursive: true, force: true });
  });
  return {
    directory,
    store,
    registry,
    agents,
    providers,
    projectId,
    source,
    request,
    get manager() {
      return manager!;
    },
    control: (
      operation: z.input<typeof SupervisorControlSchema>["operation"],
      requestId = randomUUID(),
    ) => manager!.control(source.id, { requestId, operation }),
    target: () => agents.startScheduled(randomUUID(), projectId, "claude", "fixture-claude"),
    restart: () => {
      manager!.close();
      manager = createManager();
    },
  };
}
it("keeps one durable binding outside workspaces and preserves it through /clear", async () => {
  const f = await setup();
  const project = f.store.ensureSupervisor();
  expect(f.store.ensureSupervisor()).toEqual(project);
  expect(f.store.snapshot().projects.map((p) => p.name)).toEqual(["App"]);
  expect(
    (await f.request({ kind: "send", sessionId: f.source.id, text: "/clear" })).outcome.status,
  ).toBe("ok");
  await expect.poll(() => f.store.agents().filter((a) => a.supervisor).length).toBe(2);
  const current = f.store.snapshot().supervisor!.tabs[0]!.nodes[0]!;
  expect(current.kind === "pane" && current.sessionId).not.toBe(f.source.id);
  await expect(f.control({ kind: "workspaces" })).rejects.toThrow("no longer selected");
});
it("searches saved content without launching a provider and rejects non-supervisor callers", async () => {
  const f = await setup(),
    target = await f.target();
  await f.request({ kind: "send", sessionId: target.id, text: "Payment receipt regression" });
  await expect.poll(() => f.store.agent(target.id).status).toBe("done");
  const count = f.providers.length;
  expect(await f.control({ kind: "sessions", query: "receipt", offset: 0 })).toMatchObject({
    sessions: [{ id: target.id }],
  });
  expect(await f.control({ kind: "read", sessionId: target.id })).toMatchObject({
    sessionId: target.id,
    items: expect.arrayContaining([
      expect.objectContaining({ text: "Payment receipt regression" }),
    ]),
  });
  expect(f.providers).toHaveLength(count);
  await expect(
    f.manager.control(target.id, { requestId: randomUUID(), operation: { kind: "workspaces" } }),
  ).rejects.toThrow("Supervisor conversation");
});
it("delivers once, attributes the message and follows completion without a connected client", async () => {
  const f = await setup(),
    target = await f.target(),
    requestId = randomUUID();
  const operation = {
    kind: "send" as const,
    sessionId: target.id,
    text: "Review changes",
    whenBusy: "queue" as const,
  };
  const [first, second] = (await Promise.all([
    f.control(operation, requestId),
    f.control(operation, requestId),
  ])) as { delivery: { id: string } }[];
  expect(second).toEqual(first);
  const deliveryId = first!.delivery.id;
  // The delivery is named by the daemon, not after the model's request ID.
  expect(deliveryId).not.toBe(requestId);
  await expect.poll(() => f.manager.deliveries()[0]?.status).toBe("done");
  await f.control(operation, requestId);
  expect(
    f.providers.flatMap((p) => p.requests).filter((r) => r.method === "turn/start"),
  ).toHaveLength(1);
  expect(f.store.supervisorPrompt(target.id, deliveryId)?.origin).toEqual({
    supervisorId: f.source.id,
    deliveryId,
  });
  const watched = f.store.supervisorRecord(`watch:${f.source.id}:${target.id}`) as { id: string };
  expect(
    f.store
      .agentConversation(f.source.id)
      .items.filter((i) => i.title === "Agent result" && i.origin?.deliveryId === watched.id),
  ).toHaveLength(1);
  await expect(f.control({ ...operation, text: "different" }, requestId)).rejects.toThrow(
    "already used",
  );
});
it("queues behind busy work and follows the delivered turn rather than the previous completion", async () => {
  const f = await setup(),
    target = await f.target();
  await f.request({ kind: "send", sessionId: target.id, text: "hold original work" });
  await expect.poll(() => f.store.agent(target.id).status).toBe("working");
  await f.control({
    kind: "send",
    sessionId: target.id,
    text: "hold follow-up",
    whenBusy: "queue",
  });
  expect(f.manager.deliveries()[0]?.status).toBe("queued");
  f.providers.at(-1)!.finish();
  await expect.poll(() => f.manager.deliveries()[0]?.status).toBe("working");
  f.providers.at(-1)!.finish();
  await expect.poll(() => f.manager.deliveries()[0]?.status).toBe("done");
});
it("exposes pending approvals without answering them and checks recipient grants on dispatch", async () => {
  const f = await setup(),
    target = await f.target();
  f.store.saveAgent({
    ...f.store.agent(f.source.id),
    supervisorSharing: { revision: f.registry.revision, providers: ["codex"] },
  });
  await expect(
    f.control({ kind: "send", sessionId: target.id, text: "Review", whenBusy: "queue" }),
  ).rejects.toThrow("sharing permission");
  f.store.saveAgent({ ...f.store.agent(f.source.id), supervisorSharing: undefined });
  await f.control({
    kind: "send",
    sessionId: target.id,
    text: "approve this command",
    whenBusy: "queue",
  });
  await expect.poll(() => f.manager.deliveries()[0]?.status).toBe("needs_input");
  expect(f.store.agent(target.id).pending).toHaveLength(1);
  f.manager.request({
    type: "supervisor.request",
    requestId: randomUUID(),
    operation: { kind: "revoke-sharing" },
  });
  await expect(f.control({ kind: "workspaces" })).rejects.toThrow("withdrawn");
});
it("does not replay uncertain mutations after restart", async () => {
  const f = await setup(),
    target = await f.target();
  await f.control({ kind: "send", sessionId: target.id, text: "hold", whenBusy: "queue" });
  const requestId = randomUUID(),
    operation = { kind: "send", sessionId: target.id, text: "Never replay", whenBusy: "queue" };
  const id = randomUUID();
  // Handed to the target, with no result recorded: it may have been delivered.
  f.store.saveSupervisorRecord(`request:${f.source.id}:${requestId}`, {
    sessionId: f.source.id,
    request: { requestId, operation },
    id,
    createdAt: new Date().toISOString(),
    agentRequest: {
      type: "agent.request",
      requestId: id,
      operation: { kind: "send", sessionId: target.id, text: "Never replay" },
    },
  });
  f.restart();
  expect(f.manager.deliveries()[0]?.status).toBe("interrupted");
  await expect(f.manager.control(f.source.id, { requestId, operation })).rejects.toThrow(
    "interrupted",
  );
  expect(
    f.providers.flatMap((p) => p.requests).filter((r) => r.method === "turn/start"),
  ).toHaveLength(1);
});
it("never adopts an existing chat when the model reuses a session ID as its request ID", async () => {
  const f = await setup(),
    existing = await f.target();
  const started = (await f.manager.control(f.source.id, {
    requestId: existing.id,
    operation: { kind: "start", projectId: f.projectId, provider: "claude", name: "Fresh" },
  })) as { sessionId: string };
  expect(started.sessionId).not.toBe(existing.id);
  expect(f.store.agent(started.sessionId)).toMatchObject({ projectId: f.projectId, name: "Fresh" });
  expect(f.store.agent(existing.id).name).toBe(existing.name);
});
it("answers reads from current state even when a request ID repeats, and needs no ID", async () => {
  const f = await setup(),
    target = await f.target(),
    requestId = randomUUID();
  expect(await f.control({ kind: "status" }, requestId)).toMatchObject({ watching: [] });
  await f.control({ kind: "watch", sessionId: target.id, enabled: true });
  expect(await f.control({ kind: "status" }, requestId)).toMatchObject({
    watching: [{ sessionId: target.id }],
  });
  expect(
    await f.manager.control(f.source.id, { operation: { kind: "sessions", offset: 0 } }),
  ).toMatchObject({ sessions: [{ id: target.id }] });
  // Without a request ID a change still happens, once per call.
  await f.manager.control(f.source.id, {
    operation: { kind: "send", sessionId: target.id, text: "First", whenBusy: "queue" },
  });
  await expect.poll(() => f.store.agent(target.id).status).toBe("done");
  expect(f.store.supervisorRecords("request:")).toHaveLength(0);
});
it("limits watches per conversation, makes room from settled chats and lets /clear move on", async () => {
  const f = await setup(),
    target = await f.target();
  await expect.poll(() => f.store.agent(target.id).status).toBe("idle");
  // Saved chats a Supervisor followed, without running a provider for each.
  const followed = (
    supervisorId: string,
    count: number,
    status: "done" | "working",
    explicit = false,
  ) =>
    // One transaction: hundreds of separate writes take several seconds on Windows runners.
    f.store.transaction(() =>
      Array.from({ length: count }, (_, index) => {
        const id = randomUUID();
        f.store.createBackgroundAgent({
          ...f.store.agent(target.id),
          id,
          status,
          updatedAt: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString(),
        });
        f.store.saveSupervisorRecord(`watch:${supervisorId}:${id}`, {
          id: randomUUID(),
          supervisorId,
          sessionId: id,
          enabled: true,
          explicit,
        });
        return id;
      }),
    );
  // Chats the user asked to watch are never dropped to make room, however long idle.
  const asked = followed(f.source.id, 1, "done", true);
  const old = followed(f.source.id, WATCH_LIMIT - 1, "done");
  // At the limit, the chat idle longest makes room.
  await f.control({ kind: "watch", sessionId: target.id, enabled: true });
  expect(f.store.supervisorRecord(`watch:${f.source.id}:${old[0]}`)).toMatchObject({
    enabled: false,
  });
  expect(f.store.supervisorRecord(`watch:${f.source.id}:${asked[0]}`)).toMatchObject({
    enabled: true,
  });
  expect(f.store.keepsAgent(old[1]!)).toBe(false);
  expect(f.store.keepsAgent(f.source.id)).toBe(true);
  await f.request({ kind: "send", sessionId: f.source.id, text: "/clear" });
  await expect.poll(() => f.store.agents().filter((a) => a.supervisor).length).toBe(2);
  const pane = f.store.snapshot().supervisor!.tabs[0]!.nodes[0]!;
  const next = pane.kind === "pane" ? pane.sessionId! : "";
  // The cleared conversation is no longer kept, nor counts against the new one.
  expect(f.store.keepsAgent(f.source.id)).toBe(false);
  expect(f.store.keepsAgent(next)).toBe(true);
  const busy = followed(next, WATCH_LIMIT - 1, "working");
  const watched = followed(next, 1, "done", true);
  expect(f.store.keepsAgent(busy[0]!)).toBe(true);
  await expect(
    f.manager.control(next, { operation: { kind: "watch", sessionId: target.id } }),
  ).rejects.toThrow("Stop watching one first");
  expect(f.store.supervisorRecord(`watch:${next}:${watched[0]}`)).toMatchObject({
    enabled: true,
  });
});
it("prunes old receipts and delivery history on restart and skips streamed text", async () => {
  const f = await setup(),
    target = await f.target();
  const old = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString();
  f.store.saveSupervisorRecord(`request:${randomUUID()}`, { result: "unscoped, older daemon" });
  f.store.saveSupervisorRecord(`request:${f.source.id}:${randomUUID()}`, { createdAt: old });
  const fresh = `request:${f.source.id}:${randomUUID()}`;
  f.store.saveSupervisorRecord(fresh, { createdAt: new Date().toISOString() });
  f.store.saveSupervisorRecord(`watch:${f.source.id}:${randomUUID()}`, { enabled: false });
  f.store.transaction(() => {
    for (let index = 0; index < 300; index++) {
      const id = randomUUID(),
        at = new Date(Date.UTC(2026, 0, 1, 0, 0, index)).toISOString();
      f.store.saveSupervisorRecord("delivery:" + id, {
        id,
        supervisorId: f.source.id,
        sessionId: target.id,
        projectId: f.projectId,
        text: "Earlier work",
        status: "done",
        createdAt: at,
        updatedAt: at,
      });
    }
  });
  f.restart();
  expect(f.store.supervisorRecords("request:")).toHaveLength(1);
  expect(f.store.supervisorRecord(fresh)).toBeDefined();
  expect(f.store.supervisorRecords("watch:")).toHaveLength(0);
  expect(f.store.supervisorRecords("delivery:")).toHaveLength(256);
  expect(f.manager.deliveries()).toHaveLength(128);
  // Streamed reply text reads neither deliveries nor the chat's saved state.
  const item = {
    ...f.store.agentConversation(target.id).items[0]!,
    sessionId: target.id,
    kind: "assistant" as const,
  };
  const reads = vi.spyOn(f.store, "supervisorRecords"),
    agents = vi.spyOn(f.store, "agent");
  f.manager.observe({ type: "agent.item", item });
  expect(reads.mock.calls.filter(([prefix]) => prefix !== "watch:")).toEqual([]);
  expect(agents).not.toHaveBeenCalled();
  // Once a chat is known to be working, its streamed text reads nothing at all.
  f.manager.observe({
    type: "agent.state",
    agent: { ...f.store.agent(target.id), status: "working" },
  });
  reads.mockClear();
  agents.mockClear();
  f.manager.observe({ type: "agent.item", item });
  expect(reads).not.toHaveBeenCalled();
  expect(agents).not.toHaveBeenCalled();
});
it("searches a history longer than one slice without blocking", async () => {
  const f = await setup(),
    target = await f.target(),
    other = await f.target();
  const item = (sessionId: string, index: number, text: string) =>
    f.store.saveAgentItem({
      id: `bulk:${index}`,
      sessionId,
      turnId: "bulk",
      position: 0,
      revision: 0,
      kind: "assistant",
      title: "",
      text,
      detail: "",
      status: "completed",
      createdAt: new Date().toISOString(),
    });
  // One transaction: saving 4,500 items one by one takes over a minute on Windows runners.
  const database = new DatabaseSync(join(f.directory, "workspace.sqlite"));
  database.exec("BEGIN");
  const insert = database.prepare(
    "INSERT INTO agent_items (session_id, item_id, item) VALUES (?, ?, ?)",
  );
  for (let index = 0; index < 4500; index++)
    insert.run(
      other.id,
      `bulk:${index}`,
      JSON.stringify({ kind: "assistant", text: "Unrelated progress " + index }),
    );
  // Retired chats leave positions unused: a gap of fifty million must not cost a slice per range.
  database.exec("UPDATE sqlite_sequence SET seq = seq + 50000000 WHERE name = 'agent_items'");
  database.exec("COMMIT");
  database.close();
  item(target.id, 4500, "The flaky Payment Webhook test");
  const yields = vi.spyOn(globalThis, "setImmediate");
  expect([...(await f.store.searchAgentText("payment webhook"))]).toEqual([target.id]);
  expect(yields.mock.calls.length).toBeLessThanOrEqual(3);
});
it("reports the permission mode each chat runs in, including a harness's own", async () => {
  const f = await setup(),
    target = await f.target();
  expect(await f.control({ kind: "capabilities" })).toMatchObject({ permissions: "default" });
  f.store.saveAgent({
    ...f.store.agent(f.source.id),
    settings: { model: null, effort: null, mode: "full-access" },
  });
  const claude = f.store.agent(target.id);
  f.store.saveAgent({
    ...claude,
    settings: { ...claude.settings!, mode: "default", nativeMode: "bypassPermissions" },
    controls: {
      ...claude.controls!,
      modes: [{ id: "bypassPermissions", label: "Bypass permissions" }],
    },
  });
  expect(await f.control({ kind: "capabilities" })).toMatchObject({
    permissions: "full-access",
  });
  expect(await f.control({ kind: "sessions", offset: 0 })).toMatchObject({
    sessions: [{ id: target.id, permissions: "Bypass permissions (bypassPermissions)" }],
  });
});
it("steers a just-sent turn once it has started, and reports how the instruction went", async () => {
  const f = await setup(),
    target = await f.target();
  await f.request({ kind: "send", sessionId: target.id, text: "hold long essay" });
  await expect.poll(() => f.store.agent(target.id).turnId?.startsWith("pending:")).toBe(false);
  const started = f.store.agent(target.id);
  // The moment between sending and the provider starting the turn.
  f.store.saveAgent({ ...started, turnId: "pending:" + randomUUID() });
  const requests = vi.spyOn(f.agents, "request");
  const steering = f.control({
    kind: "send",
    sessionId: target.id,
    text: "Make it about multiplication",
    whenBusy: "steer",
  });
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(requests.mock.calls.filter(([r]) => r.operation.kind === "steer")).toEqual([]);
  f.store.saveAgent({ ...f.store.agent(target.id), turnId: started.turnId });
  expect(await steering).toMatchObject({ delivered: "steered" });
  expect(
    requests.mock.calls.find(([r]) => r.operation.kind === "steer")?.[0].operation,
  ).toMatchObject({ turnId: started.turnId });
  f.providers.at(-1)!.finish();
  await expect.poll(() => f.store.agent(target.id).status).toBe("done");
  // With nothing left to steer, the instruction simply starts the next turn.
  expect(
    await f.control({ kind: "send", sessionId: target.id, text: "Summarize", whenBusy: "steer" }),
  ).toMatchObject({ delivered: "sent" });
});
it("lets Supervisor use its own tool without asking while its other tools still ask", async () => {
  const f = await setup();
  const changed = await f.request({
    kind: "switch-provider",
    sessionId: f.source.id,
    provider: "claude",
    model: null,
    expectedRevision: f.store.agent(f.source.id).revision,
  });
  if (changed.outcome.status !== "ok") throw new Error("Could not switch to Claude Code");
  const id = changed.outcome.conversation.agent.id;
  await expect.poll(() => f.store.agent(id).status).toBe("idle");
  await f.request({ kind: "send", sessionId: id, text: "hold while coordinating" });
  await expect.poll(() => f.store.agent(id).turnId?.startsWith("pending:")).toBe(false);
  const provider = f.providers.at(-1)!;
  const ask = (reason: string) =>
    provider.onRequest(
      "item/commandExecution/requestApproval",
      {
        threadId: f.store.agent(id).threadId,
        turnId: f.store.agent(id).turnId,
        reason,
        command: "{}",
        availableDecisions: ["accept", "decline", "cancel"],
      },
      randomUUID(),
    );
  expect(await ask("mcp__concors-supervisor__concors_control")).toMatchObject({
    decision: "accept",
  });
  expect(f.store.agent(id).pending).toEqual([]);
  void ask("Bash").catch(() => undefined);
  await expect
    .poll(() => f.store.agent(id).pending.map((p) => p.summary))
    .toEqual([expect.stringContaining("Bash")]);
});
it("limits unfinished deliveries per conversation and bounds their history while running", async () => {
  const f = await setup(),
    target = await f.target();
  // Deliveries as the manager records them while the daemon runs.
  const record = (supervisorId: string, status: "queued" | "done", index: number) => {
    const at = new Date(Date.UTC(2026, 0, 1, 0, 0, index)).toISOString();
    (f.manager as unknown as { saveDelivery(d: SupervisorDelivery): void }).saveDelivery({
      id: randomUUID(),
      supervisorId,
      sessionId: target.id,
      projectId: f.projectId,
      text: "Earlier work",
      status,
      createdAt: at,
      updatedAt: at,
    });
  };
  // A conversation cleared earlier left 64 deliveries unfinished.
  const earlier = randomUUID();
  // One transaction: hundreds of separate writes take several seconds on Windows runners.
  f.store.transaction(() => {
    for (let index = 0; index < 64; index++) record(earlier, "queued", index);
    for (let index = 0; index < 300; index++) record(f.source.id, "done", 100 + index);
  });
  expect(
    (f.store.supervisorRecords("delivery:") as { status: string }[]).filter(
      (d) => d.status === "done",
    ),
  ).toHaveLength(256);
  await f.control({
    kind: "send",
    sessionId: target.id,
    text: "Still possible",
    whenBusy: "queue",
  });
  f.store.transaction(() => {
    for (let index = 0; index < 64; index++) record(f.source.id, "queued", 500 + index);
  });
  await expect(
    f.control({ kind: "send", sessionId: target.id, text: "One too many", whenBusy: "queue" }),
  ).rejects.toThrow("Wait for existing delegated work");
});
it("runs again a send that stopped before anything left the daemon", async () => {
  const f = await setup(),
    target = await f.target(),
    requestId = randomUUID(),
    operation = { kind: "send", sessionId: target.id, text: "Retry me", whenBusy: "steer" };
  // Stopped while waiting for a turn to start: the receipt has no request for the target yet.
  f.store.saveSupervisorRecord(`request:${f.source.id}:${requestId}`, {
    sessionId: f.source.id,
    request: { requestId, operation },
    id: randomUUID(),
    createdAt: new Date().toISOString(),
  });
  f.restart();
  expect(await f.manager.control(f.source.id, { requestId, operation })).toMatchObject({
    delivered: "sent",
  });
  await expect.poll(() => f.store.agent(target.id).status).toBe("done");
  expect(
    f.providers.flatMap((p) => p.requests).filter((r) => r.method === "turn/start"),
  ).toHaveLength(1);
});
it("briefs each session's latest reply for Overview without reaching a model", async () => {
  const f = await setup(),
    target = await f.target();
  await f.request({ kind: "send", sessionId: target.id, text: "Summarize the release" });
  await expect.poll(() => f.store.agent(target.id).status).toBe("done");
  const calls = f.providers.flatMap((p) => p.requests).length;
  const result = f.manager.request({
    type: "supervisor.request",
    requestId: randomUUID(),
    operation: { kind: "briefs", sessionIds: [target.id, f.source.id, randomUUID()] },
  });
  if (result.outcome.status !== "ok") throw new Error(result.outcome.message);
  // Supervisor's own conversation and unknown sessions are left out.
  expect(result.outcome.briefs).toEqual([
    {
      sessionId: target.id,
      turnId: f.store.agent(target.id).turnId,
      prompt: "Summarize the release",
      reply: expect.stringMatching(/\S/),
      files: 0,
    },
  ]);
  expect(f.providers.flatMap((p) => p.requests)).toHaveLength(calls);
});
it("authenticates the local bridge and refuses browser origins and oversized bodies", async () => {
  const f = await setup(),
    tools = new SupervisorTools();
  await tools.start(f.manager);
  cleanups.push(() => tools.close());
  expect(tools.context(await f.target())).toEqual({});
  const context = tools.context(f.source),
    url = context.env!["CONCORS_CONTROL_URL"]!;
  const headers = {
    Authorization: `Bearer ${context.env!["CONCORS_CONTROL_TOKEN"]}`,
    "Content-Type": "application/json",
  };
  const body = JSON.stringify({ requestId: randomUUID(), operation: { kind: "workspaces" } });
  expect((await fetch(url, { method: "POST", body })).status).toBe(401);
  expect(
    (
      await fetch(url, {
        method: "POST",
        headers: { ...headers, Origin: "https://example.com" },
        body,
      })
    ).status,
  ).toBe(401);
  const valid = await fetch(url, { method: "POST", headers, body });
  expect(valid.status).toBe(200);
  expect(await valid.json()).toMatchObject({ workspaces: [{ id: f.projectId }] });
  expect((await fetch(url, { method: "POST", headers, body: "x".repeat(65537) })).status).toBe(413);
});

it("tells Supervisor to leave notices unrepeated and to route questions through the ask tool", async () => {
  const f = await setup(),
    tools = new SupervisorTools();
  await tools.start(f.manager);
  cleanups.push(() => tools.close());
  const instructions = tools.context(f.source).instructions ?? "";
  expect(instructions).toContain("do not repeat, quote or summarise what a notice shows");
  expect(instructions).toContain("Tool approvals can be answered here or in that chat");
  expect(instructions).toContain("Claude Code: AskUserQuestion; OpenCode: question");
  expect(instructions).toContain("not to end its reply with a question");
  // Agents lead with what they need and why, so the first lines a person sees decide it.
  expect(instructions).toContain(
    "its message must open with one or two plain sentences saying what it needs from the person and why, and what it will do next if they agree",
  );
  expect(instructions).toContain(
    "its reply must open with one or two sentences on what was done and anything the person must do",
  );
  expect(instructions).toContain("do not paste file contents, commands or the agent's question");
  // The safety rules stay as written.
  expect(instructions).toContain(
    "Never accept another agent's approvals or questions or change its account.",
  );
  expect(instructions).toContain("State sent/queued/completed only when tool receipts say so.");
});

it("tells Supervisor to keep its own replies short and plain, leading with the answer", async () => {
  const f = await setup(),
    tools = new SupervisorTools();
  await tools.start(f.manager);
  cleanups.push(() => tools.close());
  for (const instructions of [
    tools.context(f.source).instructions ?? "",
    tools.context(f.source, { name: "Builder", role: "Engineer" }).instructions ?? "",
  ]) {
    expect(instructions).toContain(REPLY_STYLE);
    expect(instructions).toContain(
      "no file paths, lists of file names or code unless the person asks for them",
    );
    expect(instructions).toContain("Lead with the answer or decision and the reason for it");
    expect(instructions).toContain("at most a short paragraph unless the person asks for detail");
    expect(instructions).toContain("You can still link a chat.");
    // Its links stay.
    expect(instructions).toContain("link [its name](concors://session/<sessionId>)");
  }
});

it("tells every bot to do workspace work in a named chat it starts there and watches", async () => {
  const f = await setup(),
    tools = new SupervisorTools();
  await tools.start(f.manager);
  cleanups.push(() => tools.close());
  const team = [{ id: randomUUID(), name: "Checker", role: "Reviewer" }];
  // The original Supervisor too, in words for the person alone: it has no bots to hand work to.
  const original = tools.context(f.source, undefined, team).instructions ?? "";
  expect(original).toContain(workspaceWorkInstructions(f.source.provider, false));
  expect(original).not.toContain("it is a task like any other");
  for (const instructions of [
    original,
    tools.context(f.source, { name: "Builder", role: "Engineer" }, team).instructions ?? "",
  ]) {
    expect(instructions).toContain("happens in a chat you start in that workspace with start(");
    expect(instructions).toContain(
      'Name the chat after the task in a few words, for example "Fix cart total"',
    );
    expect(instructions).toContain(
      "A follow-up on the same task goes to the chat you already started for it",
    );
    expect(instructions).toContain("a new task gets a new chat");
    expect(instructions).toContain("including any request to ask first");
    expect(instructions).not.toContain("You can do ordinary agent work");
  }
  // A bot's hand-off is a task: its chat finishes before the reply goes back.
  const asBot = tools.context(f.source, { name: "Builder" }, team).instructions ?? "";
  expect(asBot).toContain(workspaceWorkInstructions(f.source.provider));
  expect(asBot).toContain("it is a task like any other");
  expect(asBot).toContain("wait for that chat to finish");
});

it("refuses a write into a workspace from a bot's own conversation, and allows a read", async () => {
  const f = await setup(),
    tools = new SupervisorTools();
  await tools.start(f.manager);
  cleanups.push(() => tools.close());
  const workspace = f.store.snapshot().projects[0]!;
  const own = join(tmpdir(), "concors-bot-own");
  const refuse = tools.context(f.source, { name: "Builder" }, [], {
    cwd: own,
    snapshot: () => f.store.snapshot(),
  }).refuse!;
  const message = `Start a chat in ${workspace.name} for this work.`;
  for (const [tool, input] of [
    ["Write", { file_path: join(workspace.directory, "haiku.txt"), content: "x" }],
    ["Edit", { file_path: join(workspace.directory, "src", "app.ts") }],
    ["MultiEdit", { file_path: join(workspace.directory, "a.md") }],
    ["NotebookEdit", { notebook_path: join(workspace.directory, "n.ipynb") }],
    // A relative path from its own folder that climbs into the workspace.
    ["Write", { file_path: relative(own, join(workspace.directory, "b.md")) }],
  ] as const)
    expect(refuse(tool, input)).toBe(message);
  // Reading a workspace's files stays allowed, as does writing in its own folder or elsewhere.
  expect(refuse("Read", { file_path: join(workspace.directory, "haiku.txt") })).toBeUndefined();
  expect(refuse("Grep", { pattern: "x", path: workspace.directory })).toBeUndefined();
  expect(refuse("Write", { file_path: join(own, "plan.md") })).toBeUndefined();
  expect(refuse("Write", { file_path: "notes.md" })).toBeUndefined();
  // A folder that only starts like the workspace's is not inside it.
  expect(refuse("Write", { file_path: `${workspace.directory}-copy/x.md` })).toBeUndefined();
  // Without a workspace to guard, nothing is refused.
  expect(tools.context(f.source).refuse).toBeUndefined();
});

it("negotiates the native MCP contract and executes the same authenticated operations", async () => {
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { StreamableHTTPClientTransport } =
    await import("@modelcontextprotocol/sdk/client/streamableHttp.js");
  const f = await setup(),
    bridge = new SupervisorTools();
  await bridge.start(f.manager);
  cleanups.push(() => bridge.close());
  const context = bridge.context(f.source);
  const client = new Client({ name: "supervisor-test", version: "1.0.0" });
  cleanups.push(() => client.close());
  if (!context.mcp || context.mcp.type === "stdio") throw new Error("Expected HTTP MCP");
  const transport = new StreamableHTTPClientTransport(new URL(context.mcp.url), {
    requestInit: { headers: context.mcp.headers ?? {} },
  });
  await client.connect(transport as Parameters<typeof client.connect>[0]);
  expect((await client.listTools()).tools.map((t) => t.name)).toEqual(["concors_control"]);
  const result = await client.callTool({
    name: "concors_control",
    arguments: { requestId: randomUUID(), operation: { kind: "workspaces" } },
  });
  expect(result.isError).not.toBe(true);
  expect(JSON.stringify(result.content)).toContain(f.projectId);
});

it("keeps local selection when opening a delegated chat and requires workspace versions", async () => {
  const f = await setup(),
    target = await f.target();
  const selection = f.store.snapshot().selection;
  await f.control({ kind: "open-session", sessionId: target.id });
  expect(f.store.snapshot().selection).toEqual(selection);
  expect(f.store.snapshot().projects[0]!.tabs).toHaveLength(1);
  const project = f.store.snapshot().projects[0]!;
  const result = await f.control({
    kind: "workspace",
    command: {
      type: "workspace.command",
      commandId: randomUUID(),
      epoch: f.store.snapshot().epoch,
      operation: {
        kind: "project.rename",
        projectId: project.id,
        name: "Renamed",
        expectedVersion: project.version + 1,
      },
    },
  });
  expect(result).toMatchObject({ outcome: { status: "rejected" } });
  expect(f.store.snapshot().projects[0]!.name).toBe("App");
});

it("keeps queued delegation paused when iOS permission is withdrawn before delivery", async () => {
  const f = await setup(),
    target = await f.target();
  await f.request({ kind: "send", sessionId: target.id, text: "hold original" });
  await f.control({ kind: "send", sessionId: target.id, text: "Do this later", whenBusy: "queue" });
  f.manager.request({
    type: "supervisor.request",
    requestId: randomUUID(),
    operation: { kind: "revoke-sharing" },
  });
  f.providers.at(-1)!.finish();
  await expect.poll(() => f.store.agent(target.id).queuePaused).toBe(true);
  expect(
    f.providers.flatMap((p) => p.requests).filter((r) => r.method === "turn/start"),
  ).toHaveLength(1);
  expect(f.store.agent(target.id).error).toContain("sharing permission");
});

it("can send after changing harness and restores the earlier Supervisor conversation", async () => {
  const f = await setup();
  const changed = await f.request({
    kind: "switch-provider",
    sessionId: f.source.id,
    provider: "claude",
    model: null,
    expectedRevision: f.store.agent(f.source.id).revision,
  });
  expect(changed.outcome.status).toBe("ok");
  if (changed.outcome.status !== "ok") throw new Error(changed.outcome.message);
  const id = changed.outcome.conversation.agent.id;
  await expect.poll(() => f.store.agent(id).status).toBe("idle");
  const sent = await f.request({ kind: "send", sessionId: id, text: "Review this workspace" });
  expect(sent.outcome.status).toBe("ok");
  await expect.poll(() => f.store.agent(id).status).toBe("done");
  await expect(f.control({ kind: "workspaces" })).rejects.toThrow("no longer selected");
  const restored = await f.request({
    kind: "switch-provider",
    sessionId: id,
    provider: "codex",
    model: null,
    expectedRevision: f.store.agent(id).revision,
  });
  expect(restored.outcome).toMatchObject({
    status: "ok",
    conversation: { agent: { id: f.source.id, supervisor: true } },
  });
  expect(
    (await f.request({ kind: "send", sessionId: f.source.id, text: "Read the results" })).outcome
      .status,
  ).toBe("ok");
});

it("persists the binding across reopening and protects Supervisor stores from older daemons", async () => {
  const directory = await mkdtemp(join(tmpdir(), "concors-supervisor-migration-"));
  const path = join(directory, "workspace.sqlite");
  let store = new WorkspaceStore(path);
  const database = new DatabaseSync(path);
  try {
    expect(database.prepare("PRAGMA user_version").get()?.["user_version"]).toBe(4);
    const project = store.ensureSupervisor();
    expect(database.prepare("PRAGMA user_version").get()?.["user_version"]).toBe(5);
    store.close();
    store = new WorkspaceStore(path);
    expect(store.ensureSupervisor()).toEqual(project);
    expect(store.snapshot().projects).toEqual([]);
    expect(database.prepare("PRAGMA user_version").get()?.["user_version"]).toBe(5);
  } finally {
    database.close();
    store.close();
    await rm(directory, { recursive: true, force: true });
  }
});

it("reports the approval blocking a queued instruction, with its command and chat link", async () => {
  const f = await setup(),
    target = await f.target();
  await f.request({ kind: "send", sessionId: target.id, text: "approve original work" });
  await expect.poll(() => f.store.agent(target.id).pending.length).toBe(1);
  const pending = f.store.agent(target.id).pending[0]!;
  await f.control({
    kind: "send",
    sessionId: target.id,
    text: "Review after this",
    whenBusy: "queue",
  });
  expect(f.manager.deliveries()[0]?.status).toBe("queued");
  const notices = f.store
    .agentConversation(f.source.id)
    .items.filter((i) => i.title === "Agent needs your input");
  expect(notices).toHaveLength(1);
  expect(notices[0]?.text).toContain("needs your approval");
  expect(notices[0]?.text).toContain("echo test");
  // The app answers a tool's approval under this message, so it says so.
  expect(notices[0]?.text).toContain("Answer it here or in that chat.");
  expect(notices[0]?.text).toContain(`concors://session/${target.id}`);
  expect(notices[0]?.text).toContain("queued behind it");
  expect(f.store.agent(target.id).pending[0]?.id).toBe(pending.id);
  expect(await f.control({ kind: "status" })).toMatchObject({
    watching: [{ sessionId: target.id, pending: [{ id: pending.id, kind: "approval" }] }],
  });
});

it("watches existing work, waits on native events and copies the final reply without another prompt", async () => {
  const f = await setup(),
    target = await f.target();
  await f.request({ kind: "send", sessionId: target.id, text: "hold game logic" });
  await f.control({ kind: "watch", sessionId: target.id, enabled: true });
  const count = f.providers
    .flatMap((p) => p.requests)
    .filter((r) => r.method === "turn/start").length;
  const waiting = f.control({ kind: "wait", sessionIds: [target.id], timeoutMs: 1000 });
  f.providers.at(-1)!.emit("item/completed", {
    item: {
      id: "final-game-reply",
      type: "agentMessage",
      text: "Game logic is ready: 4 levels and score tracking.",
    },
  });
  f.providers.at(-1)!.finish();
  expect(await waiting).toMatchObject({
    timedOut: false,
    sessions: [
      {
        sessionId: target.id,
        status: "done",
        reply: { text: "Game logic is ready: 4 levels and score tracking." },
      },
    ],
  });
  await expect
    .poll(() =>
      f.store
        .agentConversation(f.source.id)
        .items.some((i) => i.title === "Agent result" && i.text.includes("4 levels")),
    )
    .toBe(true);
  f.restart();
  expect(await f.control({ kind: "status" })).toMatchObject({
    watching: [{ sessionId: target.id, status: "done" }],
  });
  f.manager.observe({ type: "agent.state", agent: f.store.agent(target.id) });
  expect(
    f.store.agentConversation(f.source.id).items.filter((i) => i.title === "Agent result"),
  ).toHaveLength(1);
  expect(
    f.providers.flatMap((p) => p.requests).filter((r) => r.method === "turn/start"),
  ).toHaveLength(count);
});

it("reports each distinct approval in a turn and stops reporting after unwatch", async () => {
  const f = await setup(),
    target = await f.target();
  await f.control({ kind: "watch", sessionId: target.id, enabled: true });
  await f.request({ kind: "send", sessionId: target.id, text: "hold game review" });
  const turnId = f.store.agent(target.id).turnId!;
  const pending = (id: string) => ({
    id,
    turnId,
    kind: "approval" as const,
    title: "Run checks",
    summary: "node --test",
    detail: "",
    decisions: ["accept" as const],
    questions: [],
  });
  for (const id of [randomUUID(), randomUUID()]) {
    f.store.saveAgent({
      ...f.store.agent(target.id),
      status: "needs_input",
      pending: [pending(id)],
    });
    f.manager.observe({ type: "agent.state", agent: f.store.agent(target.id) });
  }
  expect(
    f.store.agentConversation(f.source.id).items.filter((i) => i.id.includes(":input:")),
  ).toHaveLength(2);
  await f.control({ kind: "watch", sessionId: target.id, enabled: false });
  f.store.saveAgent({
    ...f.store.agent(target.id),
    status: "needs_input",
    pending: [pending(randomUUID())],
  });
  f.manager.observe({ type: "agent.state", agent: f.store.agent(target.id) });
  expect(
    f.store.agentConversation(f.source.id).items.filter((i) => i.id.includes(":input:")),
  ).toHaveLength(2);
});

it("bounds waits and rechecks sharing before returning deferred context", async () => {
  const f = await setup(),
    target = await f.target();
  await f.request({ kind: "send", sessionId: target.id, text: "hold game rendering" });
  expect(await f.control({ kind: "wait", sessionIds: [target.id], timeoutMs: 1 })).toMatchObject({
    timedOut: true,
    sessions: [{ status: "working" }],
  });
  const waiting = f.control({ kind: "wait", sessionIds: [target.id], timeoutMs: 20 });
  f.manager.request({
    type: "supervisor.request",
    requestId: randomUUID(),
    operation: { kind: "revoke-sharing" },
  });
  await expect(waiting).rejects.toThrow("withdrawn");
});

it("starts named chats in background tabs without stealing the user's selection", async () => {
  const f = await setup();
  const selection = f.store.snapshot().selection;
  const result = (await f.control({
    kind: "start",
    projectId: f.projectId,
    provider: "claude",
    name: "Game logic",
    open: true,
  })) as { sessionId: string };
  const project = f.store.snapshot().projects.find((p) => p.id === f.projectId)!;
  expect(project.tabs).toHaveLength(1);
  expect(project.tabs[0]?.name).toBe("Game logic");
  expect(
    project.tabs[0]?.nodes.some((n) => n.kind === "pane" && n.sessionId === result.sessionId),
  ).toBe(true);
  expect(f.store.snapshot().selection).toEqual(selection);
  expect(f.store.agent(result.sessionId).settings?.mode).toBe("default");
});

it("applies delegated settings to the first turn and updates only the requested chat fields", async () => {
  const f = await setup();
  const source = f.store.agent(f.source.id);
  await f.request({
    kind: "configure",
    sessionId: source.id,
    expectedRevision: source.revision,
    settings: { model: null, effort: null, mode: "full-access", delegateApprovals: true },
  });
  const remembered = f.store.agentDefaults("codex");
  expect(remembered?.delegateApprovals).toBeUndefined();
  const created = (await f.control({
    kind: "start",
    projectId: f.projectId,
    provider: "codex",
    model: "fixture",
    effort: "high",
    mode: "full-access",
    open: false,
  })) as { sessionId: string };
  expect(created).toMatchObject({ model: "fixture", effort: "high", permissions: "full-access" });
  await f.control({
    kind: "send",
    sessionId: created.sessionId,
    text: "Use the selected settings",
  });
  await expect.poll(() => f.store.agent(created.sessionId).status).toBe("done");
  expect(f.providers.at(-1)?.requests).toContainEqual(
    expect.objectContaining({
      method: "turn/start",
      params: expect.objectContaining({
        model: "fixture",
        effort: "high",
        approvalPolicy: "never",
        sandboxPolicy: { type: "dangerFullAccess" },
      }),
    }),
  );
  const request = { kind: "configure", sessionId: created.sessionId, effort: null } as const;
  const requestId = randomUUID();
  const updated = await f.control(request, requestId);
  expect(await f.control(request, requestId)).toEqual(updated);
  expect(updated).toMatchObject({ model: "fixture", effort: null, permissions: "full-access" });
  await f.control({ kind: "configure", sessionId: created.sessionId, mode: "default" });
  expect(f.store.agent(created.sessionId).settings).toMatchObject({
    model: "fixture",
    effort: null,
    mode: "default",
  });
  expect(f.store.agentDefaults("codex")).toEqual(remembered);
  await f.control({ kind: "send", sessionId: created.sessionId, text: "approve this command" });
  await expect.poll(() => f.store.agent(created.sessionId).pending.length).toBe(1);
  await expect(
    f.control({ kind: "configure", sessionId: created.sessionId, mode: "full-access" }),
  ).rejects.toThrow("Wait until the chat is idle");
  expect(f.store.agent(created.sessionId).pending).toHaveLength(1);
});

it("rejects approval escalation beyond Supervisor's mode and validates supported effort", async () => {
  const f = await setup();
  const start = {
    kind: "start",
    projectId: f.projectId,
    provider: "codex",
    model: "fixture",
    open: false,
  } as const;
  const setSupervisorMode = (mode: "default" | "full-access", delegateApprovals: boolean) =>
    f.request({
      kind: "configure",
      sessionId: f.source.id,
      expectedRevision: f.store.agent(f.source.id).revision,
      settings: { model: null, effort: null, mode, delegateApprovals },
    });
  await setSupervisorMode("full-access", false);
  await expect(f.control({ ...start, mode: "full-access" })).rejects.toThrow(
    "Enable approval delegation",
  );
  expect(f.store.agents()).toHaveLength(1);
  const { sessionId } = (await f.control(start)) as { sessionId: string };
  await expect(f.control({ kind: "configure", sessionId, mode: "full-access" })).rejects.toThrow(
    "Enable approval delegation",
  );
  await setSupervisorMode("default", true);
  await expect(f.control({ kind: "configure", sessionId, mode: "full-access" })).rejects.toThrow(
    "higher approval mode",
  );
  await expect(f.control({ kind: "configure", sessionId, effort: "unsupported" })).rejects.toThrow(
    "thinking effort is not supported",
  );
  await expect(f.control({ ...start, effort: "unsupported" })).rejects.toThrow(
    "thinking effort is not supported",
  );
  expect(f.store.agents()).toHaveLength(2);
  expect(f.store.agent(sessionId).settings?.mode).toBe("default");
  expect(f.store.agent(sessionId).settings?.effort).toBeNull();
});

it.each([false, true])(
  "rechecks the approval grant after startup (queued work: %s)",
  async (queueWork) => {
    const f = await setup();
    const setDelegation = (delegateApprovals: boolean) =>
      f.request({
        kind: "configure",
        sessionId: f.source.id,
        expectedRevision: f.store.agent(f.source.id).revision,
        settings: { model: null, effort: null, mode: "full-access", delegateApprovals },
      });
    await setDelegation(true);
    let release: (() => void) | undefined;
    const ready = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.spyOn(TestAgentProvider.prototype, "initialize").mockImplementationOnce(() => ready);
    const starting = f.control({
      kind: "start",
      projectId: f.projectId,
      provider: "codex",
      mode: "full-access",
    });
    const rejected = expect(starting).rejects.toThrow("Enable approval delegation");
    try {
      await expect.poll(() => f.store.agents().length).toBe(2);
      const provisional = f.store.agents().find((agent) => agent.id !== f.source.id);
      if (queueWork && provisional)
        expect(
          (
            await f.request({
              kind: "queue-add",
              sessionId: provisional.id,
              text: "Keep this prompt if startup fails",
            })
          ).outcome.status,
        ).toBe("ok");
      await setDelegation(false);
    } finally {
      release?.();
    }
    await rejected;
    const worker = f.store.agents().find((agent) => agent.id !== f.source.id);
    if (queueWork)
      expect(worker).toMatchObject({
        status: "failed",
        settings: { mode: "default" },
        queue: [{ text: "Keep this prompt if startup fails" }],
      });
    else expect(worker).toBeUndefined();
    expect(f.store.snapshot().projects[0]?.tabs).toHaveLength(0);
  },
);

it("does not retire another chat to reserve a start with unvalidated settings", async () => {
  const f = await setup();
  const worker = await f.target();
  while (f.store.agents().length < AGENT_SESSION_LIMIT)
    f.store.createBackgroundAgent({ ...worker, id: randomUUID(), threadId: null });
  const existing = f.store.agents().map(({ id }) => id);
  await expect(
    f.control({
      kind: "start",
      projectId: f.projectId,
      provider: "codex",
      effort: "high",
    }),
  ).rejects.toThrow("Free a slot");
  expect(f.store.agents().map(({ id }) => id)).toEqual(existing);
});

it("can wait for an existing approval to be answered without answering it", async () => {
  const f = await setup(),
    target = await f.target();
  await f.control({
    kind: "send",
    sessionId: target.id,
    text: "approve test run",
    whenBusy: "queue",
  });
  await expect.poll(() => f.store.agent(target.id).pending.length).toBe(1);
  const pending = f.store.agent(target.id).pending[0]!;
  let returned = false;
  const waiting = f
    .control({ kind: "wait", sessionIds: [target.id], timeoutMs: 2000, on: "change" })
    .then((result) => {
      returned = true;
      return result;
    });
  await new Promise((resolve) => setTimeout(resolve, 10));
  expect(returned).toBe(false);
  expect(f.store.agent(target.id).pending).toHaveLength(1);
  await f.request({
    kind: "respond",
    sessionId: target.id,
    pendingId: pending.id,
    decision: "accept",
  });
  expect(await waiting).toMatchObject({
    timedOut: false,
    sessions: [{ sessionId: target.id, pending: [] }],
  });
});

it("summarizes file approvals without copying generated source into the Supervisor chat", async () => {
  const f = await setup(),
    target = await f.target();
  await f.request({ kind: "send", sessionId: target.id, text: "hold game UI" });
  // Inject the approval into the started turn, not the placeholder its start replaces.
  await expect.poll(() => f.store.agent(target.id).turnId?.startsWith("pending:")).toBe(false);
  const info = f.store.agent(target.id);
  const pending = {
    id: randomUUID(),
    turnId: info.turnId!,
    kind: "approval" as const,
    title: "Allow command execution?",
    summary: '{"file_path":"/tmp/style.css","content":"' + "body".repeat(1200),
    detail: JSON.stringify({
      reason: "Write",
      command:
        JSON.stringify({ file_path: "/tmp/style.css", content: "generated source".repeat(500) }) +
        "\nWrite",
    }),
    decisions: ["accept" as const],
    questions: [],
  };
  f.store.saveAgent({ ...info, status: "needs_input", pending: [pending] });
  await f.control({ kind: "watch", sessionId: target.id, enabled: true });
  const notice = f.store
    .agentConversation(f.source.id)
    .items.find((i) => i.title === "Agent needs your input");
  expect(notice?.text).toContain("Write style.css");
  expect(notice?.text).not.toContain("generated source");
  expect(notice?.text.length).toBeLessThan(600);
});

it("lets the user stop watching a chat after its workspace was removed", async () => {
  const f = await setup(),
    target = await f.target();
  await f.control({ kind: "watch", sessionId: target.id, enabled: true });
  const project = f.store.snapshot().projects[0]!;
  expect(
    f.store.execute({
      type: "workspace.command",
      commandId: randomUUID(),
      epoch: f.store.snapshot().epoch,
      operation: {
        kind: "project.remove",
        projectId: project.id,
        expectedVersion: project.version,
      },
    }).result.outcome.status,
  ).toBe("accepted");
  expect(await f.control({ kind: "status" })).toMatchObject({ watching: [] });
  expect(await f.control({ kind: "watch", sessionId: target.id, enabled: false })).toMatchObject({
    watching: false,
  });
});

it("keeps the daemon running when a waited-on chat's workspace is removed mid-wait", async () => {
  const f = await setup(),
    target = await f.target();
  await f.request({ kind: "send", sessionId: target.id, text: "hold long work" });
  await expect.poll(() => f.store.agent(target.id).status).toBe("working");
  const waiting = f.control({
    kind: "wait",
    sessionIds: [target.id],
    timeoutMs: 5000,
    on: "change",
  });
  const project = f.store.snapshot().projects[0]!;
  f.store.execute({
    type: "workspace.command",
    commandId: randomUUID(),
    epoch: f.store.snapshot().epoch,
    operation: { kind: "project.remove", projectId: project.id, expectedVersion: project.version },
  });
  // The worker's next lifecycle event wakes the wait; it used to throw out of the event dispatch.
  f.providers.at(-1)!.finish();
  expect(await waiting).toMatchObject({
    timedOut: false,
    sessions: [{ sessionId: target.id, status: "unavailable" }],
  });
});

it("clears the approval notice when the user answers and the worker resumes", async () => {
  const f = await setup(),
    target = await f.target();
  await f.control({
    kind: "send",
    sessionId: target.id,
    text: "approve the game tests",
    whenBusy: "queue",
  });
  await expect.poll(() => f.store.agent(target.id).pending.length).toBe(1);
  const pending = f.store.agent(target.id).pending[0]!;
  await expect
    .poll(() =>
      f.store
        .agentConversation(f.source.id)
        .items.some((i) => i.text.includes("needs your approval")),
    )
    .toBe(true);
  await f.request({
    kind: "respond",
    sessionId: target.id,
    pendingId: pending.id,
    decision: "accept",
  });
  await expect
    .poll(() =>
      f.store
        .agentConversation(f.source.id)
        .items.some(
          (i) => i.title === "Input no longer pending" && i.text.includes("no longer waiting"),
        ),
    )
    .toBe(true);
  expect(
    f.store
      .agentConversation(f.source.id)
      .items.filter((i) => i.title === "Agent needs your input"),
  ).toHaveLength(0);
  // A worker's answered row says how it was answered, as a bot's does.
  expect(
    f.store.agentConversation(f.source.id).items.find((i) => i.title === "Input no longer pending")
      ?.text,
  ).toMatch(/\n\nAllowed once\.$/);
});

describe("bots", () => {
  /** Creates a bot through the client request and starts its first chat, as opening it does. */
  async function bot(f: Awaited<ReturnType<typeof setup>>, name: string, role: string) {
    const created = f.manager.request({
      type: "supervisor.request",
      requestId: randomUUID(),
      operation: { kind: "create-bot", name, role },
    });
    if (created.outcome.status !== "ok" || !created.outcome.project) throw new Error("not created");
    const project = created.outcome.project;
    const tab = project.tabs[0]!,
      pane = tab.nodes[0]!;
    const start = await f.request({
      kind: "start",
      epoch: f.store.snapshot().epoch,
      expectedVersion: project.version,
      projectId: project.id,
      tabId: tab.id,
      paneId: pane.id,
      provider: "codex",
    });
    expect(start.outcome).toMatchObject({ status: "ok" });
    const chat = f.store.agents().find((a) => a.projectId === project.id)!;
    await expect.poll(() => f.store.agent(chat.id).status).toBe("idle");
    return { project, chat };
  }

  it("creates a bot beside the original, with its own container, folder and role", async () => {
    const f = await setup();
    const { project } = await bot(f, "Reviewer", "reviews changes and reports problems");
    const snapshot = f.store.snapshot();
    expect(snapshot.supervisor).toBeDefined();
    expect(snapshot.bots).toEqual([
      expect.objectContaining({
        id: project.id,
        name: "Reviewer",
        role: "reviews changes and reports problems",
      }),
    ]);
    expect(project.directory).toContain("supervisor-" + project.id);
    expect(project.directory).not.toBe(snapshot.supervisor!.directory);
    // Bots are not workspaces.
    expect(snapshot.projects.map((p) => p.name)).toEqual(["App"]);
    const open = (botId?: string) =>
      f.manager.request({
        type: "supervisor.request",
        requestId: randomUUID(),
        operation: { kind: "open", ...(botId ? { botId } : {}) },
      }).outcome;
    expect(open(project.id)).toMatchObject({ status: "ok", project: { id: project.id } });
    // Without an ID, "open" still means the original Supervisor.
    expect(open()).toMatchObject({ status: "ok", project: { id: snapshot.supervisor!.id } });
    expect(open(randomUUID())).toMatchObject({ status: "error" });
  });

  it("treats a bot's chat as a Supervisor chat everywhere the original's is", async () => {
    const f = await setup();
    const { project, chat } = await bot(f, "Product Engineer", "builds and tests features");
    expect(f.store.agent(chat.id).supervisor).toBe(true);
    // Its tools work, and what it sends is attributed to its own conversation.
    const target = await f.target();
    const sent = (await f.manager.control(chat.id, {
      operation: { kind: "send", sessionId: target.id, text: "Add a test" },
    })) as { delivery: SupervisorDelivery };
    expect(sent.delivery.supervisorId).toBe(chat.id);
    // A bot cannot delegate to the original Supervisor, nor the original to a bot.
    await expect(
      f.manager.control(chat.id, {
        operation: { kind: "send", sessionId: f.source.id, text: "hi" },
      }),
    ).rejects.toThrow("another Supervisor");
    await expect(f.control({ kind: "send", sessionId: chat.id, text: "hi" })).rejects.toThrow(
      "another Supervisor",
    );
    // Its container cannot be moved or closed by a Supervisor.
    await expect(
      f.control({
        kind: "workspace",
        command: {
          type: "workspace.command",
          commandId: randomUUID(),
          epoch: f.store.snapshot().epoch,
          operation: { kind: "project.close", projectId: project.id, expectedVersion: 0 },
        },
      }),
    ).rejects.toThrow("cannot be moved or closed");
    // Its sessions are hidden from the session list, as the original's are.
    const listed = (await f.control({ kind: "sessions", offset: 0 })) as {
      sessions: { id: string }[];
    };
    expect(listed.sessions.map((s) => s.id)).not.toContain(chat.id);
    // After /clear the earlier conversation is no longer selected, as for the original.
    await f.request({ kind: "send", sessionId: chat.id, text: "/clear" });
    await expect
      .poll(() => f.store.agents().filter((a) => a.projectId === project.id).length)
      .toBe(2);
    await expect(f.manager.control(chat.id, { operation: { kind: "workspaces" } })).rejects.toThrow(
      "no longer selected",
    );
  });

  it("keeps bot chats bound to their bot across a restart", async () => {
    const f = await setup();
    const { project, chat } = await bot(f, "Reviewer", "reviews changes");
    const path = join(f.directory, "workspace.sqlite");
    const reopened = new WorkspaceStore(path);
    try {
      // A chat whose container were unknown would be moved into a closed workspace.
      expect(reopened.agent(chat.id).projectId).toBe(project.id);
      expect(reopened.snapshot().closedProjects ?? []).toEqual([]);
    } finally {
      reopened.close();
    }
  });

  it("reports which chats each Supervisor conversation follows", async () => {
    const f = await setup();
    const { chat } = await bot(f, "Reviewer", "reviews changes");
    const mine = await f.target(),
      theirs = await f.target();
    await f.control({ kind: "watch", sessionId: mine.id });
    await f.manager.control(chat.id, { operation: { kind: "watch", sessionId: theirs.id } });
    const status = f.manager.request({
      type: "supervisor.request",
      requestId: randomUUID(),
      operation: { kind: "status" },
    }).outcome;
    expect(status.status === "ok" && status.watches).toEqual(
      expect.arrayContaining([
        { supervisorId: f.source.id, sessionId: mine.id },
        { supervisorId: chat.id, sessionId: theirs.id },
      ]),
    );
  });

  it("reports each Supervisor's last message for its sidebar row", async () => {
    const f = await setup();
    const { project, chat } = await bot(f, "Reviewer", "reviews changes");
    const latest = () => {
      const outcome = f.manager.request({
        type: "supervisor.request",
        requestId: randomUUID(),
        operation: { kind: "status" },
      }).outcome;
      return outcome.status === "ok" ? (outcome.latest ?? []) : [];
    };
    // A bot that has said nothing yet has no line; the sidebar shows its role instead.
    expect(latest().find((l) => l.projectId === project.id)).toBeUndefined();
    await f.request({ kind: "send", sessionId: chat.id, text: "Check the build" });
    await expect.poll(() => f.store.agent(chat.id).status).toBe("done");
    const said = latest().find((l) => l.projectId === project.id)?.text;
    expect(said).toBeTruthy();
    expect(latest().find((l) => l.projectId === f.store.snapshot().supervisor!.id)).toBeUndefined();
    // An empty reply, in any case and with or without its stop, leaves the message before it.
    const items = f.store.agentConversation(chat.id).items;
    for (const [index, text] of ["No response requested.", "no response requested"].entries()) {
      f.store.saveAgentItem({
        id: `empty:${index}`,
        sessionId: chat.id,
        turnId: f.store.agent(chat.id).turnId ?? "turn",
        position: items.length + index + 10,
        revision: 0,
        kind: "assistant",
        title: "",
        text,
        detail: "",
        status: "completed",
        createdAt: new Date().toISOString(),
      });
      expect(f.store.agentConversation(chat.id).items.at(-1)?.text).toBe(text);
      expect(latest().find((l) => l.projectId === project.id)?.text).toBe(said);
    }
  });

  it("knows an empty reply in any case, with or without its stop", () => {
    expect(emptyReply("No response requested.")).toBe(true);
    expect(emptyReply(" NO RESPONSE REQUESTED ")).toBe(true);
    expect(emptyReply("No response requested. I wrote the file.")).toBe(false);
  });

  it("gives each chat to the Supervisor that started it, or else the first that sent it work", async () => {
    const f = await setup();
    const { project, chat } = await bot(f, "Product Engineer", "builds features");
    const owners = () => {
      const outcome = f.manager.request({
        type: "supervisor.request",
        requestId: randomUUID(),
        operation: { kind: "status" },
      }).outcome;
      return new Map(
        (outcome.status === "ok" ? (outcome.owners ?? []) : []).map((o) => [
          o.sessionId,
          o.projectId,
        ]),
      );
    };
    const started = (await f.manager.control(chat.id, {
      operation: { kind: "start", projectId: f.projectId, provider: "claude", open: false },
    })) as { sessionId: string };
    const mine = await f.target(),
      untouched = await f.target();
    // The person's own chat goes to the first Supervisor that sends it work, not a later one.
    await f.control({ kind: "send", sessionId: mine.id, text: "First" });
    await f.manager.control(chat.id, {
      operation: { kind: "send", sessionId: mine.id, text: "Second" },
    });
    // Sending to a chat the bot started does not take it from the bot.
    await f.control({ kind: "send", sessionId: started.sessionId, text: "Also this" });
    // A sub chat the original Supervisor starts is the Supervisor's, as a bot's is the bot's.
    const sub = (await f.control({
      kind: "start",
      projectId: f.projectId,
      provider: "claude",
      open: false,
    })) as { sessionId: string };
    const map = owners();
    expect(map.get(started.sessionId)).toBe(project.id);
    expect(map.get(mine.id)).toBe(f.store.snapshot().supervisor!.id);
    expect(map.get(sub.sessionId)).toBe(f.store.snapshot().supervisor!.id);
    // A chat the person started and only the person has used belongs to no one: the board
    // leaves it out, and no Supervisor counts it.
    expect(map.has(untouched.id)).toBe(false);
  });

  it("opens a bot's instructions with its name and role, and leaves the original's as they were", async () => {
    const f = await setup(),
      tools = new SupervisorTools();
    await tools.start(f.manager);
    cleanups.push(() => tools.close());
    const original = tools.context(f.source).instructions ?? "";
    expect(original.startsWith("You are Supervisor in Concors,")).toBe(true);
    const instructions =
      tools.context(f.source, { name: "Reviewer", role: "reviews changes and reports problems." })
        .instructions ?? "";
    const intro = "You are Reviewer, reviews changes and reports problems. ";
    expect(instructions.startsWith(intro + "You are Supervisor in Concors,")).toBe(true);
    // A role is optional; past its introduction a bot's instructions are every bot's.
    expect(tools.context(f.source, { name: "Writer" }).instructions).toBe(
      "You are Writer. " + instructions.slice(intro.length),
    );
    const created = f.manager.request({
      type: "supervisor.request",
      requestId: randomUUID(),
      operation: { kind: "create-bot", name: "Writer", role: "  " },
    }).outcome;
    expect(created.status === "ok" && created.project).toBeTruthy();
    expect(f.store.snapshot().bots?.at(-1)).not.toHaveProperty("role");
  });

  it("renames a bot and changes its role, never the original Supervisor's", async () => {
    const f = await setup();
    const { project } = await bot(f, "Reviewer", "reviews changes");
    const update = (botId: string, name: string, role?: string) =>
      f.manager.request({
        type: "supervisor.request",
        requestId: randomUUID(),
        operation: { kind: "update-bot", botId, name, ...(role === undefined ? {} : { role }) },
      }).outcome;
    expect(update(project.id, "Checker", "Designer")).toMatchObject({
      status: "ok",
      project: { id: project.id, name: "Checker", role: "Designer" },
    });
    const saved = f.store.snapshot().bots?.find((b) => b.id === project.id);
    expect(saved).toMatchObject({ name: "Checker", role: "Designer" });
    // Its chat's tab follows the name.
    expect(saved?.tabs[0]?.name).toBe("Checker");
    // An empty role clears it.
    update(project.id, "Checker", "");
    expect(f.store.snapshot().bots?.find((b) => b.id === project.id)).not.toHaveProperty("role");
    // The original Supervisor is not a bot.
    expect(update(f.store.snapshot().supervisor!.id, "Boss")).toMatchObject({ status: "error" });
    expect(f.store.snapshot().supervisor?.name).not.toBe("Boss");
  });

  describe("a bot's progress in the original Supervisor's chat", () => {
    /** The original Supervisor's notices about a session, by the watch notice ID they share. */
    const rows = (f: Awaited<ReturnType<typeof setup>>, sessionId: string) =>
      f.store
        .agentConversation(f.source.id)
        .items.filter(
          (i) =>
            i.kind === "system" && i.id.startsWith(`supervisor-watch:${f.source.id}:${sessionId}:`),
        );

    it("posts a bot's own approvals, questions, results and failures, for the person only", async () => {
      const f = await setup();
      const builder = await bot(f, "Builder", "Engineer");
      const prompts = () =>
        f.store.agentConversation(f.source.id).items.filter((i) => i.kind === "user").length;
      const before = prompts();
      const lead = `**[Builder](concors://session/${builder.chat.id})**`;
      // An approval: worded as a watched chat's, with the bot in place of workspace and chat.
      await f.request({
        kind: "send",
        sessionId: builder.chat.id,
        text: "Please approve the test command",
      });
      await expect.poll(() => f.store.agent(builder.chat.id).pending.length).toBe(1);
      const pending = f.store.agent(builder.chat.id).pending[0]!;
      await expect
        .poll(() => rows(f, builder.chat.id).map((i) => i.title))
        .toContain("Agent needs your input");
      const asking = rows(f, builder.chat.id).find((i) => i.title === "Agent needs your input")!;
      expect(asking.id).toBe(
        `supervisor-watch:${f.source.id}:${builder.chat.id}:input:${pending.turnId}:${pending.id}`,
      );
      expect(asking.text.startsWith(`${lead} needs your approval.\n\n> `)).toBe(true);
      // Answered, the same row says so.
      await f.request({
        kind: "respond",
        sessionId: builder.chat.id,
        pendingId: pending.id,
        decision: "accept",
      });
      await expect
        .poll(() => f.store.agentItem(f.source.id, asking.id)?.title)
        .toBe("Input no longer pending");
      await expect.poll(() => busy(f.store.agent(builder.chat.id))).toBe(false);
      // A question.
      await f.request({ kind: "send", sessionId: builder.chat.id, text: "Ask me a question" });
      await expect
        .poll(() =>
          rows(f, builder.chat.id).some((i) => i.text.startsWith(`${lead} needs your input.`)),
        )
        .toBe(true);
      const question = f.store.agent(builder.chat.id).pending[0]!;
      await f.request({
        kind: "respond",
        sessionId: builder.chat.id,
        pendingId: question.id,
        answers: { color: ["Blue"] },
      });
      await expect.poll(() => busy(f.store.agent(builder.chat.id))).toBe(false);
      // A finished turn, with its reply quoted, then a failed one.
      await expect
        .poll(() =>
          rows(f, builder.chat.id).some(
            (i) => i.title === "Agent result" && i.text.startsWith(`${lead} finished.`),
          ),
        )
        .toBe(true);
      await f.request({ kind: "send", sessionId: builder.chat.id, text: "Please fail" });
      await expect
        .poll(() =>
          rows(f, builder.chat.id).some(
            (i) => i.title === "Agent result" && i.id.endsWith(":failed"),
          ),
        )
        .toBe(true);
      // Never sent to the Supervisor's model: no prompt, no turn.
      expect(prompts()).toBe(before);
      expect(f.store.agent(f.source.id).status).toBe("idle");
      for (const row of rows(f, builder.chat.id))
        expect(row.turnId.startsWith("supervisor:")).toBe(true);
    });

    it("posts a chat a bot owns, and nothing for the original's own chats twice", async () => {
      const f = await setup();
      const builder = await bot(f, "Builder", "Engineer");
      const worker = await f.target();
      await f.manager.control(builder.chat.id, {
        operation: { kind: "send", sessionId: worker.id, text: "Please approve the test command" },
      });
      await expect.poll(() => f.store.agent(worker.id).pending.length).toBe(1);
      await expect
        .poll(() => rows(f, worker.id).map((i) => i.title))
        .toEqual(["Agent needs your input"]);
      expect(rows(f, worker.id)[0]?.text).toMatch(
        new RegExp(
          `^\\*\\*[^*]+ / \\[[^\\]]+\\]\\(concors://session/${worker.id}\\)\\*\\* needs your approval\\.`,
        ),
      );
      // A chat the original Supervisor sent work to is its own watch's, posted once.
      const mine = await f.target();
      await f.control({
        kind: "send",
        sessionId: mine.id,
        text: "Please approve the test command",
      });
      await expect.poll(() => f.store.agent(mine.id).pending.length).toBe(1);
      await expect.poll(() => rows(f, mine.id).length).toBe(1);
      expect(f.store.supervisorRecordEntries("mirror:").some((e) => e.key.endsWith(mine.id))).toBe(
        false,
      );
    });
  });

  describe("a quieter Supervisor chat", () => {
    const results = (f: Awaited<ReturnType<typeof setup>>, sessionId: string) =>
      f.store
        .agentConversation(f.source.id)
        .items.filter(
          (i) =>
            i.kind === "system" &&
            i.title === "Agent result" &&
            i.id.startsWith(`supervisor-watch:${f.source.id}:${sessionId}:`),
        );
    /**
     * A plain turn after a bot's turn: once its own Finished row is in, the rows there are all
     * the earlier turn's could have added.
     */
    async function thenHello(f: Awaited<ReturnType<typeof setup>>, sessionId: string) {
      await expect.poll(() => busy(f.store.agent(sessionId))).toBe(false);
      await f.request({ kind: "send", sessionId, text: "Hello" });
      await expect.poll(() => f.store.agent(sessionId).status).toBe("working");
      const turnId = f.store.agent(sessionId).turnId;
      await expect
        .poll(() => results(f, sessionId).some((i) => i.id.endsWith(`:${turnId}:done`)))
        .toBe(true);
      return results(f, sessionId);
    }

    it("posts no Finished row for a bot turn with no visible reply", async () => {
      const f = await setup();
      const builder = await bot(f, "Builder", "Engineer");
      await f.request({ kind: "send", sessionId: builder.chat.id, text: "primitive-empty-reply" });
      await expect.poll(() => f.store.agent(builder.chat.id).status).toBe("done");
      // Only the plain turn after it has a row.
      expect(await thenHello(f, builder.chat.id)).toHaveLength(1);
    });

    it("posts no Finished row for a bot turn that only started a chat or handed work on", async () => {
      const f = await setup();
      const builder = await bot(f, "Builder", "Engineer");
      const checker = await bot(f, "Checker", "Reviewer");
      /** A plain turn of the bot's, during which `act` hands work on, as a model's tool call would. */
      const during = async (act: () => Promise<unknown>) => {
        await f.request({ kind: "send", sessionId: builder.chat.id, text: "Hello" });
        await expect
          .poll(() => f.store.agent(builder.chat.id).status, { interval: 5 })
          .toBe("working");
        await act();
        await expect.poll(() => f.store.agent(builder.chat.id).status).toBe("done");
      };
      // It starts a chat: that chat's own rows show the work.
      await during(() =>
        f.manager.control(builder.chat.id, {
          operation: {
            kind: "start",
            projectId: f.projectId,
            provider: "codex",
            name: "Write haiku",
            open: false,
          },
        }),
      );
      expect(await thenHello(f, builder.chat.id)).toHaveLength(1);
      // It hands work to another bot: the hand-off's row shows it.
      await during(() =>
        f.manager.control(builder.chat.id, {
          operation: { kind: "ask-bot", botId: checker.project.id, text: "Hello" },
        }),
      );
      await expect.poll(() => f.manager.handoffs()[0]?.status).toBe("done");
      expect(await thenHello(f, builder.chat.id)).toHaveLength(2);
      expect(
        f.store
          .agentConversation(f.source.id)
          .items.some((i) => i.title === "Bot hand-off" && i.text.includes("finished")),
      ).toBe(true);
    });
  });

  describe("answered rows", () => {
    it("say how each request was answered, wherever it was answered", async () => {
      const f = await setup();
      const builder = await bot(f, "Builder", "Engineer");
      const answer = async (text: string, respond: Record<string, unknown>) => {
        await f.request({ kind: "send", sessionId: builder.chat.id, text });
        await expect.poll(() => f.store.agent(builder.chat.id).pending.length).toBe(1);
        const pending = f.store.agent(builder.chat.id).pending[0]!;
        const id = `supervisor-watch:${f.source.id}:${builder.chat.id}:input:${pending.turnId}:${pending.id}`;
        await expect
          .poll(() => f.store.agentItem(f.source.id, id)?.title)
          .toBe("Agent needs your input");
        // The app answers the same way from the row, the dialog, the Kanban or the bot's chat.
        await f.request({
          kind: "respond",
          sessionId: builder.chat.id,
          pendingId: pending.id,
          ...respond,
        } as never);
        await expect
          .poll(() => f.store.agentItem(f.source.id, id)?.title)
          .toBe("Input no longer pending");
        await expect.poll(() => busy(f.store.agent(builder.chat.id))).toBe(false);
        // It keeps the request it answered, so the app names it as its Needs you dialog does.
        const item = f.store.agentItem(f.source.id, id)!;
        expect(JSON.parse(item.detail)).toMatchObject({
          engine: "codex",
          pending: { id: pending.id, kind: pending.kind, summary: pending.summary },
        });
        return item.text;
      };
      expect(await answer("Please approve the test command", { decision: "accept" })).toMatch(
        /\n\nAllowed once\.$/,
      );
      expect(await answer("Please approve the test command", { decision: "decline" })).toMatch(
        /\n\nDeclined\.$/,
      );
      expect(await answer("Ask me a question", { answers: { color: ["Blue"] } })).toMatch(
        /\n\nAnswered\.$/,
      );
    });

    it("say a failure was retried, in place", async () => {
      const f = await setup();
      const builder = await bot(f, "Builder", "Engineer");
      await f.request({ kind: "send", sessionId: builder.chat.id, text: "Please fail once" });
      await expect.poll(() => f.store.agent(builder.chat.id).status).toBe("failed");
      const turn = f.store.agent(builder.chat.id).turnId!;
      const id = `supervisor-watch:${f.source.id}:${builder.chat.id}:${turn}:failed`;
      await expect.poll(() => f.store.agentItem(f.source.id, id)?.title).toBe("Agent result");
      const before = f.store.agentItem(f.source.id, id)!;
      const retried = await f.manager.retry({
        type: "supervisor.request",
        requestId: randomUUID(),
        operation: { kind: "retry", sessionId: builder.chat.id },
      });
      expect(retried.outcome.status).toBe("ok");
      const after = f.store.agentItem(f.source.id, id)!;
      expect(after.text).toBe(`${before.text}\n\nRetried.`);
      expect(after.position).toBe(before.position);
    });
  });

  describe("hand-offs in the original Supervisor's chat", () => {
    it("posts one row while it runs and updates it in place when it ends", async () => {
      const f = await setup();
      const builder = await bot(f, "Builder", "Engineer");
      const checker = await bot(f, "Checker", "Reviewer");
      const asked = (await f.manager.control(builder.chat.id, {
        operation: { kind: "ask-bot", botId: checker.project.id, text: "Please hold\nThanks" },
      })) as { handoff: string };
      const id = `supervisor-handoff-row:${asked.handoff}`;
      const lead = `**[Builder](concors://session/${builder.chat.id}) › [Checker](concors://session/${checker.chat.id})**`;
      await expect
        .poll(() => f.store.agentItem(f.source.id, id)?.text)
        .toBe(`${lead} in progress.\n\n> Please hold`);
      const first = f.store.agentItem(f.source.id, id)!;
      expect(first).toMatchObject({ kind: "system", title: "Bot hand-off" });
      // It ends: the same row, in the same place, says so.
      await f.request({
        kind: "interrupt",
        sessionId: checker.chat.id,
        turnId: f.store.agent(checker.chat.id).turnId!,
      });
      await expect
        .poll(() => f.store.agentItem(f.source.id, id)?.text.startsWith(`${lead} failed.`))
        .toBe(true);
      const after = f.store.agentItem(f.source.id, id)!;
      expect(after.position).toBe(first.position);
      expect(
        f.store.agentConversation(f.source.id).items.filter((i) => i.title === "Bot hand-off"),
      ).toHaveLength(1);
      // Never a prompt for the Supervisor's model.
      expect(
        f.store.agentConversation(f.source.id).items.filter((i) => i.kind === "user"),
      ).toHaveLength(0);
    });
  });

  describe("deleting a bot", () => {
    const remove = (f: Awaited<ReturnType<typeof setup>>, botId: string) =>
      f.manager.request({
        type: "supervisor.request",
        requestId: randomUUID(),
        operation: { kind: "delete-bot", botId },
      }).outcome;
    const owners = (f: Awaited<ReturnType<typeof setup>>) => {
      const outcome = f.manager.request({
        type: "supervisor.request",
        requestId: randomUUID(),
        operation: { kind: "status" },
      }).outcome;
      return new Map(
        (outcome.status === "ok" ? (outcome.owners ?? []) : []).map((o) => [
          o.sessionId,
          o.projectId,
        ]),
      );
    };

    it("keeps every other bot's shape", async () => {
      const f = await setup();
      const made = [];
      for (const name of ["A", "B", "C"]) made.push(await bot(f, name, "Engineer"));
      const shapes = () => new Map(f.store.snapshot().bots?.map((b) => [b.id, b.shape]) ?? []);
      const before = shapes();
      expect(remove(f, made[0]!.project.id)).toMatchObject({ status: "ok" });
      const after = shapes();
      expect([...after.keys()]).toEqual([made[1]!.project.id, made[2]!.project.id]);
      for (const [id, shape] of after) expect(shape).toBe(before.get(id));
      // The next bot carries on from the newest one's shape.
      const next = (await bot(f, "D", "Engineer")).project.id;
      expect(f.store.snapshot().bots?.find((b) => b.id === next)?.shape).toBe("hexagon");
    });

    it("moves its chats to the Supervisor, ends what waits in it, and fails its open hand-offs", async () => {
      const f = await setup();
      const builder = await bot(f, "Builder", "Engineer");
      const checker = await bot(f, "Checker", "Reviewer");
      const scribe = await bot(f, "Scribe", "Writer");
      const supervisorId = f.store.snapshot().supervisor!.id;
      // A chat Checker sent work, and so owns.
      const worker = await f.target();
      await f.manager.control(checker.chat.id, {
        operation: { kind: "send", sessionId: worker.id, text: "Run the tests" },
      });
      expect(owners(f).get(worker.id)).toBe(checker.project.id);
      // Builder asks Checker, whose own turn then waits on an approval; Checker asks Scribe.
      const asked = (await f.manager.control(builder.chat.id, {
        operation: {
          kind: "ask-bot",
          botId: checker.project.id,
          text: "Please approve the test command",
        },
      })) as { handoff: string };
      await expect.poll(() => f.store.agent(checker.chat.id).pending.length).toBe(1);
      const passed = (await f.manager.control(checker.chat.id, {
        operation: { kind: "ask-bot", botId: scribe.project.id, text: "Please hold" },
      })) as { handoff: string };
      await expect
        .poll(() => f.manager.handoffs().find((h) => h.id === passed.handoff)?.status)
        .toBe("in progress");

      expect(remove(f, checker.project.id)).toMatchObject({ status: "ok" });
      // Gone from the bots, its conversation and what waited in it with it.
      expect(f.store.snapshot().bots?.map((b) => b.id)).toEqual([
        builder.project.id,
        scribe.project.id,
      ]);
      expect(f.store.agents().some((a) => a.projectId === checker.project.id)).toBe(false);
      expect(() => f.store.agent(checker.chat.id)).toThrow();
      expect(f.store.agents().flatMap((a) => a.pending)).toEqual([]);
      // Its chat is the original Supervisor's now.
      expect(owners(f).get(worker.id)).toBe(supervisorId);
      // Both hand-offs, to it and from it, failed because it was deleted.
      for (const id of [asked.handoff, passed.handoff])
        expect(f.manager.handoffs().find((h) => h.id === id)).toMatchObject({
          status: "failed",
          error: "Bot deleted",
        });
      // Scribe finishing later leaves the failed hand-off as it is.
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(f.manager.handoffs().find((h) => h.id === passed.handoff)?.status).toBe("failed");
      // The team each bot's instructions list is read from the bots, which no longer hold it.
      expect(f.store.snapshot().bots?.some((b) => b.name === "Checker")).toBe(false);
    });

    it("never deletes the original Supervisor, or a bot already gone", async () => {
      const f = await setup();
      const { project } = await bot(f, "Builder", "Engineer");
      const supervisor = f.store.snapshot().supervisor!;
      expect(remove(f, supervisor.id)).toMatchObject({
        status: "error",
        message: "The Supervisor can't be deleted.",
      });
      expect(f.store.snapshot().supervisor?.id).toBe(supervisor.id);
      expect(f.store.agent(f.source.id).projectId).toBe(supervisor.id);
      expect(remove(f, project.id)).toMatchObject({ status: "ok" });
      expect(remove(f, project.id)).toMatchObject({
        status: "error",
        message: "This bot is no longer available.",
      });
    });
  });

  describe("hand-offs between bots", () => {
    it("hands a request to another bot, which answers its asker with a result notice", async () => {
      const f = await setup();
      const builder = await bot(f, "Builder", "Engineer");
      const checker = await bot(f, "Checker", "Reviewer");
      const asked = (await f.manager.control(builder.chat.id, {
        operation: { kind: "ask-bot", botId: checker.project.id, text: "Review farewell.js" },
      })) as { handoff: string; bot: string; delivered: string };
      expect(asked).toMatchObject({ bot: "Checker", delivered: "sent" });
      // It arrives in Checker's chat from Builder's conversation, naming Builder as the asker.
      await expect
        .poll(() =>
          f.store
            .agentConversation(checker.chat.id)
            .items.find((i) => i.kind === "user" && i.text.startsWith("Review farewell.js")),
        )
        .toMatchObject({ origin: { supervisorId: builder.chat.id, deliveryId: asked.handoff } });
      const sent = f.store
        .agentConversation(checker.chat.id)
        .items.find((i) => i.kind === "user" && i.text.startsWith("Review farewell.js"));
      expect(sent?.text).toContain('"kind":"Bot","label":"Builder","handoff":true');
      // Its reply comes back to Builder as a notice, and the record says it is done.
      await expect
        .poll(() =>
          f.store
            .agentConversation(builder.chat.id)
            .items.find((i) => i.title === "Bot result" && i.origin?.deliveryId === asked.handoff),
        )
        .toMatchObject({ kind: "system" });
      const notice = f.store
        .agentConversation(builder.chat.id)
        .items.find((i) => i.title === "Bot result");
      // In a worker result's shape, with the asked bot in place of the workspace and chat.
      expect(notice?.text).toBe(
        `**[Checker](concors://session/${checker.chat.id})** finished.\n\n> Hello from Codex`,
      );
      expect(f.manager.handoffs()).toEqual([
        expect.objectContaining({
          id: asked.handoff,
          askerId: builder.project.id,
          askedId: checker.project.id,
          chain: [builder.project.id, checker.project.id],
          title: "Review farewell.js",
          status: "done",
          // Its reply is kept with it, so the board shows what this request got back.
          reply: "Hello from Codex",
        }),
      ]);
      // The original Supervisor's chat got nothing from a hand-off between two other bots.
      expect(
        f.store.agentConversation(f.source.id).items.filter((i) => i.title === "Bot result"),
      ).toHaveLength(0);
    });

    it("stops a chain at three steps, and never hands a request back into it", async () => {
      const f = await setup();
      const bots = [];
      for (const name of ["A", "B", "C", "D", "E"]) bots.push(await bot(f, name, "Engineer"));
      const [a, b, c, d, e] = bots as [
        (typeof bots)[0],
        (typeof bots)[0],
        (typeof bots)[0],
        (typeof bots)[0],
        (typeof bots)[0],
      ];
      // A asked B, B asked C, C asked D, and each is still at work on it.
      const working = (asker: typeof a, askedBot: typeof a, chain: string[]) =>
        f.store.saveSupervisorRecord("handoff:" + randomUUID(), {
          id: randomUUID(),
          askerId: asker.project.id,
          askerSessionId: asker.chat.id,
          askedId: askedBot.project.id,
          askedSessionId: askedBot.chat.id,
          chain,
          title: "Work",
          status: "in progress",
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        });
      const ids = bots.map((item) => item.project.id);
      working(a, b, ids.slice(0, 2));
      working(b, c, ids.slice(0, 3));
      working(c, d, ids.slice(0, 4));
      const ask = (from: typeof a, to: typeof a) =>
        f.manager.control(from.chat.id, {
          operation: { kind: "ask-bot", botId: to.project.id, text: "Help" },
        });
      // A fourth step is refused, and the asker is told why.
      await expect(ask(d, e)).rejects.toThrow(
        "Hand-off stopped: a chain of hand-offs stops at 3 steps (A → B → C → D)",
      );
      // A bot already in the chain cannot be asked again.
      await expect(ask(c, a)).rejects.toThrow(
        "Hand-off stopped: A is already in this chain (A → B → C → A)",
      );
      // Nor can a bot ask itself, or one that does not exist.
      await expect(ask(e, e)).rejects.toThrow("cannot hand a request to itself");
      await expect(
        f.manager.control(e.chat.id, {
          operation: { kind: "ask-bot", botId: randomUUID(), text: "Help" },
        }),
      ).rejects.toThrow("There is no bot with that ID");
      // A request that starts a new chain is fine.
      await expect(ask(e, a)).resolves.toMatchObject({ bot: "A", chain: "E → A" });
    });

    it("records every hand-off, which a bot reads as the team's work", async () => {
      const f = await setup();
      const builder = await bot(f, "Builder", "Engineer");
      const checker = await bot(f, "Checker", "Reviewer");
      const asked = (await f.manager.control(builder.chat.id, {
        operation: {
          kind: "ask-bot",
          botId: checker.project.id,
          text: "Review farewell.js\nThanks",
        },
      })) as { handoff: string };
      await expect.poll(() => f.manager.handoffs()[0]?.status).toBe("done");
      // A bot reads it; the original Supervisor works from the Overview instead.
      const team = (await f.manager.control(checker.chat.id, { operation: { kind: "team" } })) as {
        bots: { name: string; role?: string }[];
        handoffs: {
          asker: string;
          asked: string;
          chain: string;
          request: string;
          status: string;
        }[];
      };
      expect(team.bots.map((b) => b.name)).toEqual(["Supervisor", "Builder", "Checker"]);
      expect(team.bots[2]).toMatchObject({ role: "Reviewer" });
      expect(team.handoffs).toEqual([
        expect.objectContaining({
          asker: "Builder",
          asked: "Checker",
          chain: "Builder → Checker",
          request: "Review farewell.js",
          status: "done",
        }),
      ]);
      // The board reads the same record through status.
      const status = f.manager.request({
        type: "supervisor.request",
        requestId: randomUUID(),
        operation: { kind: "status" },
      }).outcome;
      expect(status.status === "ok" && status.handoffs?.map((h) => h.id)).toEqual([asked.handoff]);
      // The Supervisor's own chat shows it to the person as one row, "Builder › Checker", which
      // ended on the asked bot's reply; the asked bot's turn posts no second row there.
      const shown = f.store.agentConversation(f.source.id).items.filter((i) => i.kind === "system");
      expect(shown.map((i) => i.title)).toEqual(["Bot hand-off"]);
      expect(shown[0]?.id).toBe(`supervisor-handoff-row:${asked.handoff}`);
      expect(shown[0]?.text).toBe(
        `**[Builder](concors://session/${builder.chat.id}) › [Checker](concors://session/${checker.chat.id})** finished.\n\n> Hello from Codex`,
      );
    });

    it("says a hand-off needs the person when a chat the asked bot owns waits on them", async () => {
      const f = await setup();
      const builder = await bot(f, "Builder", "Engineer");
      const checker = await bot(f, "Checker", "Reviewer");
      const worker = await f.target();
      await f.manager.control(checker.chat.id, {
        operation: { kind: "send", sessionId: worker.id, text: "Please approve the test command" },
      });
      await expect.poll(() => f.store.agent(worker.id).pending.length).toBe(1);
      const now = new Date().toISOString();
      f.store.saveSupervisorRecord("handoff:x", {
        id: randomUUID(),
        askerId: builder.project.id,
        askerSessionId: builder.chat.id,
        askedId: checker.project.id,
        askedSessionId: checker.chat.id,
        chain: [builder.project.id, checker.project.id],
        title: "Run the tests",
        status: "in progress",
        createdAt: now,
        updatedAt: now,
      });
      expect(f.manager.handoffs()[0]?.status).toBe("needs you");
    });

    it("says a hand-off needs the person when the asked bot's own turn waits on them", async () => {
      const f = await setup();
      const builder = await bot(f, "Builder", "Engineer");
      const checker = await bot(f, "Checker", "Reviewer");
      // The request makes the asked bot's own turn ask the person for an approval.
      await f.manager.control(builder.chat.id, {
        operation: {
          kind: "ask-bot",
          botId: checker.project.id,
          text: "Please approve the test command",
        },
      });
      await expect.poll(() => f.store.agent(checker.chat.id).pending.length).toBe(1);
      expect(f.manager.handoffs()[0]?.status).toBe("needs you");
    });

    it("keeps one record when a bot repeats a request, and marks a failed one", async () => {
      const f = await setup();
      const builder = await bot(f, "Builder", "Engineer");
      const checker = await bot(f, "Checker", "Reviewer");
      const ask = (text: string) =>
        f.manager.control(builder.chat.id, {
          operation: { kind: "ask-bot", botId: checker.project.id, text },
        }) as Promise<{ handoff: string; repeated?: boolean }>;
      // While the first is open, more to the same bot belongs to it, under its first words.
      const first = await ask("Please hold");
      await expect.poll(() => f.manager.handoffs()[0]?.status).toBe("in progress");
      const again = await ask("The person has answered your question");
      expect(again).toMatchObject({ handoff: first.handoff, repeated: true });
      expect(f.manager.handoffs()).toHaveLength(1);
      expect(f.manager.handoffs()[0]).toMatchObject({ title: "Please hold" });
      // A restart ends it, and it is recorded as failed with the reason.
      f.restart();
      expect(f.manager.handoffs()).toEqual([
        expect.objectContaining({
          id: first.handoff,
          status: "failed",
          error: expect.stringContaining("Daemon restarted"),
        }),
      ]);
      // Asking the same again after it failed reuses it; the reason goes with the failure.
      const retried = await ask("  please   HOLD ");
      expect(retried.handoff).toBe(first.handoff);
      expect(f.manager.handoffs()).toHaveLength(1);
      expect(f.manager.handoffs()[0]?.status).toBe("in progress");
      expect(f.manager.handoffs()[0]?.error).toBeUndefined();
      // Something else, after it failed, is a new request.
      f.restart();
      const other = await ask("Review farewell.js");
      expect(other.handoff).not.toBe(first.handoff);
      expect(f.manager.handoffs()).toHaveLength(2);
    });

    it("holds the same request repeated while the first is open, so it runs once", async () => {
      const f = await setup();
      const builder = await bot(f, "Builder", "Engineer");
      const checker = await bot(f, "Checker", "Reviewer");
      const ask = (text: string) =>
        f.manager.control(builder.chat.id, {
          operation: { kind: "ask-bot", botId: checker.project.id, text },
        }) as Promise<Record<string, unknown>>;
      const first = await ask("Please hold");
      await expect.poll(() => f.manager.handoffs()[0]?.status).toBe("in progress");
      const sent = f.manager.deliveries().length;
      // Word for word, or with other case and spacing: not sent again, and the asker is told.
      const again = await ask("please   hold");
      expect(again).toMatchObject({
        handoff: first.handoff,
        held: true,
        status: "already in progress",
        bot: "Checker",
      });
      expect(String(again.note)).toContain("already working on this request");
      expect(f.manager.deliveries()).toHaveLength(sent);
      expect(f.store.agent(checker.chat.id).queue ?? []).toHaveLength(0);
      expect(
        f.store
          .agentConversation(checker.chat.id)
          .items.filter((i) => i.kind === "user" && JSON.stringify(i).includes("Please hold")),
      ).toHaveLength(1);
      expect(f.manager.handoffs()).toHaveLength(1);
      // Something more for the same open request is still sent, and belongs to it.
      const more = await ask("Also check the notes");
      expect(more).toMatchObject({ handoff: first.handoff, repeated: true });
      expect(more.held).toBeUndefined();
      expect(f.manager.deliveries()).toHaveLength(sent + 1);
      // Repeating that later message is held too.
      expect(await ask("Also check the notes")).toMatchObject({ held: true });
      expect(f.manager.deliveries()).toHaveLength(sent + 1);
    });

    it("counts a bot's own failed turn as waiting on the person", async () => {
      const f = await setup();
      const builder = await bot(f, "Builder", "Engineer");
      const checker = await bot(f, "Checker", "Reviewer");
      const team = async () =>
        (
          (await f.manager.control(checker.chat.id, { operation: { kind: "team" } })) as {
            bots: { name: string; waitingOnPerson: boolean; needs?: string }[];
          }
        ).bots.find((b) => b.name === "Builder");
      expect(await team()).toMatchObject({ waitingOnPerson: false });
      expect((await team())?.needs).toBeUndefined();
      // Its own turn fails: it waits on the person, as an approval on its turn would.
      await f.request({ kind: "send", sessionId: builder.chat.id, text: "Please fail" });
      await expect.poll(() => f.store.agent(builder.chat.id).status).toBe("failed");
      expect(await team()).toMatchObject({ waitingOnPerson: true, needs: "failed" });
    });

    it("clears hand-offs made before de-duplication that repeat a later one, once", async () => {
      const f = await setup();
      const [builder, scribe, checker] = [randomUUID(), randomUUID(), randomUUID()];
      const record = (
        askerId: string,
        askedId: string,
        title: string,
        createdAt: string,
        updatedAt: string,
        extra: Record<string, unknown> = {},
      ) => ({
        id: randomUUID(),
        askerId,
        askerSessionId: randomUUID(),
        askedId,
        askedSessionId: randomUUID(),
        chain: [askerId, askedId],
        title,
        status: "done" as const,
        createdAt,
        updatedAt,
        ...extra,
      });
      // As round four left them: Builder → Scribe, one piece of work in four records.
      const section = record(
        builder,
        scribe,
        "Add a section",
        "2026-12-01T01:26:00.000Z",
        "2026-12-01T02:04:43.000Z",
      );
      const sentWhileOpen = record(
        builder,
        scribe,
        "Write CONTRIBUTING.md",
        "2026-12-01T02:00:00.000Z",
        "2026-12-01T02:04:43.000Z",
      );
      const repeated = record(
        builder,
        scribe,
        "write  CONTRIBUTING.md",
        "2026-12-01T02:05:00.000Z",
        "2026-12-01T02:05:24.000Z",
      );
      const answer = record(
        builder,
        scribe,
        "The person has answered your question: keep it short",
        "2026-12-01T02:13:00.000Z",
        "2026-12-01T04:21:00.000Z",
      );
      // Something else between other bots, and Builder → Checker before and after the change.
      const review = record(
        builder,
        checker,
        "Review farewell.js",
        "2026-12-01T01:21:00.000Z",
        "2026-12-01T01:22:00.000Z",
      );
      const later = record(
        builder,
        checker,
        "Review farewell.js",
        "2026-12-01T04:25:00.000Z",
        "2026-12-01T04:26:00.000Z",
      );
      const reused = record(
        builder,
        checker,
        "Create LINT.md",
        "2026-12-01T04:27:00.000Z",
        "2026-12-01T04:30:00.000Z",
        { deliveryId: randomUUID() },
      );
      const all = [section, sentWhileOpen, repeated, answer, review, later, reused];
      expect(handoffRepeats(all).map((h) => h.title)).toEqual([
        "Add a section",
        "Write CONTRIBUTING.md",
        "write  CONTRIBUTING.md",
      ]);
      // On start, once: the repeats go, and what went is kept in the migration's own record.
      for (const h of all) f.store.saveSupervisorRecord("handoff:" + h.id, h);
      f.store.deleteSupervisorRecords([HANDOFF_DEDUPE_RECORD]);
      f.restart();
      expect(
        f.manager
          .handoffs()
          .map((h) => h.id)
          .sort(),
      ).toEqual([answer, review, later, reused].map((h) => h.id).sort());
      expect(f.store.supervisorRecord(HANDOFF_DEDUPE_RECORD)).toMatchObject({
        removed: [section, sentWhileOpen, repeated].map((h) =>
          expect.objectContaining({ id: h.id }),
        ),
      });
      // Not again: a repeat saved later stays.
      const another = record(
        builder,
        scribe,
        "The person has answered your question: again",
        "2026-12-01T02:20:00.000Z",
        "2026-12-01T02:21:00.000Z",
      );
      f.store.saveSupervisorRecord("handoff:" + another.id, another);
      f.restart();
      expect(f.manager.handoffs().some((h) => h.id === answer.id)).toBe(true);
    });

    it("gives the original Supervisor no team, bots or hand-offs, only the Overview each message", async () => {
      const f = await setup(),
        tools = new SupervisorTools();
      await tools.start(f.manager);
      cleanups.push(() => tools.close());
      const team = [{ id: randomUUID(), name: "Checker", role: "Reviewer" }];
      const original = tools.context(f.source, undefined, team);
      const said = original.instructions ?? "";
      expect(said).toContain(OVERVIEW_SOURCE);
      expect(original.turnContext).toBeTypeOf("function");
      for (const word of [
        "ask-bot",
        "read-bot",
        "team;",
        "Checker",
        "manager of these bots",
        "other bots",
        "hand-off",
        "handoff",
      ])
        expect(said, word).not.toContain(word);
      // A bot keeps its team and hand-offs, and reads no Overview.
      const asBot = tools.context(f.source, { name: "Builder" }, team);
      expect(asBot.instructions).toContain(teamInstructions(team));
      expect(asBot.instructions).toContain("ask-bot(botId,text)");
      expect(asBot.instructions).not.toContain(OVERVIEW_SOURCE);
      expect(asBot.turnContext).toBeUndefined();
    });

    it("refuses the team, other bots' conversations and hand-offs to the original Supervisor", async () => {
      const f = await setup();
      const builder = await bot(f, "Builder", "Engineer");
      for (const operation of [
        { kind: "team" as const },
        { kind: "read-bot" as const, botId: builder.project.id },
        { kind: "ask-bot" as const, botId: builder.project.id, text: "Please hold" },
      ])
        await expect(f.control(operation), operation.kind).rejects.toThrow(
          "not available to Supervisor",
        );
      expect(f.manager.handoffs()).toHaveLength(0);
    });

    it("closes a hand-off left open when the daemon restarts", async () => {
      const f = await setup();
      const builder = await bot(f, "Builder", "Engineer");
      const checker = await bot(f, "Checker", "Reviewer");
      // A request the asked bot is still working on.
      await f.manager.control(builder.chat.id, {
        operation: { kind: "ask-bot", botId: checker.project.id, text: "Please hold" },
      });
      await expect.poll(() => f.manager.handoffs()[0]?.status).toBe("in progress");
      f.restart();
      expect(f.manager.handoffs()[0]).toMatchObject({
        status: "failed",
        error: expect.stringContaining("Daemon restarted"),
      });
    });

    it("reads another bot's conversation and what it waits on, and never acts as that bot", async () => {
      const f = await setup();
      const builder = await bot(f, "Builder", "Engineer");
      const scribe = await bot(f, "Scribe", "Writer");
      // Scribe's own turn stops on a question for the person.
      await f.manager.control(builder.chat.id, {
        operation: { kind: "ask-bot", botId: scribe.project.id, text: "Ask the question" },
      });
      await expect.poll(() => f.store.agent(scribe.chat.id).pending.length).toBe(1);
      interface Read {
        bot: string;
        readOnly: boolean;
        sessionId: string;
        pending: { kind: string; title: string; detail: string }[];
        items: { kind: string; text: string }[];
        note: string;
      }
      const read = (await f.manager.control(builder.chat.id, {
        operation: { kind: "read-bot", botId: scribe.project.id },
      })) as Read;
      expect(read).toMatchObject({ bot: "Scribe", readOnly: true, sessionId: scribe.chat.id });
      expect(read.pending).toEqual([expect.objectContaining({ kind: "questions" })]);
      expect(JSON.stringify(read.pending)).toContain("Which color?");
      expect(read.items.some((i) => i.kind === "user" && i.text.includes("Ask the question"))).toBe(
        true,
      );
      expect(read.note).toContain("read-only");
      // The same by its conversation's ID, as "Ask Scribe" from a Needs you item names it; the
      // original Supervisor reads a bot's too.
      const supervisor = f.store
        .agents()
        .find((a) => a.projectId === f.store.snapshot().supervisor?.id);
      for (const reader of [builder.chat.id, ...(supervisor ? [supervisor.id] : [])])
        expect(
          await f.manager.control(reader, {
            operation: { kind: "read", sessionId: scribe.chat.id },
          }),
        ).toMatchObject({ bot: "Scribe", readOnly: true });
      // Nothing can be sent into it, nor its turn stopped, by another bot.
      await expect(
        f.manager.control(builder.chat.id, {
          operation: { kind: "send", sessionId: scribe.chat.id, text: "Blue", whenBusy: "queue" },
        }),
      ).rejects.toThrow("another Supervisor conversation");
      await expect(
        f.manager.control(builder.chat.id, {
          operation: {
            kind: "interrupt",
            sessionId: scribe.chat.id,
            turnId: f.store.agent(scribe.chat.id).turnId ?? "turn",
            confirmed: true,
          },
        }),
      ).rejects.toThrow("another Supervisor conversation");
      expect(f.store.agent(scribe.chat.id).pending).toHaveLength(1);
      // A bot that is not one is named as such.
      await expect(
        f.manager.control(builder.chat.id, {
          operation: { kind: "read-bot", botId: randomUUID() },
        }),
      ).rejects.toThrow("No bot with that botId");
    });

    it("tries a failed hand-off again under the same record, and a failed turn's message again", async () => {
      const f = await setup();
      const builder = await bot(f, "Builder", "Engineer");
      const checker = await bot(f, "Checker", "Reviewer");
      const retry = (sessionId: string) =>
        f.manager.retry({
          type: "supervisor.request",
          requestId: randomUUID(),
          operation: { kind: "retry", sessionId },
        });
      // Nothing failed yet: nothing to try again.
      expect((await retry(checker.chat.id)).outcome).toMatchObject({ status: "error" });
      // A hand-off whose turn fails.
      await f.manager.control(builder.chat.id, {
        operation: { kind: "ask-bot", botId: checker.project.id, text: "Please fail once" },
      });
      await expect.poll(() => f.store.agent(checker.chat.id).status).toBe("failed");
      await expect.poll(() => f.manager.handoffs()[0]?.status).toBe("failed");
      const record = f.manager.handoffs()[0]!;
      expect((await retry(checker.chat.id)).outcome).toMatchObject({ status: "ok" });
      // It leaves Needs you as the new turn starts, and the same record follows it to done.
      expect(f.store.agent(checker.chat.id).status).not.toBe("failed");
      await expect.poll(() => f.manager.handoffs()[0]?.status).toBe("done");
      expect(f.manager.handoffs()).toHaveLength(1);
      expect(f.manager.handoffs()[0]).toMatchObject({ id: record.id, title: "Please fail once" });
      expect(f.manager.handoffs()[0]?.deliveryId).not.toBe(record.deliveryId ?? record.id);
      const sent = f.store
        .agentConversation(checker.chat.id)
        .items.filter((i) => i.kind === "user" && i.text.startsWith("Please fail once"));
      expect(sent).toHaveLength(2);
      expect(sent[1]?.origin?.supervisorId).toBe(builder.chat.id);

      // The person's own message in a bot's chat, sent again as it was.
      const sentByPerson = await f.request({
        kind: "send",
        sessionId: builder.chat.id,
        text: "Draft it, fail once",
      });
      expect(sentByPerson.outcome).toMatchObject({ status: "ok" });
      await expect.poll(() => f.store.agent(builder.chat.id).status).toBe("failed");
      expect((await retry(builder.chat.id)).outcome).toMatchObject({ status: "ok" });
      expect(f.store.agent(builder.chat.id).status).not.toBe("failed");
      await expect.poll(() => f.store.agent(builder.chat.id).status).toMatch(/^(idle|done)$/);
      const mine = f.store
        .agentConversation(builder.chat.id)
        .items.filter((i) => i.kind === "user" && i.text === "Draft it, fail once");
      expect(mine).toHaveLength(2);
      expect(mine[1]?.origin).toBeUndefined();
    });

    it("tries a Supervisor's failed instruction again as a new delivery it follows", async () => {
      const f = await setup();
      const target = await f.target();
      await f.control({ kind: "send", sessionId: target.id, text: "fail once", whenBusy: "queue" });
      await expect.poll(() => f.store.agent(target.id).status).toBe("failed");
      await expect.poll(() => f.manager.deliveries()[0]?.status).toBe("failed");
      const result = await f.manager.retry({
        type: "supervisor.request",
        requestId: randomUUID(),
        operation: { kind: "retry", sessionId: target.id },
      });
      expect(result.outcome).toMatchObject({ status: "ok" });
      await expect
        .poll(() =>
          f.manager
            .deliveries()
            .filter((d) => d.sessionId === target.id)
            .map((d) => d.status),
        )
        .toEqual(expect.arrayContaining(["failed", "done"]));
      const again = f.store
        .agentConversation(target.id)
        .items.filter((i) => i.kind === "user" && i.text.startsWith("fail once"));
      expect(again.at(-1)?.origin?.supervisorId).toBe(f.source.id);
    });

    it("tells every bot to read a mentioned bot's waiting item and recommend, not hand it over", () => {
      const text = teamInstructions([{ id: randomUUID(), name: "Scribe" }]);
      expect(text).toContain("read-bot(botId)");
      expect(text).toContain("you can never answer, approve or send as another bot");
      expect(text).toContain(
        "quote its waiting question or approval exactly and recommend a reply",
      );
    });

    it("lists the other bots, and how to hand them work, in every bot's instructions", () => {
      const team = [
        { id: randomUUID(), name: "Checker", role: "Reviewer" },
        { id: randomUUID(), name: "Supervisor" },
      ];
      const text = teamInstructions(team);
      expect(text).toContain(`Checker (botId ${team[0]!.id}, Reviewer)`);
      expect(text).toContain(`Supervisor (botId ${team[1]!.id})`);
      expect(text).toContain("ask-bot(botId,text)");
      // Asked by another bot, it always answers, never with nothing to say.
      expect(text).toContain(
        'When another bot asks you for something, always reply with one or two sentences on what you did or why you couldn\'t, never "No response requested."',
      );
      expect(teamInstructions([])).toBe("");
    });
  });
});

describe("changedFiles", () => {
  const step = (patch: Record<string, unknown>) =>
    ({
      id: randomUUID(),
      kind: "tool",
      status: "completed",
      title: "Edit",
      text: "",
      ...patch,
    }) as never;
  it("counts the distinct files a turn wrote or edited, leaving out reads and failed steps", () => {
    const files = (operation: string | undefined, ...paths: string[]) => ({
      type: "files",
      ...(operation ? { fileOperation: operation } : {}),
      files: paths.map((path) => ({ path, diff: "" })),
    });
    expect(
      changedFiles([
        step({ presentation: files(undefined, "/w/a.ts", "/w/b.ts") }),
        step({ presentation: files("edit", "/w/a.ts") }),
        step({ presentation: files("read", "/w/c.ts") }),
        step({ presentation: files(undefined, "/w/d.ts"), status: "failed" }),
        step({ presentation: { type: "shell", command: "ls" } }),
      ]),
    ).toBe(2);
    expect(changedFiles([])).toBe(0);
  });
});

describe("status message and Allow all", () => {
  /** A small model that picks as the prompt's request deserves, as the real one is asked to. */
  const picker: ExplainModel = async ({ prompt }) => {
    if (prompt.includes("EXPLAIN-FAIL")) throw new Error("No explanation");
    if (prompt.includes("git push"))
      return {
        text: "It wants to push.\nPICK: decline\nRISK: risky - pushes to the remote",
        model: "fake",
      };
    if (prompt.includes("Question for the person"))
      return {
        text: "It has a question.\nPICK: Blue\nRISK: safe - one of its choices",
        model: "fake",
      };
    return {
      text: "It wants to run a check.\nPICK: allow\nRISK: safe - only runs checks",
      model: "fake",
    };
  };
  const statuses = (f: Awaited<ReturnType<typeof setup>>) =>
    f.store
      .agentConversation(f.source.id)
      .items.filter((item) => item.title === SUPERVISOR_STATUS_TITLE);
  const opened = (f: Awaited<ReturnType<typeof setup>>) =>
    f.manager.opened({
      type: "supervisor.request",
      requestId: randomUUID(),
      operation: { kind: "opened" },
    });
  /** A chat in the workspace that waits on the person after `text`. */
  async function waiting(f: Awaited<ReturnType<typeof setup>>, text: string) {
    const target = await f.target();
    await f.request({ kind: "send", sessionId: target.id, text });
    await expect.poll(() => f.store.agent(target.id).pending.length).toBe(1);
    return target;
  }
  const detail = (item: { detail: string }) =>
    SupervisorStatusSchema.parse(JSON.parse(item.detail));

  it("tells the model the current Overview with each message, so a why question never hears nothing is waiting", async () => {
    const f = await setup(picker, true);
    const reply = async (text: string) => {
      await f.request({ kind: "send", sessionId: f.source.id, text });
      await expect.poll(() => f.store.agent(f.source.id).status).toBe("done");
      const said = f.store
        .agentConversation(f.source.id)
        .items.filter((item) => item.kind === "assistant");
      return said.at(-1)?.text ?? "";
    };
    // Nothing waits yet: it says so.
    expect(await reply("Why does the test run need my call?")).toBe(
      "Nothing is waiting on you right now.",
    );
    // Three requests wait: every why or what-needs-me question is answered from them.
    const tests = await waiting(f, "Please approve the test command");
    const push = await waiting(f, "Please approve the push");
    const question = await waiting(f, "I have a question");
    for (const text of ["Why does the test run need my call?", "Why is the push waiting?"]) {
      const answer = await reply(text);
      expect(answer, text).not.toMatch(/nothing (?:is )?waiting/i);
      expect(answer, text).toContain("3 things need you");
      for (const id of [tests.id, push.id, question.id])
        expect(answer, text).toContain(`concors://session/${id}`);
      expect(answer, text).toContain("wants to run its tests. Safe to allow.");
      expect(answer, text).toContain("Your call");
    }
    // Asked what needs them, it lists nothing: the Needs you message above already does, as the
    // instructions say. One short sentence with the count.
    for (const text of ["What needs me?", "Is anything waiting on me?"])
      expect(await reply(text), text).toBe(
        "3 things need you, listed in the Needs you message above.",
      );
    // What the model read is the Overview of the moment, never saved in the chat.
    // The Supervisor's own provider, the first started.
    const input = f.providers[0]!.requests.filter((request) => request.method === "turn/start").map(
      (request) => JSON.stringify(request.params),
    );
    expect(input.at(-1)).toContain(OVERVIEW_HEADING);
    expect(
      f.store
        .agentConversation(f.source.id)
        .items.some((item) => item.text.includes(OVERVIEW_HEADING)),
    ).toBe(false);
    // Answered elsewhere, the next message's Overview no longer lists it.
    await f.request({
      kind: "respond",
      sessionId: tests.id,
      pendingId: f.store.agent(tests.id).pending[0]!.id,
      decision: "decline",
    });
    await expect.poll(() => f.store.agent(tests.id).pending.length).toBe(0);
    const after = await reply("Why is the push waiting?");
    expect(after).toContain("2 things need you");
    expect(after).not.toContain(`concors://session/${tests.id}`);
    expect(await reply("What needs me?")).toBe(
      "2 things need you, listed in the Needs you message above.",
    );
    // Nothing is approved or declined for the person by the Supervisor.
    expect(f.store.agent(push.id).pending).toHaveLength(1);
    expect(f.store.agent(question.id).pending).toHaveLength(1);
  });

  it("moves the original Supervisor to a fresh conversation once, keeping the old one", async () => {
    const f = await setup();
    await f.request({ kind: "send", sessionId: f.source.id, text: "Hello from the bot era" });
    await expect.poll(() => f.store.agent(f.source.id).status).toBe("done");
    f.manager.freshConversation();
    const record = f.store.supervisorRecord(FRESH_CONVERSATION_RECORD) as {
      from: string;
      to: string;
      moved: boolean;
    };
    expect(record).toMatchObject({ moved: true, from: f.source.id });
    const pane = f.store.snapshot().supervisor!.tabs[0]!.nodes[0]!;
    expect(pane.kind === "pane" && pane.sessionId).toBe(record.to);
    expect(record.to).not.toBe(f.source.id);
    expect(f.store.agentConversation(record.to).items).toHaveLength(0);
    // The old conversation is kept, with its history, and never retired.
    expect(
      f.store.agentConversation(f.source.id).items.some((i) => i.text === "Hello from the bot era"),
    ).toBe(true);
    // Once: started again, nothing moves.
    f.restart();
    f.manager.freshConversation();
    const again = f.store.snapshot().supervisor!.tabs[0]!.nodes[0]!;
    expect(again.kind === "pane" && again.sessionId).toBe(record.to);
  });

  it("needs no fresh conversation when the Supervisor has said nothing yet", async () => {
    const f = await setup();
    f.manager.freshConversation();
    expect(f.store.supervisorRecord(FRESH_CONVERSATION_RECORD)).toMatchObject({ moved: false });
    const pane = f.store.snapshot().supervisor!.tabs[0]!.nodes[0]!;
    expect(pane.kind === "pane" && pane.sessionId).toBe(f.source.id);
  });

  it("posts once when opened after a change, never on a timer, and again only for something new", async () => {
    const f = await setup(picker);
    const tests = await waiting(f, "Please approve the test command");
    // Something waits, but nothing is posted until the person opens the Supervisor.
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(statuses(f)).toHaveLength(0);
    expect((await opened(f)).outcome.status).toBe("ok");
    expect(statuses(f)).toHaveLength(1);
    const first = detail(statuses(f)[0]!);
    expect(first.items).toEqual([
      expect.objectContaining({
        sessionId: tests.id,
        group: "need-you",
        kind: "approval",
        text: "wants to run pnpm test.",
        pick: "allow",
        why: "Only runs checks.",
      }),
    ]);
    // In plain words: what it wants, and the pick, never the command.
    expect(statuses(f)[0]!.text).toContain("wants to run its tests, safe to allow.");
    expect(statuses(f)[0]!.text).not.toContain("pnpm");
    // Opened again with nothing new: nothing more.
    await opened(f);
    await opened(f);
    expect(statuses(f)).toHaveLength(1);
    // Something new while the round is open, then opened twice at once: added to the same message.
    const push = await waiting(f, "Please approve the push");
    await Promise.all([opened(f), opened(f)]);
    expect(statuses(f)).toHaveLength(1);
    expect(detail(statuses(f)[0]!).items.map((item) => item.sessionId)).toEqual([
      tests.id,
      push.id,
    ]);
    // Nothing is answered for the person.
    expect(f.store.agent(tests.id).pending).toHaveLength(1);
  });

  it("keeps one live Needs you message per round: answered lines get their outcome in place, a new round only once all are done", async () => {
    const f = await setup(picker, true);
    const tests = await waiting(f, "Please approve the test command");
    const push = await waiting(f, "Please approve the push");
    await opened(f);
    expect(statuses(f)).toHaveLength(1);
    // Asking what needs them after opening: still the one message.
    await f.request({ kind: "send", sessionId: f.source.id, text: "What needs me?" });
    await expect.poll(() => f.store.agent(f.source.id).status).toBe("done");
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(statuses(f)).toHaveLength(1);
    const outcomes = () =>
      Object.fromEntries(
        detail(statuses(f)[0]!).items.map((item) => [item.sessionId, item.outcome ?? null]),
      );
    // Answered in its chat: its line says so within a moment, with no one asking.
    await f.request({
      kind: "respond",
      sessionId: tests.id,
      pendingId: f.store.agent(tests.id).pending[0]!.id,
      decision: "accept",
    });
    await expect
      .poll(outcomes, { timeout: 1000 })
      .toEqual({ [tests.id]: "allowed", [push.id]: null });
    // A new item while a line is still open joins the same message.
    const question = await waiting(f, "I have a question");
    await expect
      .poll(() => detail(statuses(f)[0]!).items.map((item) => item.sessionId), { timeout: 5000 })
      .toEqual([tests.id, push.id, question.id]);
    expect(statuses(f)).toHaveLength(1);
    // Every line answered: the round is done.
    await f.request({
      kind: "respond",
      sessionId: push.id,
      pendingId: f.store.agent(push.id).pending[0]!.id,
      decision: "decline",
    });
    await f.request({
      kind: "respond",
      sessionId: question.id,
      pendingId: f.store.agent(question.id).pending[0]!.id,
      decision: "decline",
    });
    await expect.poll(outcomes, { timeout: 1000 }).toEqual({
      [tests.id]: "allowed",
      [push.id]: "declined",
      [question.id]: "declined",
    });
    // Nothing waits: opening or asking posts nothing more.
    await opened(f);
    expect(statuses(f)).toHaveLength(1);
    // The next item that waits starts a new round.
    await waiting(f, "Please approve the lint");
    await opened(f);
    expect(statuses(f)).toHaveLength(2);
    expect(detail(statuses(f)[1]!).items).toHaveLength(1);
  });

  it("posts when the person asks what is going on, and the rules make a risky request their call", async () => {
    const f = await setup(picker);
    const push = await waiting(f, "Please approve the push");
    await f.request({ kind: "send", sessionId: f.source.id, text: "What's going on?" });
    await expect.poll(() => statuses(f).length).toBe(1);
    const item = detail(statuses(f)[0]!).items.find((entry) => entry.sessionId === push.id);
    expect(item).toMatchObject({ group: "your-call", pick: "decline", why: RISK_REASONS.git });
    // An instruction that happens to start the same way is not the question.
    await f.request({
      kind: "send",
      sessionId: f.source.id,
      text: "What's going on with the cart total? Please fix it in the App workspace.",
    });
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(statuses(f)).toHaveLength(1);
  });

  it("leaves an item risky with no pick when the small model fails", async () => {
    const f = await setup(async () => {
      throw new Error("model unavailable");
    });
    const tests = await waiting(f, "Please approve the test command");
    await opened(f);
    expect(detail(statuses(f)[0]!).items[0]).toMatchObject({
      sessionId: tests.id,
      group: "your-call",
      why: UNCHECKED_REASON,
    });
    expect(detail(statuses(f)[0]!).items[0]?.pick).toBeUndefined();
    const key = supervisorExplainKey(f.store.agent(tests.id), "request")!;
    const explained = await f.manager.explain({
      type: "supervisor.request",
      requestId: randomUUID(),
      operation: { kind: "explain", sessionId: tests.id, key },
    });
    expect(explained.outcome).toMatchObject({
      status: "ok",
      explanation: { status: "failed", risk: "risky", why: UNCHECKED_REASON },
    });
  });

  it("allows only the safe approvals it listed, skips answered and later ones, and records what it left", async () => {
    const f = await setup(picker);
    const tests = await waiting(f, "Please approve the test command");
    const lint = await waiting(f, "Please approve the lint");
    const answeredElsewhere = await waiting(f, "Please approve this command");
    const push = await waiting(f, "Please approve the push");
    const question = await waiting(f, "A question for you");
    await opened(f);
    const message = statuses(f)[0]!;
    const listed = detail(message).items;
    expect(
      listed.filter((entry) => entry.group === "need-you").map((entry) => entry.sessionId),
    ).toEqual(expect.arrayContaining([tests.id, lint.id, answeredElsewhere.id, question.id]));
    expect(listed.find((entry) => entry.sessionId === question.id)).toMatchObject({
      kind: "question",
      pick: "Blue",
    });
    // Answered in its chat before Allow all runs; and a new approval arrives after the message.
    const elsewhere = f.store.agent(answeredElsewhere.id).pending[0]!;
    await f.request({
      kind: "respond",
      sessionId: answeredElsewhere.id,
      pendingId: elsewhere.id,
      decision: "decline",
    });
    await expect.poll(() => f.store.agent(answeredElsewhere.id).pending.length).toBe(0);
    const later = await waiting(f, "Please approve the test command");
    const ran = await f.manager.allowAll({
      type: "supervisor.request",
      requestId: randomUUID(),
      operation: { kind: "allow-all", itemId: message.id },
    });
    expect(ran.outcome.status).toBe("ok");
    // The two safe approvals still waiting are allowed; nothing else is answered.
    await expect.poll(() => f.store.agent(tests.id).pending.length).toBe(0);
    await expect.poll(() => f.store.agent(lint.id).pending.length).toBe(0);
    expect(f.store.agent(push.id).pending).toHaveLength(1);
    expect(f.store.agent(question.id).pending).toHaveLength(1);
    expect(f.store.agent(later.id).pending).toHaveLength(1);
    // The message says so in place, item by item and in one line.
    const after = f.store.agentItem(f.source.id, message.id)!;
    const result = detail(after);
    expect(result.allowAll).toMatchObject({ allowed: 2, answered: 1, left: 2 });
    expect(result.items.find((entry) => entry.sessionId === tests.id)?.outcome).toBe("allowed");
    expect(result.items.find((entry) => entry.sessionId === answeredElsewhere.id)?.outcome).toBe(
      "answered",
    );
    expect(result.items.find((entry) => entry.sessionId === push.id)?.outcome).toBeUndefined();
    // One short Supervisor sentence says what it did and what still waits, with those for its
    // cards; no separate audit block.
    const results = f.store
      .agentConversation(f.source.id)
      .items.filter((item) => item.title === SUPERVISOR_RESULT_TITLE);
    expect(results).toHaveLength(1);
    expect(results[0]!.text).toMatch(
      /^Allowed 2\. 1 was already answered elsewhere\. .+ and .+ are still waiting for you\.$/,
    );
    expect(results[0]!.text).toContain("the push to main");
    expect(
      SupervisorLeftSchema.parse(JSON.parse(results[0]!.detail)).items.map((e) => e.sessionId),
    ).toEqual(expect.arrayContaining([push.id, question.id]));
    expect(
      f.store
        .agentConversation(f.source.id)
        .items.filter((item) => item.title === SUPERVISOR_LEFT_TITLE),
    ).toHaveLength(0);
    // It runs once per message.
    const again = await f.manager.allowAll({
      type: "supervisor.request",
      requestId: randomUUID(),
      operation: { kind: "allow-all", itemId: message.id },
    });
    expect(again.outcome).toMatchObject({ status: "error" });
  });

  it("declines only the one item a decline pill names, and marks it declined in place", async () => {
    const f = await setup(picker);
    const tests = await waiting(f, "Please approve the test command");
    const push = await waiting(f, "Please approve the push");
    await opened(f);
    const message = statuses(f)[0]!;
    const entry = detail(message).items.find((e) => e.sessionId === push.id)!;
    expect(entry).toMatchObject({ group: "your-call", pick: "decline" });
    const declined = await f.manager.declineItem({
      type: "supervisor.request",
      requestId: randomUUID(),
      operation: { kind: "decline-item", itemId: message.id, entryId: entry.id },
    });
    expect(declined.outcome.status).toBe("ok");
    await expect.poll(() => f.store.agent(push.id).pending.length).toBe(0);
    // Nothing else is answered.
    expect(f.store.agent(tests.id).pending).toHaveLength(1);
    const after = f.store.agentItem(f.source.id, message.id)!;
    expect(detail(after).items.find((e) => e.id === entry.id)?.outcome).toBe("declined");
    const result = f.store
      .agentConversation(f.source.id)
      .items.findLast((item) => item.title === SUPERVISOR_RESULT_TITLE);
    expect(result?.text).toBe("Declined the push to main. The test run is still waiting for you.");
    // Once is enough; an item it never listed is refused.
    for (const entryId of [entry.id, "nothing:here"])
      expect(
        (
          await f.manager.declineItem({
            type: "supervisor.request",
            requestId: randomUUID(),
            operation: { kind: "decline-item", itemId: message.id, entryId },
          })
        ).outcome,
      ).toMatchObject({ status: "error" });
  });

  it("suggests what to send next from the small model, once per state, and nothing when it fails", async () => {
    let calls = 0;
    const model: ExplainModel = async (input) => {
      if (!input.prompt.includes("MESSAGE: <the message>")) return picker(input);
      calls++;
      if (input.prompt.includes("SUGGEST-FAIL")) throw new Error("No suggestions");
      return {
        text: "MESSAGE: Allow the push\nMESSAGE: Why decline the push?\nMESSAGE: What's going on?\nMESSAGE: Show what finished\nMESSAGE: One too many\nNEXT: Why decline the push?",
        model: "fake",
      };
    };
    const f = await setup(model);
    await waiting(f, "Please approve the push");
    await opened(f);
    const suggest = () =>
      f.manager.suggest({
        type: "supervisor.request",
        requestId: randomUUID(),
        operation: { kind: "suggest" },
      });
    const first = await suggest();
    expect(first.outcome).toMatchObject({
      status: "ok",
      suggestions: {
        status: "ready",
        // Never one that would allow anything, nor asking what is going on right after the
        // status message; at most three.
        messages: ["Why decline the push?", "Show what finished", "One too many"],
        next: "Why decline the push?",
      },
    });
    // The same state is not asked about again.
    await suggest();
    expect(calls).toBe(1);
    // A failing model step leaves no suggestions.
    await f.request({ kind: "send", sessionId: f.source.id, text: "SUGGEST-FAIL please" });
    await expect
      .poll(() =>
        f.store
          .agentConversation(f.source.id)
          .items.some((i) => i.kind === "user" && i.text.includes("SUGGEST-FAIL")),
      )
      .toBe(true);
    expect((await suggest()).outcome).toMatchObject({
      status: "ok",
      suggestions: { status: "failed", messages: [] },
    });
  });

  it("records an accepted suggestion as the person's words, starts no turn, and acts on what still waits", async () => {
    const f = await setup(picker);
    const tests = await waiting(f, "Please approve the test command");
    const push = await waiting(f, "Please approve the push");
    await opened(f);
    const message = statuses(f)[0]!;
    const turns = f.store.agent(f.source.id).turnId;
    const said = (text: string) =>
      f.store
        .agentConversation(f.source.id)
        .items.filter((i) => i.kind === "user" && i.text === text);
    const allowed = await f.manager.allowAll({
      type: "supervisor.request",
      requestId: randomUUID(),
      operation: { kind: "allow-all", itemId: message.id, said: "Allow the safe request" },
    });
    expect(allowed.outcome.status).toBe("ok");
    expect(said("Allow the safe request")).toHaveLength(1);
    // No model turn ran for it.
    expect(f.store.agent(f.source.id).turnId).toBe(turns);
    await expect.poll(() => f.store.agent(tests.id).pending.length).toBe(0);
    expect(f.store.agent(push.id).pending).toHaveLength(1);
    // Answered in its chat before the decline is sent: nothing to decline, and the message says so.
    const entry = detail(message).items.find((e) => e.sessionId === push.id)!;
    await f.request({
      kind: "respond",
      sessionId: push.id,
      pendingId: f.store.agent(push.id).pending[0]!.id,
      decision: "accept",
    });
    await expect.poll(() => f.store.agent(push.id).pending.length).toBe(0);
    const declined = await f.manager.declineItem({
      type: "supervisor.request",
      requestId: randomUUID(),
      operation: {
        kind: "decline-item",
        itemId: message.id,
        entryId: entry.id,
        said: "Decline the push to main",
      },
    });
    expect(declined.outcome.status).toBe("ok");
    expect(said("Decline the push to main")).toHaveLength(1);
    expect(
      detail(f.store.agentItem(f.source.id, message.id)!).items.find((e) => e.id === entry.id)
        ?.outcome,
    ).toBe("answered");
  });

  it("never gives the Supervisor model a way to approve or decline", () => {
    for (const kind of ["respond", "allow-all", "decline-item", "approve", "decline"])
      expect(
        SupervisorControlSchema.safeParse({
          requestId: randomUUID(),
          operation: { kind, sessionId: randomUUID(), itemId: "x", entryId: "y" },
        }).success,
        kind,
      ).toBe(false);
  });
});

describe("short chat titles", () => {
  /** Titles as the small model is asked for them; "TITLE-FAIL" in the message makes it fail. */
  const titler: ExplainModel = async ({ prompt }) => {
    if (prompt.startsWith("Give a chat a short title")) {
      if (prompt.includes("TITLE-FAIL")) throw new Error("No title");
      if (prompt.includes("notes file")) return { text: "TITLE: Notes file", model: "fake" };
      return { text: "TITLE: Test run.", model: "fake" };
    }
    return {
      text: "It wants to run a check.\nPICK: allow\nRISK: safe - only runs checks",
      model: "fake",
    };
  };
  const send = async (f: Awaited<ReturnType<typeof setup>>, id: string, text: string) => {
    await f.request({ kind: "send", sessionId: id, text });
    await expect.poll(() => f.store.agent(id).status).not.toBe("working");
  };

  it("gives a chat its first words at once, then a short title from the small model", async () => {
    const f = await setup(titler);
    const chat = await f.target();
    await f.request({
      kind: "send",
      sessionId: chat.id,
      text: "Please add a notes file to the project root and link it from the README",
    });
    expect(f.store.agent(chat.id).name).toBe("Please add a notes file…");
    await expect.poll(() => f.store.agent(chat.id).name).toBe("Notes file");
    expect(f.store.supervisorRecord(TITLE_RECORD + chat.id)).toMatchObject({
      title: "Notes file",
      generated: true,
    });
    // Once: a later message leaves it.
    await send(f, chat.id, "And add a heading");
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(f.store.agent(chat.id).name).toBe("Notes file");
  });

  it("keeps the first five words when the model gives no title, never the whole message", async () => {
    const f = await setup(titler);
    const chat = await f.target();
    await send(f, chat.id, "TITLE-FAIL run the whole suite and tell me what broke today");
    await expect
      .poll(() => f.store.supervisorRecord(TITLE_RECORD + chat.id))
      .toMatchObject({ generated: false });
    expect(f.store.agent(chat.id).name).toBe("TITLE-FAIL run the whole suite…");
  });

  it("leaves a chat named some other way, and the Supervisor's own conversation", async () => {
    const f = await setup(titler);
    const named = await f.agents.startScheduled(
      randomUUID(),
      f.projectId,
      "claude",
      "fixture-claude",
      "Release editor",
    );
    await send(f, named.id, "Please run the release checks for the notes file");
    await expect.poll(() => f.store.supervisorRecord(TITLE_RECORD + named.id)).toBeTruthy();
    expect(f.store.agent(named.id).name).toBe("Release editor");
    await send(f, f.source.id, "Please look at the notes file");
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(f.store.supervisorRecord(TITLE_RECORD + f.source.id)).toBeUndefined();
  });

  it("gives an older chat still called by its whole first message a short title once", async () => {
    const f = await setup(titler);
    const chat = await f.target();
    const message = "Please run the whole test suite and tell me which ones failed";
    await send(f, chat.id, message);
    await expect.poll(() => f.store.agent(chat.id).name).toBe("Test run");
    // As chats were named before short titles, with no record of a title.
    f.store.saveAgent({ ...f.store.agent(chat.id), name: message });
    f.store.deleteSupervisorRecords([TITLE_RECORD + chat.id]);
    f.restart();
    await expect.poll(() => f.store.agent(chat.id).name).toBe("Test run");
  });

  it("names the chat by its short title in the Supervisor's own sentences", async () => {
    const f = await setup(titler);
    const chat = await f.target();
    await send(f, chat.id, "Please approve the test command now, it is for the notes file");
    await expect.poll(() => f.store.agent(chat.id).name).toBe("Notes file");
    await expect.poll(() => f.store.agent(chat.id).pending.length).toBe(1);
    expect(await f.manager.overviewContext()).toContain(
      `[Notes file](concors://session/${chat.id})`,
    );
  });
});

it("says in one sentence when watched chats finish needing nothing: once, together when close, never when seen or unwatched", async () => {
  const asked: string[] = [];
  const model: ExplainModel = async ({ prompt }) => {
    asked.push(prompt);
    return {
      text: prompt.startsWith("A chat called") ? "OUTCOME: the tests pass" : "",
      model: "small",
    };
  };
  const f = await setup(model);
  const said = () =>
    f.store
      .agentConversation(f.source.id)
      .items.filter((item) => item.title === SUPERVISOR_FINISHED_TITLE)
      .map((item) => item.text);
  const name = (id: string) => {
    const agent = f.store.agent(id);
    return agent.paneName || agent.tabName || agent.name;
  };
  const watched = async () => {
    const target = await f.target();
    await expect.poll(() => f.store.agent(target.id).status).toBe("idle");
    await f.control({ kind: "watch", sessionId: target.id, enabled: true });
    return target;
  };
  // One chat: its outcome, from its last message.
  const one = await watched();
  await f.request({ kind: "send", sessionId: one.id, text: "Run the checks" });
  await expect.poll(said, { timeout: 8000 }).toEqual([`${name(one.id)} finished: the tests pass.`]);
  expect(asked.filter((prompt) => prompt.startsWith("A chat called"))).toHaveLength(1);
  // Two at once: one sentence naming both, with no model call.
  const [two, three] = [await watched(), await watched()];
  await Promise.all([
    f.request({ kind: "send", sessionId: two.id, text: "Check one" }),
    f.request({ kind: "send", sessionId: three.id, text: "Check two" }),
  ]);
  await expect.poll(() => said().length, { timeout: 8000 }).toBe(2);
  // Finished together: one sentence, each with what came of it.
  expect([
    `${name(two.id)} and ${name(three.id)} finished: the tests pass and the tests pass.`,
    `${name(three.id)} and ${name(two.id)} finished: the tests pass and the tests pass.`,
  ]).toContain(said()[1]);
  expect(asked.filter((prompt) => prompt.startsWith("A chat called"))).toHaveLength(3);
  // Seen at once, as a chat the person is looking at is: nothing. Not watched: nothing.
  const looked = await watched();
  const other = await f.target();
  await f.request({ kind: "send", sessionId: looked.id, text: "Check three" });
  await f.request({ kind: "send", sessionId: other.id, text: "Check four" });
  await expect.poll(() => f.store.agent(looked.id).attention?.kind).toBe("done");
  await f.request({
    kind: "seen",
    sessionId: looked.id,
    attentionId: f.store.agent(looked.id).attention!.id,
  });
  await expect.poll(() => f.store.agent(other.id).status).toBe("done");
  await new Promise((resolve) => setTimeout(resolve, 3000));
  expect(said()).toHaveLength(2);
  // The same turn is never said again, a restart included.
  f.restart();
  f.manager.observe({ type: "agent.state", agent: f.store.agent(one.id) });
  await new Promise((resolve) => setTimeout(resolve, 2500));
  expect(said()).toHaveLength(2);
}, 30_000);

it("keeps a snoozed Needs you item across a restart, until its time, its chat changes or Undo", async () => {
  const f = await setup();
  const target = await f.target();
  await f.request({ kind: "send", sessionId: target.id, text: "Please approve the test command" });
  await expect.poll(() => f.store.agent(target.id).pending.length).toBe(1);
  const key = f.store.agent(target.id).pending[0]!.id;
  const ask = (operation: SupervisorRequest["operation"]) =>
    f.manager.request({ type: "supervisor.request", requestId: randomUUID(), operation });
  const snoozed = () => {
    const result = ask({ kind: "status" });
    return result.outcome.status === "ok" ? result.outcome.snoozed : undefined;
  };
  expect(snoozed()).toEqual([]);
  // Until its chat changes: kept, also after a restart.
  ask({ kind: "snooze", sessionId: target.id, key, until: null });
  expect(snoozed()).toEqual([{ sessionId: target.id, key, until: null }]);
  f.restart();
  expect(snoozed()).toEqual([{ sessionId: target.id, key, until: null }]);
  // Undo brings it back at once.
  ask({ kind: "snooze", sessionId: target.id, key, until: null, clear: true });
  expect(snoozed()).toEqual([]);
  // Until a time: back once it has passed.
  const soon = new Date(Date.now() + 300).toISOString();
  ask({ kind: "snooze", sessionId: target.id, key, until: soon });
  expect(snoozed()).toEqual([{ sessionId: target.id, key, until: soon }]);
  await new Promise((resolve) => setTimeout(resolve, 400));
  expect(snoozed()).toEqual([]);
  // Its chat moves on (answered): back, whatever the time.
  ask({ kind: "snooze", sessionId: target.id, key, until: null });
  await f.request({ kind: "respond", sessionId: target.id, pendingId: key, decision: "accept" });
  await expect.poll(() => f.store.agent(target.id).pending.length).toBe(0);
  expect(snoozed()).toEqual([]);
});
