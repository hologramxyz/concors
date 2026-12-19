import { fileURLToPath } from "node:url";
import type { McpServer } from "@concors/protocol";
import { afterEach, expect, it } from "vitest";
import { mcpCallResult, splitMcpToolName } from "../agents/mcp-result.ts";
import { COUNTER_HTML, COUNTER_URI } from "./testing/fixture-server.ts";
import { McpAppHost, toolUi, viewFromContents } from "./host.ts";

const fixture: McpServer = {
  name: "fixture",
  type: "stdio",
  command: process.execPath,
  args: [
    "--disable-warning=ExperimentalWarning",
    fileURLToPath(new URL("./testing/fixture-server.ts", import.meta.url)),
  ],
};

const hosts: McpAppHost[] = [];
afterEach(async () => {
  for (const host of hosts.splice(0)) await host.close();
});
function host(servers: McpServer[] = [fixture]) {
  const created = new McpAppHost(() => servers);
  hosts.push(created);
  return created;
}

it("reads the card a tool names, with what its server declares about it", async () => {
  const view = await host().view("fixture", "show_counter");
  expect(view).toEqual({
    uri: COUNTER_URI,
    html: COUNTER_HTML,
    csp: { connectDomains: [] },
    prefersBorder: true,
  });
});

it("has no card for a tool without one, or a server it does not know", async () => {
  const apps = host();
  expect(await apps.view("fixture", "model_only")).toBeNull();
  expect(await apps.view("elsewhere", "show_counter")).toBeNull();
});

it("lets a card call its server's app tools and nothing else", async () => {
  const apps = host();
  expect(await apps.call("fixture", "increment", { count: 2 })).toMatchObject({
    structuredContent: { count: 3 },
  });
  await expect(apps.call("fixture", "model_only", {})).rejects.toThrow("Cards may not call");
  await expect(apps.call("fixture", "missing", {})).rejects.toThrow("no tool named");
  await expect(apps.call("elsewhere", "increment", {})).rejects.toThrow("No MCP server");
});

it("reconnects with the new servers after they change", async () => {
  const servers: McpServer[] = [];
  const apps = host(servers);
  expect(await apps.view("fixture", "show_counter")).toBeNull();
  servers.push(fixture);
  apps.reset();
  expect((await apps.view("fixture", "show_counter"))?.uri).toBe(COUNTER_URI);
});

it("reads the card key, its legacy spelling, and who may call the tool", () => {
  expect(toolUi({ ui: { resourceUri: "ui://a/b.html", visibility: ["app"] } })).toEqual({
    resourceUri: "ui://a/b.html",
    visibility: ["app"],
  });
  expect(toolUi({ "ui/resourceUri": "ui://a/c.html" })).toEqual({
    resourceUri: "ui://a/c.html",
    visibility: ["model", "app"],
  });
  expect(toolUi({ ui: { resourceUri: "https://not-a-card" } })).toEqual({
    visibility: ["model", "app"],
  });
  expect(toolUi(undefined)).toEqual({ visibility: ["model", "app"] });
});

it("takes a card from base64 too, and refuses a resource that is not HTML", () => {
  const blob = Buffer.from("<p>hi</p>").toString("base64");
  expect(
    viewFromContents("ui://x", [{ uri: "ui://x", mimeType: "text/html;profile=mcp-app", blob }]),
  ).toEqual({ uri: "ui://x", html: "<p>hi</p>" });
  expect(
    viewFromContents("ui://x", [{ uri: "ui://x", mimeType: "application/json", text: "{}" }]),
  ).toBeNull();
});

it("finds the structured result each CLI reports for an MCP call", () => {
  // Claude Code: the tool_result's content, with tool_use_result in details.
  expect(
    mcpCallResult({
      content: '{"count":5}',
      details: { content: '{"count":5}', structuredContent: { count: 5 }, _meta: { a: 1 } },
    }),
  ).toEqual({
    content: [{ type: "text", text: '{"count":5}' }],
    structuredContent: { count: 5 },
    _meta: { a: 1 },
  });
  // Codex: the CallToolResult itself.
  expect(
    mcpCallResult({ content: [{ type: "text", text: "5" }], structuredContent: { count: 5 } }),
  ).toEqual({ content: [{ type: "text", text: "5" }], structuredContent: { count: 5 } });
  expect(mcpCallResult("plain text")).toBeUndefined();
  expect(mcpCallResult({ content: [], structuredContent: "x".repeat(70_000) })).toBeUndefined();
  expect(splitMcpToolName("mcp__ava-test__research_ask")).toEqual({
    server: "ava-test",
    tool: "research_ask",
  });
  expect(splitMcpToolName("Bash")).toBeNull();
});
