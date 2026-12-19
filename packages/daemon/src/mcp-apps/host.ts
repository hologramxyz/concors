// The daemon's side of MCP Apps (the MCP UI extension, `io.modelcontextprotocol/ui`): finding the
// card a tool names, and carrying a card's own calls back to the server it came from.
//
// Agents connect to MCP servers themselves, so a card cannot reach the agent's connection. The
// daemon opens its own client connection to a machine-wide server when a card first needs it,
// keeps it until the servers change, and lets a card call only its own server's tools, and only
// those whose `_meta.ui.visibility` includes "app". A server that needs a sign-in the agent's CLI
// holds (OAuth) cannot be reached from here; its tools simply show no card.
import { dirname, delimiter } from "node:path";
import { homedir } from "node:os";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { SSEClientTransport } from "@modelcontextprotocol/sdk/client/sse.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import {
  MCP_APP_MIME_TYPE,
  McpAppCspSchema,
  type McpAppView,
  type McpServer,
} from "@concors/protocol";

export const MCP_APPS_EXTENSION = "io.modelcontextprotocol/ui";
/** How long one card request may wait on a server, including starting it. */
const REQUEST_TIMEOUT_MS = 60_000;

interface ToolUi {
  resourceUri?: string;
  visibility: string[];
}

/** A tool's card and who may call it, from its `_meta` (the legacy flat key is still read). */
export function toolUi(meta: unknown): ToolUi {
  const record = meta && typeof meta === "object" ? (meta as Record<string, unknown>) : {};
  const ui =
    record["ui"] && typeof record["ui"] === "object"
      ? (record["ui"] as Record<string, unknown>)
      : {};
  const uri = typeof ui["resourceUri"] === "string" ? ui["resourceUri"] : record["ui/resourceUri"];
  const visibility = Array.isArray(ui["visibility"])
    ? ui["visibility"].filter((v): v is string => typeof v === "string")
    : ["model", "app"];
  return {
    ...(typeof uri === "string" && uri.startsWith("ui://") ? { resourceUri: uri } : {}),
    visibility,
  };
}

/** The card in a `resources/read` answer, or null when it is not an MCP Apps HTML page. */
export function viewFromContents(uri: string, contents: unknown): McpAppView | null {
  const list = Array.isArray(contents) ? contents : [];
  const entry =
    list.find(
      (c): c is Record<string, unknown> =>
        !!c && typeof c === "object" && (c as { uri?: unknown }).uri === uri,
    ) ?? (list[0] as Record<string, unknown> | undefined);
  if (!entry) return null;
  const mime = typeof entry["mimeType"] === "string" ? entry["mimeType"] : "";
  if (mime && !mime.startsWith("text/html")) return null;
  const html =
    typeof entry["text"] === "string"
      ? entry["text"]
      : typeof entry["blob"] === "string"
        ? Buffer.from(entry["blob"], "base64").toString("utf8")
        : null;
  if (html === null) return null;
  const meta =
    entry["_meta"] && typeof entry["_meta"] === "object"
      ? (entry["_meta"] as Record<string, unknown>)
      : {};
  const ui =
    meta["ui"] && typeof meta["ui"] === "object" ? (meta["ui"] as Record<string, unknown>) : {};
  const csp = McpAppCspSchema.safeParse(ui["csp"]);
  const permissions =
    ui["permissions"] && typeof ui["permissions"] === "object"
      ? (ui["permissions"] as Record<string, Record<string, unknown>>)
      : undefined;
  return {
    uri,
    html,
    ...(csp.success && ui["csp"] ? { csp: csp.data } : {}),
    ...(permissions ? { permissions } : {}),
    ...(typeof ui["prefersBorder"] === "boolean" ? { prefersBorder: ui["prefersBorder"] } : {}),
  };
}

function transportFor(server: McpServer): Pick<Transport, "start" | "send" | "close"> {
  if (server.type === "stdio")
    return new StdioClientTransport({
      command: server.command,
      args: server.args,
      env: {
        ...(Object.fromEntries(
          Object.entries(process.env).filter((e): e is [string, string] => e[1] !== undefined),
        ) as Record<string, string>),
        PATH: [process.env["PATH"], dirname(process.execPath)].filter(Boolean).join(delimiter),
        ...server.env,
      },
      cwd: homedir(),
      stderr: "ignore",
    });
  const init = { requestInit: { headers: server.headers ?? {} } };
  return server.type === "sse"
    ? new SSEClientTransport(new URL(server.url), init)
    : new StreamableHTTPClientTransport(new URL(server.url), init);
}

