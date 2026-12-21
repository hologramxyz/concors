import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WorkspaceStore } from "../workspace/store.ts";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterEach, expect, it } from "vitest";
import type { AgentInfo } from "@concors/protocol";
import { NextStepTools } from "./next-step-tools.ts";

const bridge = new NextStepTools();
const clients: Client[] = [];
afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
  await bridge.close();
});

async function session(
  id: string,
  provider: "claude" | "codex" | "opencode" | "antigravity",
  tools = bridge,
) {
  const agent = { id, provider } as AgentInfo;
  const context = tools.context(agent).nextSteps;
  if (!context || context.mcp.type !== "http") throw new Error("Expected HTTP MCP");
  const client = new Client({ name: provider, version: "1.0.0" });
  clients.push(client);
  const transport = new StreamableHTTPClientTransport(new URL(context.mcp.url), {
    requestInit: { headers: context.mcp.headers ?? {} },
  });
  await client.connect(transport as Parameters<typeof client.connect>[0]);
  return {
    client,
    state: (turnId: string, status: AgentInfo["status"]) =>
      tools.observe({ ...agent, turnId, status }),
    begin: (turnId: string) => {
      const token = /Use turnToken "([a-f0-9]{32})"/.exec(context.begin())?.[1];
      if (!token) throw new Error("Expected turn token");
      tools.observe({ ...agent, turnId, status: "working" });
      return token;
    },
    call: (turnToken: string, nextSteps: unknown[], recommendedStepId?: string) =>
      client.callTool({
        name: "propose_next_steps",
        arguments: { turnToken, nextSteps, recommendedStepId, sessionId: "other", turnId: "other" },
      }),
  };
}

for (const provider of ["claude", "codex", "opencode", "antigravity"] as const) {
  it(`only publishes ${provider}'s last valid proposal on successful completion`, async () => {
    await bridge.start();
    const s = await session("original", provider);
    const other = await session("other", provider);
    other.begin("other");
    const step = {
      id: "contrast",
      label: "Check contrast",
      reply: "Check the contrast.\nReport the ratio.",
    };
    const replacement = { ...step, id: "compare", label: "Compare palettes" };
    expect((await s.client.listTools()).tools.map(({ name }) => name)).toEqual([
      "propose_next_steps",
    ]);
    for (const name of ["send", "approve"]) {
      expect((await s.client.callTool({ name, arguments: {} })).isError).toBe(true);
    }
    const old = s.begin("old");
    expect((await s.call(old, [step])).isError).not.toBe(true);
    s.state("old", "failed");
    expect(bridge.read("original", "old")).toBeUndefined();

    const cancelled = s.begin("cancelled");
    expect((await s.call(cancelled, [step])).isError).not.toBe(true);
    s.state("cancelled", "interrupted");
    expect(bridge.read("original", "cancelled")).toBeUndefined();

    const active = s.begin("current");
    expect((await s.call(old, [step])).isError).toBe(true);
    expect((await other.call(active, [step])).isError).toBe(true);
    expect((await s.call(active, [step])).isError).not.toBe(true);
    expect((await s.call(active, [replacement], replacement.id)).content).toEqual([
      { type: "text", text: "Recorded." },
    ]);
    expect((await s.call(active, [{ ...step, label: 3 }])).isError).toBe(true);
    expect((await s.call(active, Array(5).fill(step))).isError).toBe(true);
    expect((await s.call(active, [{ ...step, reply: "x".repeat(1001) }])).isError).toBe(true);
    expect((await s.call(active, [step], "missing")).isError).toBe(true);
    expect(bridge.read("original", "current")).toBeUndefined();
    s.state("current", "done");
    other.state("other", "done");
    expect(bridge.read("original", "current")).toEqual({
      nextSteps: [replacement],
      recommendedStepId: replacement.id,
    });
    expect(bridge.read("other", "other")).toBeUndefined();
    expect((await s.call(active, [step])).isError).toBe(true);

    s.begin("without-proposal");
    s.state("without-proposal", "done");
    expect(bridge.read("original", "current")).toBeUndefined();
    expect(bridge.read("original", "without-proposal")).toBeUndefined();
  });
}

it("restores only successfully completed, validated task metadata after reopening the workspace", async () => {
  const directory = mkdtempSync(join(tmpdir(), "concors-proposals-"));
  const path = join(directory, "workspace.sqlite");
  let store = new WorkspaceStore(path);
  const tools = new NextStepTools(store);
  try {
    await tools.start();
    const s = await session("test", "codex", tools);
    const task = {
      title: "Checkout",
      oneLiner: "Check contrast",
      summary: "**Low contrast** on blue.",
      attachmentNames: ["checkout.png"],
    };
    const propose = (turnToken: string, fields: object) =>
      s.client.callTool({
        name: "propose_next_steps",
        arguments: { turnToken, ...fields },
      });
    const first = s.begin("first");
    expect((await propose(first, {})).isError).toBe(true);
    expect((await propose(first, { task })).isError).not.toBe(true);
    expect(store.taskProposal("test", "first")).toBeUndefined();
    s.state("first", "done");
    expect(store.taskProposal("test", "first")).toEqual({ task });
    const token = s.begin("second");
    const fields = {
      task,
      nextSteps: [{ id: "check", label: "Check contrast", reply: "Measure the contrast." }],
      recommendedStepId: "check",
    };
    expect((await propose(token, fields)).isError).not.toBe(true);
    for (const invalid of [
      { title: "two\nlines" },
      { attachmentNames: ["../private"] },
      { summary: "a".repeat(3001) },
    ]) {
      expect((await propose(token, { task: { ...task, ...invalid } })).isError).toBe(true);
    }
    s.state("second", "done");
    const last = s.begin("failed");
    await propose(last, { task });
    s.state("failed", "failed");
    store.close();
    store = new WorkspaceStore(path);
    const restored = new NextStepTools(store);
    expect(restored.read("test", "second")).toEqual(fields);
    expect(restored.read("another", "second")).toBeUndefined();
    expect(restored.read("test", "first")).toBeUndefined();
    expect(restored.read("test", "failed")).toBeUndefined();
  } finally {
    await tools.close();
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
