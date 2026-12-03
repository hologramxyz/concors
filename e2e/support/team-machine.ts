import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import type { Browser, Page, Request, Route } from "@playwright/test";
import { expect } from "@playwright/test";
import type { WebSocket as WsSocket } from "ws";
import {
  DaemonConnection,
  describeDaemonEndpoint,
} from "../../packages/daemon-client/src/index.ts";
import type {
  AccessGrant,
  AgentOperation,
  WorkspaceOperation,
} from "../../packages/protocol/src/index.ts";
import { createDaemonServer, type DaemonServer } from "../../packages/daemon/src/server.ts";
import { loadDaemonConfig } from "../../packages/daemon/src/config.ts";
import { TestAgentProvider } from "../../packages/daemon/src/agents/testing/provider.ts";
import { TestAccountBackend } from "../../packages/daemon/src/agents/testing/account.ts";
import {
  encodeIdentity,
  IDENTITY_HEADER,
  type Identity,
} from "../../packages/daemon/src/access/identity.ts";
import { signedIn } from "../signed-in.ts";

// The daemon's own WebSocket client, which can send the headers the managed gateway would.
const NodeSocket = createRequire(new URL("../../packages/daemon/package.json", import.meta.url))(
  "ws",
) as typeof WsSocket;

/*
 * A cloud machine people share, for specs about teams (as in sharing.spec.ts): a real daemon,
 * each browser's socket to `wss://team.example/ws` routed to it with that person's identity as
 * the managed gateway would hand it over, and the control plane mocked around it.
 */

export const SECRET = "e2e-host-secret";
export const HOST = "team.example";
export const TONG: Identity = {
  person: { id: "u-tong", name: "Tong", owner: true },
  owner: true,
  grants: [],
};
export const guest = (id: string, name: string, grants: AccessGrant[]): Identity => ({
  person: { id, name },
  owner: false,
  grants,
});

const MACHINE = {
  id: "team-machine",
  organizationId: "e2e-org",
  createdByUserId: "e2e-user",
  name: "Team machine",
  region: "US-EAST-VA",
  size: "small",
  serviceName: null,
  orderId: null,
  status: "running",
  ovhState: null,
  lastError: null,
  ipv4: null,
  ipv6: null,
  sshUser: "ubuntu",
  accessReadyAt: null,
  reinstallTaskId: null,
  monthlyPrice: null,
  paidUntil: null,
  cancelledAt: null,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  deletedAt: null,
  hostname: HOST,
  agentSeenAt: new Date().toISOString(),
  agentVersion: "0.2.0",
};
export const SHARED_MACHINE = {
  id: MACHINE.id,
  name: MACHINE.name,
  icon: null,
  hostname: HOST,
  connection: "direct",
  status: "running",
  organizationId: "team",
};

const ORGANIZATIONS = (owner: boolean) => [
  {
    id: "e2e-org",
    name: "e2e",
    slug: "e2e",
    logo: null,
    isPersonal: true,
    role: "owner",
    createdAt: "2026-09-07T00:00:00.000Z",
  },
  {
    id: "team",
    name: "Hologram",
    slug: "hologram",
    logo: null,
    isPersonal: false,
    role: owner ? "owner" : "member",
    createdAt: "2026-12-01T00:00:00.000Z",
  },
];

export type Reply = (json: unknown, status?: number) => Promise<void>;
/** A spec's own control-plane routes, tried first; true when it answered. */
export type ExtraRoutes = (
  path: string,
  request: Request,
  reply: Reply,
) => Promise<boolean> | boolean;

export interface Sockets {
  /** Cuts every socket of this browser, as the gateway does with close code 4401. */
  cut(code: number, reason: string): void;
}

export class TeamMachine {
  daemon!: DaemonServer;
  daemonUrl = "";
  directory = "";

  async start(): Promise<void> {
    this.directory = await mkdtemp(join(tmpdir(), "concors-team-"));
    this.daemon = createDaemonServer(loadDaemonConfig({ port: 0, logLevel: "warn" }, {}), {
      workspacePath: join(this.directory, "workspace.sqlite"),
      internalToken: SECRET,
      accountBackendFactory: (info) => new TestAccountBackend(info),
      agentProviderFactory: (cwd, handler, provider, tools) => {
        const agent = new TestAgentProvider(handler, provider, tools);
        agent.cwd = cwd;
        return agent;
      },
    });
    // The app's own origin is the only browser origin a daemon lets in.
    this.daemon.app.addHook("onRequest", async (request) => {
      if (request.headers.origin) request.headers.origin = "http://localhost:1420";
    });
    this.daemonUrl = (await this.daemon.listen()).replace("http", "ws") + "/ws";
  }

