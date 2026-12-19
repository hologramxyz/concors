// Recovering an MCP tool call's server and structured result from what each agent CLI reports,
// so an MCP Apps card can be handed the `CallToolResult` its server sent rather than our text
// rendering of it. Each CLI wraps it differently: Codex passes the result itself, Claude Code
// passes `tool_use_result` (`{content, structuredContent, _meta}`, content flattened to a string)
// in `details`. Anything else yields nothing and the card falls back to the text output.

/** The largest structured result kept on an item; beyond it the card reads the text output. */
export const MCP_RESULT_LIMIT = 64_000;

const NAMESPACED = /^mcp__(.+?)__(.+)$/;

/** `mcp__server__tool` as Claude Code and OpenCode name MCP tools, split; null for other names. */
export function splitMcpToolName(name: string): { server: string; tool: string } | null {
  const [, server, tool] = NAMESPACED.exec(name) ?? [];
  return server && tool ? { server, tool } : null;
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asCallToolResult(value: unknown): Record<string, unknown> | null {
  const result = record(value);
  if (!result) return null;
  const structured = "structuredContent" in result || "_meta" in result;
  if (!structured && !Array.isArray(result["content"])) return null;
  const content =
    typeof result["content"] === "string"
      ? [{ type: "text", text: result["content"] }]
      : Array.isArray(result["content"])
        ? result["content"]
        : [];
  return {
    content,
    ...(result["structuredContent"] !== undefined
      ? { structuredContent: result["structuredContent"] }
      : {}),
    ...(result["_meta"] !== undefined ? { _meta: result["_meta"] } : {}),
    ...(result["isError"] === true ? { isError: true } : {}),
  };
}

/** The `CallToolResult` inside a reported MCP tool output, when one can be found and is small. */
export function mcpCallResult(output: unknown): Record<string, unknown> | undefined {
  const found = asCallToolResult(record(output)?.["details"]) ?? asCallToolResult(output);
  if (!found) return undefined;
  return JSON.stringify(found).length <= MCP_RESULT_LIMIT ? found : undefined;
}
