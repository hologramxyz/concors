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

async function session(id: string, provider: "claude" | "codex" | "opencode") {
  const agent = { id, provider } as AgentInfo;
  const context = bridge.context(agent).nextSteps;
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
      bridge.observe({ ...agent, turnId, status }),
    begin: (turnId: string) => {
      const token = /Use turnToken "([a-f0-9]{32})"/.exec(context.begin())?.[1];
      if (!token) throw new Error("Expected turn token");
      bridge.observe({ ...agent, turnId, status: "working" });
      return token;
    },
    call: (turnToken: string, nextSteps: unknown[], recommendedStepId?: string) =>
      client.callTool({
        name: "propose_next_steps",
        arguments: { turnToken, nextSteps, recommendedStepId, sessionId: "other", turnId: "other" },
      }),
  };
}

for (const provider of ["claude", "codex", "opencode"] as const) {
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