  async stop(): Promise<void> {
    await this.daemon?.close();
    if (this.directory) await rm(this.directory, { recursive: true, force: true });
  }

  /** The machine as someone reaches it from outside a browser (Tong's own client, by default). */
  async connect(identity: Identity = TONG): Promise<DaemonConnection> {
    const connection = new DaemonConnection({
      endpoint: describeDaemonEndpoint(this.daemonUrl),
      client: { kind: "test", name: "team setup", version: "0.0.0" },
      webSocketFactory: (url, protocols) =>
        new NodeSocket(url, protocols, {
          headers: {
            authorization: `Bearer ${SECRET}`,
            [IDENTITY_HEADER]: encodeIdentity(identity),
          },
        }) as never,
    });
    connection.subscribeWorkspace(() => undefined);
    await connection.connect();
    await expect.poll(() => connection.workspace).not.toBeNull();
    return connection;
  }

  /**
   * One person's browser: signed in, the control plane mocked, the machine reached as them.
   * `open` is where it starts (the machine itself by default, or a watch link's address).
   */
  async person(
    browser: Browser,
    identity: Identity,
    options: {
      projectId: string;
      routes?: ExtraRoutes;
      /** Answers whole requests first, as a fake that needs the route itself does (direct messages). */
      raw?: (route: Route) => Promise<boolean>;
      open?: string;
      viewport?: { width: number; height: number };
      colorScheme?: "dark" | "light";
    },
  ): Promise<{
    page: Page;
    context: Awaited<ReturnType<Browser["newContext"]>>;
    sockets: Sockets;
  }> {
    const context = await browser.newContext({
      viewport: options.viewport ?? { width: 1360, height: 850 },
      ...(options.colorScheme ? { colorScheme: options.colorScheme } : {}),
    });
    const page = await context.newPage();
    await signedIn(page, identity.person.name);
    const owner = identity.owner;
    await page.route("**/api/v1/**", async (route) => {
      const request = route.request();
      const headers = {
        "access-control-allow-origin": request.headers()["origin"] ?? "*",
        "access-control-allow-credentials": "true",
        "access-control-allow-headers": "authorization, content-type",
        "access-control-allow-methods": "GET, POST, PATCH, DELETE, OPTIONS",
      };
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      if (options.raw && (await options.raw(route))) return;
      const path = new URL(request.url()).pathname;
      const reply: Reply = (json, status = 200) =>
        status === 204
          ? route.fulfill({ status, headers })
          : route.fulfill({ status, headers, json });
      if (options.routes && (await options.routes(path, request, reply))) return;
      if (path === "/api/v1/machines/team-machine/token")
        return reply({ token: "machine-token", expiresAt: new Date(Date.now() + 600_000) }, 201);
      // Seen just now: a machine last seen when this module loaded, many specs earlier in one
      // run, would read as offline.
      const machine = { ...MACHINE, agentSeenAt: new Date().toISOString() };
      if (path === "/api/v1/machines") return reply({ machines: owner ? [machine] : [] });
      if (path === "/api/v1/machines/team-machine") return reply({ machine });
      if (path === "/api/v1/shares")
        return reply({
          machines: owner
            ? []
            : [
                {
                  machine: SHARED_MACHINE,
                  owner: { userId: "u-tong", name: "Tong" },
                  grants: identity.grants,
                },
              ],
        });
      if (path === "/api/v1/organizations") return reply({ organizations: ORGANIZATIONS(owner) });
      if (path === "/api/v1/organizations/team/members")
        return reply({
          members: [
            ["u-tong", "Tong", "owner"],
            ["u-dashk", "Dashk", "member"],
            ["u-simone", "Simone", "member"],
          ].map(([userId, name, role]) => ({
            id: `m-${userId}`,
            userId,
            role,
            name,
            email: `${String(name).toLowerCase()}@hologram.test`,
            image: null,
            createdAt: "2026-12-01T00:00:00.000Z",
          })),
        });
      if (path === "/api/v1/machines/team-machine/shares") return reply({ shares: [] });
      if (path === "/api/v1/invitations") return reply({ invitations: [] });
      return route.fallback();
    });
    const live = new Set<{ close: (options?: { code?: number; reason?: string }) => unknown }>();
    await page.routeWebSocket(`wss://${HOST}/ws`, (client) => {
      const server = new NodeSocket(this.daemonUrl, {
        headers: {
          authorization: `Bearer ${SECRET}`,
          [IDENTITY_HEADER]: encodeIdentity(identity),
        },
      });
      live.add(client);
      const pending: string[] = [];
      client.onMessage((message) => {
        if (server.readyState === NodeSocket.OPEN) server.send(String(message));
        else pending.push(String(message));
      });
      server.on("open", () => {
        for (const message of pending.splice(0)) server.send(message);
      });
      server.on("message", (data) => client.send(String(data)));
      server.on("close", () => client.close());
      client.onClose(() => {
        live.delete(client);
        server.close();
      });
    });
    const sockets: Sockets = {
      cut: (code, reason) => {
        for (const client of live) void client.close({ code, reason });
      },
    };
    if (options.open) {
      await page.goto(options.open);
      return { page, context, sockets };
    }
    await page.goto("/");
    const switcher = page.getByRole("button", { name: "Switch machine", exact: true });
    await switcher.click();
    await page.getByRole("menuitem", { name: /^Team machine/ }).click();
    await expect(switcher).toContainText("Team machine");
    return { page, context, sockets };
  }
}

