import { describe, expect, it } from "vitest";
import type { AgentItem, McpAppView } from "@concors/protocol";
import { mcpAppCsp, mcpAppStyleVariables, mcpTool } from "./mcp-apps";
import { activitySteps, groupTurnActivity } from "./step-groups";

let n = 0;
const item = (extra: Partial<AgentItem>): AgentItem => ({
  id: `item-${++n}`,
  sessionId: "session",
  turnId: "turn",
  position: n,
  revision: 0,
  kind: "tool",
  title: "Tool",
  text: "",
  detail: "",
  status: "completed",
  createdAt: "2026-12-18T00:00:00.000Z",
  ...extra,
});
const mcp = (title: string, extra: Partial<AgentItem> = {}) =>
  item({ title, presentation: { type: "mcp", input: "{}", output: "" }, ...extra });
const view: McpAppView = { uri: "ui://ava/research.html", html: "<p>card</p>" };

describe("mcpTool", () => {
  it("reads the server and tool from Claude Code's namespaced name", () => {
    expect(mcpTool(mcp(" · mcp__ava-test__research_ask"))).toEqual({
      server: "ava-test",
      tool: "research_ask",
    });
  });
  it("prefers the server the daemon named, and ignores calls that are not MCP", () => {
    expect(
      mcpTool(mcp("ava · research_ask", { presentation: { type: "mcp", server: "ava" } })),
    ).toEqual({ server: "ava", tool: "research_ask" });
    expect(mcpTool(item({ presentation: { type: "shell", command: "ls" } }))).toBeNull();
  });
});

describe("mcpAppCsp", () => {
  it("lets a card with nothing declared run its own page and reach nothing else", () => {
    const csp = mcpAppCsp(undefined);
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("script-src 'self' 'unsafe-inline'");
    expect(csp).toContain("connect-src 'none'");
    expect(csp).toContain("frame-src 'none'");
    expect(csp).toContain("img-src 'self' data: blob:");
  });
  it("opens only the origins the server declared, and drops anything that is not one", () => {
    const csp = mcpAppCsp({
      connectDomains: ["https://api.avastudio.com"],
      resourceDomains: ["https://cdn.example.com", "'unsafe-eval'", "https://x; script-src *"],
    });
    expect(csp).toContain("connect-src https://api.avastudio.com");
    expect(csp).toContain("img-src 'self' data: blob: https://cdn.example.com");
    expect(csp).not.toContain("unsafe-eval");
    expect(csp).not.toContain("script-src *");
  });
});

it("hands cards Concors's own colors, fonts and corners", () => {
  const tokens: Record<string, string> = {
    "--card": "#fff",
    "--foreground": " #20211f",
    "--radius-md": "6px",
  };
  const variables = mcpAppStyleVariables((token) => tokens[token] ?? "");
  expect(variables["--color-background-primary"]).toBe("#fff");
  expect(variables["--color-text-primary"]).toBe("#20211f");
  expect(variables["--border-radius-md"]).toBe("6px");
  expect(variables["--border-radius-full"]).toBe("9999px");
  expect(variables).not.toHaveProperty("--font-mono");
});

it("shows a call with a card in the chat instead of folding it into the turn's activity", () => {
  const plain = mcp(" · mcp__ava-test__whoami");
  const carded = mcp(" · mcp__ava-test__research_ask");
  const rows = activitySteps([plain, carded], new Set(), (row) => (row === carded ? view : null));
  expect(rows[0]).toMatchObject({ quiet: true });
  expect(rows[1]).not.toHaveProperty("quiet");
  expect(rows[1]).toMatchObject({ card: view });
  // Inside the turn's activity span the card stays a visible row, after the folded call.
  const [activity] = groupTurnActivity(rows);
  expect(activity?.activity?.map((row) => !!row.quiet)).toEqual([true, false]);
});
