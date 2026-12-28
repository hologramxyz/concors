import type { McpServerInput } from "@concors/protocol";

/** A well-known hosted MCP server, offered ready to add from Settings → MCP servers. */
export interface McpDirectoryEntry {
  /** The server's name on the machine, as agents name its tools. */
  name: string;
  label: string;
  description: string;
  url: string;
  type: "http" | "sse";
  /** Signs in with the service's own page once added (OAuth); without it, it works at once. */
  signIn: boolean;
}

/**
 * Hosted MCP servers people use most, each run by the service itself at the address its own docs
 * give. Every one was checked to answer as an MCP server, and those that sign in to let a CLI
 * register itself for it (OAuth dynamic client registration), which is what Claude Code's sign-in
 * needs. Left out until they do: GitHub, Slack and HubSpot, whose servers want an app registered
 * with them beforehand or a token, and Zapier, whose address is per account.
 */
export const MCP_DIRECTORY: readonly McpDirectoryEntry[] = [
  {
    name: "linear",
    label: "Linear",
    description: "Find, create and update issues.",
    url: "https://mcp.linear.app/mcp",
    type: "http",
    signIn: true,
  },
  {
    name: "notion",
    label: "Notion",
    description: "Search and edit pages and databases.",
    url: "https://mcp.notion.com/mcp",
    type: "http",
    signIn: true,
  },
  {
    name: "atlassian",
    label: "Atlassian",
    description: "Jira issues and Confluence pages.",
    url: "https://mcp.atlassian.com/v1/mcp",
    type: "http",
    signIn: true,
  },
  {
    name: "sentry",
    label: "Sentry",
    description: "Errors, issues and traces.",
    url: "https://mcp.sentry.dev/mcp",
    type: "http",
    signIn: true,
  },
  {
    name: "figma",
    label: "Figma",
    description: "Read designs, components and variables.",
    url: "https://mcp.figma.com/mcp",
    type: "http",
    signIn: true,
  },
  {
    name: "supabase",
    label: "Supabase",
    description: "Databases, tables, migrations and logs.",
    url: "https://mcp.supabase.com/mcp",
    type: "http",
    signIn: true,
  },
  {
    name: "vercel",
    label: "Vercel",
    description: "Projects, deployments and their logs.",
    url: "https://mcp.vercel.com",
    type: "http",
    signIn: true,
  },
  {
    name: "neon",
    label: "Neon",
    description: "Postgres projects, branches and queries.",
    url: "https://mcp.neon.tech/mcp",
    type: "http",
    signIn: true,
  },
  {
    name: "posthog",
    label: "PostHog",
    description: "Analytics, feature flags and insights.",
    url: "https://mcp.posthog.com/mcp",
    type: "http",
    signIn: true,
  },
  {
    name: "paper",
    label: "Paper",
    description: "Design on a Paper canvas.",
    url: "https://mcp.paper.design",
    type: "http",
    signIn: true,
  },
  {
    name: "canva",
    label: "Canva",
    description: "Search, create and edit Canva designs.",
    url: "https://mcp.canva.com/mcp",
    type: "http",
    signIn: true,
  },
  {
    name: "intercom",
    label: "Intercom",
    description: "Conversations and contacts.",
    url: "https://mcp.intercom.com/mcp",
    type: "http",
    signIn: true,
  },
  {
    name: "webflow",
    label: "Webflow",
    description: "Sites, pages and CMS collections.",
    url: "https://mcp.webflow.com/sse",
    type: "sse",
    signIn: true,
  },
  {
    name: "monday",
    label: "monday.com",
    description: "Boards, items and updates.",
    url: "https://mcp.monday.com/sse",
    type: "sse",
    signIn: true,
  },
  {
    name: "paypal",
    label: "PayPal",
    description: "Invoices, orders and transactions.",
    url: "https://mcp.paypal.com/mcp",
    type: "http",
    signIn: true,
  },
  {
    name: "context7",
    label: "Context7",
    description: "Current docs for code libraries.",
    url: "https://mcp.context7.com/mcp",
    type: "http",
    signIn: false,
  },
  {
    name: "cloudflare-docs",
    label: "Cloudflare docs",
    description: "Search Cloudflare's documentation.",
    url: "https://docs.mcp.cloudflare.com/mcp",
    type: "http",
    signIn: false,
  },
  {
    name: "huggingface",
    label: "Hugging Face",
    description: "Models, datasets and Spaces.",
    url: "https://huggingface.co/mcp",
    type: "http",
    signIn: false,
  },
];

/** The machine's server for an entry, as the editor would save it. */
export function directoryServer(entry: McpDirectoryEntry): McpServerInput {
  return { name: entry.name, type: entry.type, url: entry.url, headers: {} };
}

/** Only brand a saved endpoint we recognize. A custom command or URL can use any name. */
export function directoryEntryForUrl(url: string) {
  const address = url.replace(/\/+$/, "");
  return MCP_DIRECTORY.find((entry) => entry.url === address);
}

/** Whether the machine already has this entry, by its address or its name. */
export function hasDirectoryEntry(
  servers: readonly { name: string; url?: string }[],
  entry: McpDirectoryEntry,
): boolean {
  const address = (url: string) => url.replace(/\/+$/, "").toLowerCase();
  return servers.some(
    (server) =>
      server.name === entry.name || (!!server.url && address(server.url) === address(entry.url)),
  );
}
