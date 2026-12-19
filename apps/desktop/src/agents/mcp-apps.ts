// What an MCP Apps card needs from the host that can be decided without a frame: the content
// policy it runs under, the theme it is handed, and which timeline items are cards.
import type { AgentItem, McpAppCsp } from "@concors/protocol";
import { parseToolTitle } from "./tool-label";

/** The server and tool an `mcp` item called, or null for any other item. */
export function mcpTool(item: AgentItem): { server: string; tool: string } | null {
  if (item.presentation?.type !== "mcp") return null;
  const { server, tool } = parseToolTitle(item.title);
  const named = item.presentation.server || server;
  return named && tool ? { server: named, tool } : null;
}

export function mcpToolKey(server: string, tool: string): string {
  return `${server}\u0000${tool}`;
}

/** A source list entry is a host (with optional scheme/port/wildcard); anything else is dropped. */
function sources(domains: readonly string[] | undefined): string[] {
  return (domains ?? []).filter((d) =>
    /^(https?:\/\/|wss?:\/\/)?[\w*.-]+(:\d+|:\*)?(\/[\w./-]*)?$/.test(d),
  );
}

/**
 * The content policy a card is served under, from what its server declared (`_meta.ui.csp`).
 * Undeclared origins stay blocked, per the MCP Apps spec; with nothing declared, a card may run
 * its own inline script and styles and load nothing from the network.
 */
export function mcpAppCsp(csp: McpAppCsp | undefined): string {
  const connect = sources(csp?.connectDomains);
  const resource = sources(csp?.resourceDomains);
  const frame = sources(csp?.frameDomains);
  const base = sources(csp?.baseUriDomains);
  const list = (extra: string[], fallback: string) => (extra.length ? extra.join(" ") : fallback);
  const loads = ["'self'", "data:", "blob:", ...resource].join(" ");
  return [
    "default-src 'none'",
    `script-src 'self' 'unsafe-inline' ${resource.join(" ")}`.trim(),
    `style-src 'self' 'unsafe-inline' ${resource.join(" ")}`.trim(),
    `img-src ${loads}`,
    `media-src ${loads}`,
    `font-src ${loads}`,
    `connect-src ${list(connect, "'none'")}`,
    `frame-src ${list(frame, "'none'")}`,
    `base-uri ${list(base, "'none'")}`,
    "object-src 'none'",
    "form-action 'none'",
  ].join("; ");
}

/**
 * The MCP Apps style variables, as Concors's own tokens, so a card that uses them looks like the
 * rest of the chat in either theme. Values are read from the document as rendered.
 */
const TOKENS: Record<string, string> = {
  "--color-background-primary": "--card",
  "--color-background-secondary": "--muted",
  "--color-background-tertiary": "--raised-fill",
  "--color-background-inverse": "--foreground",
  "--color-background-danger": "--destructive",
  "--color-background-success": "--success",
  "--color-background-warning": "--warning",
  "--color-text-primary": "--foreground",
  "--color-text-secondary": "--muted-foreground",
  "--color-text-tertiary": "--muted-foreground",
  "--color-text-inverse": "--background",
  "--color-text-info": "--link",
  "--color-text-danger": "--destructive",
  "--color-text-success": "--success",
  "--color-text-warning": "--warning",
  "--color-border-primary": "--border",
  "--color-border-secondary": "--border",
  "--color-border-tertiary": "--border",
  "--color-border-danger": "--destructive",
  "--color-ring-primary": "--ring",
  "--font-sans": "--font-sans",
  "--font-mono": "--font-mono",
  "--border-radius-xs": "--radius-xs",
  "--border-radius-sm": "--radius-sm",
  "--border-radius-md": "--radius-md",
  "--border-radius-lg": "--radius-lg",
  "--border-radius-xl": "--radius-xl",
};

export function mcpAppStyleVariables(read: (token: string) => string): Record<string, string> {
  const variables: Record<string, string> = {
    "--color-background-ghost": "transparent",
    "--border-radius-full": "9999px",
    "--border-width-regular": "1px",
  };
  for (const [name, token] of Object.entries(TOKENS)) {
    const value = read(token).trim();
    if (value) variables[name] = value;
  }
  return variables;
}