interface Connection {
  client: Promise<Client>;
  tools?: Promise<Map<string, ToolUi>> | undefined;
  views: Map<string, Promise<McpAppView | null>>;
}

export class McpAppHost {
  private readonly servers: () => McpServer[];
  private readonly connect: (server: McpServer) => Promise<Client>;
  private connections = new Map<string, Connection>();

  constructor(
    servers: () => McpServer[],
    connect: (server: McpServer) => Promise<Client> = McpAppHost.connectClient,
  ) {
    this.servers = servers;
    this.connect = connect;
  }

  static async connectClient(server: McpServer): Promise<Client> {
    const client = new Client(
      { name: "concors", version: "1.0.0" },
      {
        capabilities: { extensions: { [MCP_APPS_EXTENSION]: { mimeTypes: [MCP_APP_MIME_TYPE] } } },
      },
    );
    // The SDK's transports satisfy `Transport` at runtime; its optional fields do not survive
    // this repository's `exactOptionalPropertyTypes`.
    await client.connect(transportFor(server) as Transport, { timeout: REQUEST_TIMEOUT_MS });
    return client;
  }

  private connection(name: string): Connection {
    let connection = this.connections.get(name);
    if (!connection) {
      const server = this.servers().find((s) => s.name === name);
      if (!server) throw new Error(`No MCP server named "${name}" on this machine.`);
      const client = this.connect(server);
      connection = { client, views: new Map() };
      // A server that fails to start is tried again on the next request, not cached as broken.
      client.catch(() => {
        if (this.connections.get(name) === connection) this.connections.delete(name);
      });
      this.connections.set(name, connection);
    }
    return connection;
  }

  private async tools(name: string): Promise<Map<string, ToolUi>> {
    const connection = this.connection(name);
    connection.tools ??= (async () => {
      const client = await connection.client;
      const tools = new Map<string, ToolUi>();
      let cursor: string | undefined;
      do {
        const page = await client.listTools(cursor ? { cursor } : {}, {
          timeout: REQUEST_TIMEOUT_MS,
        });
        for (const tool of page.tools) tools.set(tool.name, toolUi(tool._meta));
        cursor = page.nextCursor;
      } while (cursor);
      return tools;
    })();
    connection.tools.catch(() => {
      connection.tools = undefined;
    });
    return connection.tools;
  }

  /** The card `tool` names, or null when the tool has none or the server is unknown here. */
  async view(name: string, tool: string): Promise<McpAppView | null> {
    if (!this.servers().some((s) => s.name === name)) return null;
    const uri = (await this.tools(name)).get(tool)?.resourceUri;
    if (!uri) return null;
    const connection = this.connection(name);
    let view = connection.views.get(uri);
    if (!view) {
      view = (async () => {
        const client = await connection.client;
        const read = await client.readResource({ uri }, { timeout: REQUEST_TIMEOUT_MS });
        return viewFromContents(uri, read.contents);
      })();
      view.catch(() => connection.views.delete(uri));
      connection.views.set(uri, view);
    }
    return view;
  }

  /** A card's call to a tool on its own server; refused when the tool is not visible to apps. */
  async call(
    name: string,
    tool: string,
    args: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    const ui = (await this.tools(name)).get(tool);
    if (!ui) throw new Error(`"${name}" has no tool named "${tool}".`);
    if (!ui.visibility.includes("app")) throw new Error(`Cards may not call "${tool}".`);
    const client = await this.connection(name).client;
    return (await client.callTool({ name: tool, arguments: args }, undefined, {
      timeout: REQUEST_TIMEOUT_MS,
    })) as Record<string, unknown>;
  }

  /** A card reading a resource from its own server. */
  async read(name: string, uri: string): Promise<Record<string, unknown>> {
    const client = await this.connection(name).client;
    return (await client.readResource({ uri }, { timeout: REQUEST_TIMEOUT_MS })) as Record<
      string,
      unknown
    >;
  }

  /** The servers changed: drop every connection, so the next card reads the new setup. */
  reset(): void {
    const old = this.connections;
    this.connections = new Map();
    for (const connection of old.values())
      void connection.client.then((c) => c.close()).catch(() => undefined);
  }

  async close(): Promise<void> {
    const old = [...this.connections.values()];
    this.connections = new Map();
    await Promise.all(
      old.map((c) => c.client.then((client) => client.close()).catch(() => undefined)),
    );
  }
}
