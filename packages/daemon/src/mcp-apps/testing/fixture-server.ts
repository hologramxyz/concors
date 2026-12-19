// A tiny stdio MCP server with one MCP Apps card, for tests and for trying the host by hand.
//
// `show_counter` names `ui://fixture/counter.html`; the card shows the tool's result, calls the
// app-only `increment` tool through the host, and can post a chat message. `model_only` exists so
// tests can prove the host refuses app calls to a tool the model alone may use. The card speaks the
// MCP Apps postMessage protocol by hand so the fixture needs no bundler.
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

export const COUNTER_URI = "ui://fixture/counter.html";
export const MCP_APP_MIME = "text/html;profile=mcp-app";

export const COUNTER_HTML = `<!doctype html>
<html><head><meta charset="utf-8"><title>Counter</title>
<style>:root{color-scheme:light dark}body{font:14px var(--font-sans,system-ui);margin:0;padding:12px;color:var(--color-text-primary,light-dark(#111,#eee))}button{margin-right:8px}</style>
</head><body>
<p>Count: <strong id="count">…</strong></p>
<p id="theme"></p>
<button id="inc">Increment</button><button id="say">Say hello</button>
<script>
let next = 1; const pending = new Map();
function send(msg) { window.parent.postMessage({ jsonrpc: "2.0", ...msg }, "*"); }
function request(method, params) {
  const id = next++; send({ id, method, params });
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
}
function show(result) {
  const count = result && result.structuredContent && result.structuredContent.count;
  const text = result && result.content && result.content[0] && result.content[0].text;
  document.getElementById("count").textContent = String(count ?? text ?? "?");
  send({ method: "ui/notifications/size-changed", params: { width: document.body.scrollWidth, height: document.body.scrollHeight } });
}
// The host's theme and colors: a page that declares no color scheme renders light, in black text.
function applyContext(context) {
  if (!context) return;
  if (context.theme) document.documentElement.style.colorScheme = context.theme;
  const variables = (context.styles && context.styles.variables) || {};
  for (const name of Object.keys(variables)) document.documentElement.style.setProperty(name, variables[name]);
}
window.addEventListener("message", (event) => {
  const m = event.data; if (!m || m.jsonrpc !== "2.0") return;
  if (m.id !== undefined && pending.has(m.id)) {
    const p = pending.get(m.id); pending.delete(m.id);
    m.error ? p.reject(m.error) : p.resolve(m.result); return;
  }
  if (m.method === "ui/notifications/tool-result") show(m.params);
  if (m.method === "ui/notifications/host-context-changed") applyContext(m.params);
  if (m.method === "ui/resource-teardown") send({ id: m.id, result: {} });
});
document.getElementById("inc").onclick = async () => {
  const current = Number(document.getElementById("count").textContent) || 0;
  show(await request("tools/call", { name: "increment", arguments: { count: current } }));
};
document.getElementById("say").onclick = () =>
  request("ui/message", { role: "user", content: [{ type: "text", text: "Hello from the counter card" }] });
request("ui/initialize", { protocolVersion: "2026-01-26", appCapabilities: {}, appInfo: { name: "counter", version: "1" } })
  .then((r) => {
    applyContext(r.hostContext);
    document.getElementById("theme").textContent = "theme: " + (r.hostContext && r.hostContext.theme);
    send({ method: "ui/notifications/initialized" });
  });
</script></body></html>`;

export function counterServer(): McpServer {
  const server = new McpServer({ name: "fixture", version: "1.0.0" });
  server.registerResource("counter", COUNTER_URI, { mimeType: MCP_APP_MIME }, async () => ({
    contents: [
      {
        uri: COUNTER_URI,
        mimeType: MCP_APP_MIME,
        text: COUNTER_HTML,
        _meta: { ui: { csp: { connectDomains: [] }, prefersBorder: true } },
      },
    ],
  }));
  server.registerTool(
    "show_counter",
    {
      description: "Shows a counter card starting at the given number.",
      inputSchema: { start: z.number() },
      _meta: { ui: { resourceUri: COUNTER_URI } },
    },
    async ({ start }) => ({
      content: [{ type: "text", text: String(start) }],
      structuredContent: { count: start },
      _meta: { fixture: "show_counter" },
    }),
  );
  server.registerTool(
    "increment",
    {
      description: "Adds one. Only the card may call it.",
      inputSchema: { count: z.number() },
      _meta: { ui: { resourceUri: COUNTER_URI, visibility: ["app"] } },
    },
    async ({ count }) => ({
      content: [{ type: "text", text: String(count + 1) }],
      structuredContent: { count: count + 1 },
    }),
  );
  server.registerTool(
    "model_only",
    {
      description: "A tool cards may not call.",
      inputSchema: {},
      _meta: { ui: { visibility: ["model"] } },
    },
    async () => ({ content: [{ type: "text", text: "secret" }] }),
  );
  return server;
}

// Compared as paths: on Windows argv holds C:\... while the URL holds file:///C:/...
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await counterServer().connect(new StdioServerTransport());
}