/** Adds a workspace on the machine for the project directory, as Tong. */
export async function addProject(
  connection: DaemonConnection,
  directory: string,
  name: string,
): Promise<string> {
  const projectId = crypto.randomUUID();
  await connection.executeWorkspace({
    type: "workspace.command",
    commandId: crypto.randomUUID(),
    epoch: connection.workspace?.epoch ?? "",
    operation: { kind: "project.add", projectId, name, directory },
  });
  await expect
    .poll(() => connection.workspace?.projects.some((p) => p.id === projectId))
    .toBe(true);
  return projectId;
}

/** Starts a chat in its own tab and sends it its first message, which names it. */
export async function chatIn(
  connection: DaemonConnection,
  projectId: string,
  name: string,
): Promise<string> {
  const tabId = crypto.randomUUID(),
    paneId = crypto.randomUUID();
  const workspace = () => {
    if (!connection.workspace) throw new Error("Workspace disconnected");
    return connection.workspace;
  };
  const version = workspace().projects.find((p) => p.id === projectId)?.version ?? 0;
  const command = (operation: WorkspaceOperation) =>
    connection.executeWorkspace({
      type: "workspace.command",
      commandId: crypto.randomUUID(),
      epoch: workspace().epoch,
      operation,
    });
  await command({
    kind: "tab.create",
    projectId,
    tabId,
    paneId,
    expectedVersion: version,
    name,
    profile: "chat",
  });
  const started = await act(connection, {
    kind: "start",
    epoch: workspace().epoch,
    projectId,
    tabId,
    paneId,
    expectedVersion: version + 1,
  });
  if (started.outcome.status !== "ok") throw new Error("Could not start a chat");
  const id = started.outcome.conversation.agent.id;
  await expect.poll(() => connection.agents.find((a) => a.id === id)?.status).toBe("idle");
  await say(connection, id, name);
  return id;
}

export function act(connection: DaemonConnection, operation: AgentOperation) {
  return connection.requestAgent(operation, crypto.randomUUID());
}

/** Sends a chat a message and waits for its turn to finish. */
export async function say(connection: DaemonConnection, sessionId: string, text: string) {
  const before = connection.agents.find((a) => a.id === sessionId)?.updatedAt;
  await act(connection, { kind: "send", sessionId, text });
  await expect
    .poll(() => {
      const agent = connection.agents.find((a) => a.id === sessionId);
      return agent?.status === "done" && agent.updatedAt !== before;
    })
    .toBe(true);
}

export async function openChat(page: Page, name: string) {
  const sidebar = page.getByRole("navigation", { name: "Primary" });
  await sidebar.getByText(name, { exact: true }).first().click();
  await expect(page.getByRole("log", { name: "Chat timeline" }).first()).toBeVisible();
}

/**
 * Screenshots of what a page shows now, light and dark, at the desktop size and at 375px (a
 * phone's width), for the build's review folder. The page is left as it was.
 */
export async function shoot(page: Page, folder: string, name: string): Promise<void> {
  const size = page.viewportSize() ?? { width: 1360, height: 850 };
  const sizes = [
    { suffix: "", width: size.width, height: size.height },
    { suffix: "-375", width: 375, height: 812 },
  ];
  for (const each of sizes) {
    if (each.width !== size.width) await page.setViewportSize(each);
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.waitForTimeout(200);
      await page.screenshot({ path: join(folder, `${name}${each.suffix}-${scheme}.png`) });
    }
  }
  await page.setViewportSize(size);
  await page.emulateMedia({ colorScheme: null });
}
