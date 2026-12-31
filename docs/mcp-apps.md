# MCP Apps cards

An MCP server can attach an interactive card to a tool's result: the tool names a `ui://` HTML
resource in `_meta.ui.resourceUri`, and a host that supports the
[MCP Apps extension](https://github.com/modelcontextprotocol/ext-apps) (`io.modelcontextprotocol/ui`,
stable 2026-01-26) shows that page beside the call. Claude, ChatGPT, Goose and VS Code render them;
the Concors desktop app does too, for the machine-wide MCP servers set in Settings → Connected tools (MCP).

## How it fits together

Agents connect to MCP servers themselves, so a card cannot reach the agent's connection.

1. **The call.** The agent CLI calls the tool as usual. Each provider's MCP item keeps the server
   name and the `CallToolResult` as the server sent it (`presentation.server`, `presentation.mcpResult`,
   dropped past 64 kB), beside the text `output` every client already shows
   (`packages/daemon/src/agents/mcp-result.ts`). Claude Code passes `structuredContent` and `_meta`
   through in `tool_use_result`.
2. **The card.** The desktop asks the daemon once per server and tool (`mcp-app-view`). The daemon
   opens its own MCP client to that server, advertising the extension, reads `tools/list` and the
   `ui://` resource, and caches both until the servers change (`packages/daemon/src/mcp-apps/host.ts`).
   A call whose tool has a card is shown as that card instead of folding into the turn's activity row.
3. **The frame.** The native shell holds the page under a random id and serves it from the `mcpapp:`
   scheme with a content policy built from the server's `_meta.ui.csp`
   (`apps/desktop/src-tauri/src/mcp_apps.rs`, `apps/desktop/src/agents/mcp-apps.ts`). The frame is
   `sandbox="allow-scripts"`: an opaque origin that reaches neither the app nor its IPC bridge.
4. **The bridge.** `AppBridge` from `@modelcontextprotocol/ext-apps` speaks the protocol over
   `postMessage` (`apps/desktop/src/agents/mcp-app-card.tsx`). The card gets the call's arguments and
   result, Concors's theme as the spec's style variables, and can:
   - call tools on its own server (`mcp-app-call`), only those whose `_meta.ui.visibility` includes
     `"app"`;
   - read that server's resources (`mcp-app-read`);
   - open web links in the browser;
   - propose a text message for that chat. Concors shows the exact text and asks before sending.

A card tool call reserves its request ID before reaching the MCP server. Reconnects reuse a pending
call or its recent result. If that result is no longer available, Concors reports the uncertainty
and leaves the external action alone.

## Not yet

- Display modes other than inline, and `ui/update-model-context` (accepted and ignored).
- Servers configured only in a CLI's own settings (such as `~/.claude.json`), and servers that need
  a sign-in the agent's CLI holds (OAuth): the daemon cannot reach them, so their calls show as text.
- The web build and the phone: they keep the text result.

A stdio server runs twice while a card is open, once for the agent and once for the daemon.

## Trying it

`packages/daemon/src/mcp-apps/testing/fixture-server.ts` is a stdio server with a counter card. Add it
in Settings → Connected tools (MCP) (command `node`, arguments
`--disable-warning=ExperimentalWarning <path to fixture-server.ts>`), then ask an agent to call
`show_counter`.
