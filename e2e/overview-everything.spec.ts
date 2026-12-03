import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import type { Locator, Page, Route } from "@playwright/test";
import type { WebSocket as WsSocket } from "ws";
import { DaemonConnection, describeDaemonEndpoint } from "../packages/daemon-client/src/index.ts";
import type {
  AccessGrant,
  AgentOperation,
  WorkspaceOperation,
} from "../packages/protocol/src/index.ts";
import { createDaemonServer, type DaemonServer } from "../packages/daemon/src/server.ts";
import { loadDaemonConfig } from "../packages/daemon/src/config.ts";
import { TestAgentProvider } from "../packages/daemon/src/agents/testing/provider.ts";
import { TestAccountBackend } from "../packages/daemon/src/agents/testing/account.ts";
import {
  encodeIdentity,
  IDENTITY_HEADER,
  type Identity,
} from "../packages/daemon/src/access/identity.ts";
import { test, expect, signedIn } from "./signed-in.ts";

const NodeSocket = createRequire(new URL("../packages/daemon/package.json", import.meta.url))(
  "ws",
) as typeof WsSocket;

/*
 * Overview lists everything Tong can see: his own machine's chats and those Dashk shares from his.
 * Where each card goes follows what Tong may do on Dashk's machine: Admin and Steer chats wait on
 * him under Needs you, a Watch chat waits on Dashk under Working. Then Dashk's machine goes
 * offline, and its cards stay as last seen, faded.
 */

const SECRET = "e2e-host-secret";

interface Machine {
  daemon: DaemonServer;
  url: string;
  directory: string;
}
async function machine(prefix: string): Promise<Machine> {
  const directory = await mkdtemp(join(tmpdir(), prefix));
  const daemon = createDaemonServer(loadDaemonConfig({ port: 0, logLevel: "warn" }, {}), {
    workspacePath: join(directory, "workspace.sqlite"),
    internalToken: SECRET,
    accountBackendFactory: (info) => new TestAccountBackend(info),
    agentProviderFactory: (cwd, handler, provider, tools) => {
      const agent = new TestAgentProvider(handler, provider, tools);
      agent.cwd = cwd;
      return agent;
    },
  });
  daemon.app.addHook("onRequest", async (request) => {
    if (request.headers.origin) request.headers.origin = "http://localhost:1420";
  });
  const url = (await daemon.listen()).replace("http", "ws") + "/ws";
  return { daemon, url, directory };
}

let tongBox: Machine;
let dashkBox: Machine;
test.beforeAll(async () => {
  [tongBox, dashkBox] = await Promise.all([
    machine("concors-overview-tong-"),
    machine("concors-overview-dashk-"),
  ]);
});
test.afterAll(async () => {
  for (const box of [tongBox, dashkBox]) {
    await box?.daemon.close();
    if (box?.directory) await rm(box.directory, { recursive: true, force: true });
  }
});

const owner = (id: string, name: string): Identity => ({
  person: { id, name, owner: true },
  owner: true,
  grants: [],
});

async function connect(box: Machine, identity: Identity) {
  const connection = new DaemonConnection({
    endpoint: describeDaemonEndpoint(box.url),
    client: { kind: "test", name: "overview everything setup", version: "0.0.0" },
    webSocketFactory: (url, protocols) =>
      new NodeSocket(url, protocols, {
        headers: { authorization: `Bearer ${SECRET}`, [IDENTITY_HEADER]: encodeIdentity(identity) },
      }) as never,
  });
  connection.subscribeWorkspace(() => undefined);
  await connection.connect();
  await expect.poll(() => connection.workspace).not.toBeNull();
  return connection;
}

async function workspaceWith(connection: DaemonConnection, name: string, directory: string) {
  const projectId = crypto.randomUUID();
  await connection.executeWorkspace({
    type: "workspace.command",
    commandId: crypto.randomUUID(),
    epoch: connection.workspace?.epoch ?? "",
    operation: { kind: "project.add", projectId, name, directory },
  });
  return projectId;
}

/** A chat open in its own tab that has replied once, then asks to run a command. */
async function waitingChat(
  connection: DaemonConnection,
  projectId: string,
  name: string,
  ask: string,
) {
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
  const act = (operation: AgentOperation) =>
    connection.requestAgent(operation, crypto.randomUUID());
  const started = await act({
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
  await act({ kind: "send", sessionId: id, text: name });
  await expect.poll(() => connection.agents.find((a) => a.id === id)?.status).toBe("done");
  await act({ kind: "send", sessionId: id, text: ask });
  await expect.poll(() => connection.agents.find((a) => a.id === id)?.status).toBe("needs_input");
  return id;
}

const TONG_MACHINE = {
  id: "tong-machine",
  organizationId: "e2e-org",
  createdByUserId: "e2e-user",
  name: "Tong box",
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
  hostname: "tong.example",
  agentSeenAt: new Date().toISOString(),
  agentVersion: "0.2.0",
};

interface World {
  grants: AccessGrant[];
  names: { workspaces: unknown[]; chats: unknown[] };
  offline: boolean;
}

async function tongBrowser(page: Page, world: World) {
  await signedIn(page, "Tong");
  const sockets = new Set<WsSocket>();
  await page.route("**/api/v1/**", async (route: Route) => {
    const request = route.request();
    const headers = {
      "access-control-allow-origin": request.headers()["origin"] ?? "*",
      "access-control-allow-credentials": "true",
      "access-control-allow-headers": "authorization, content-type",
      "access-control-allow-methods": "GET, POST, PATCH, DELETE, OPTIONS",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const path = new URL(request.url()).pathname;
    const reply = (json: unknown, status = 200) => route.fulfill({ status, headers, json });
    const token = () =>
      reply({ token: "machine-token", expiresAt: new Date(Date.now() + 600_000) }, 201);
    if (path === "/api/v1/machines/tong-machine/token") return token();
    if (path === "/api/v1/machines/dashk-machine/token")
      return world.offline ? reply({ statusCode: 503, message: "Unavailable" }, 503) : token();
    if (path === "/api/v1/machines") return reply({ machines: [TONG_MACHINE] });
    if (path === "/api/v1/machines/tong-machine") return reply({ machine: TONG_MACHINE });
    if (path === "/api/v1/shares")
      return reply({
        machines: [
          {
            machine: {
              id: "dashk-machine",
              name: "Dashk box",
              icon: null,
              hostname: "dashk.example",
              connection: "direct",
              status: world.offline ? "offline" : "running",
              organizationId: "team",
            },
            owner: { userId: "u-dashk", name: "Dashk" },
            grants: world.grants,
            names: world.names,
          },
        ],
      });
    if (path === "/api/v1/organizations")
      return reply({
        organizations: [
          {
            id: "e2e-org",
            name: "e2e",
            slug: "e2e",
            logo: null,
            isPersonal: true,
            role: "owner",
            createdAt: "2026-09-07T00:00:00.000Z",
          },
        ],
      });
    if (path === "/api/v1/invitations") return reply({ invitations: [] });
    if (path.endsWith("/shares")) return reply({ shares: [] });
    return route.fallback();
  });
  const bridge =
    (target: string, identity: Identity) =>
    async (client: {
      onMessage: (handler: (message: string | Buffer) => void) => void;
      onClose: (handler: () => void) => void;
      send: (message: string) => void;
      close: () => void;
    }) => {
      const server = new NodeSocket(target, {
        headers: { authorization: `Bearer ${SECRET}`, [IDENTITY_HEADER]: encodeIdentity(identity) },
      });
      sockets.add(server);
      const pending: string[] = [];
      client.onMessage((message) => {
        if (server.readyState === NodeSocket.OPEN) server.send(String(message));
        else pending.push(String(message));
      });
      server.on("open", () => {
        for (const message of pending.splice(0)) server.send(message);
      });
      server.on("message", (data) => client.send(String(data)));
      server.on("close", () => {
        sockets.delete(server);
        client.close();
      });
      client.onClose(() => server.close());
    };
  await page.routeWebSocket("wss://tong.example/ws", bridge(tongBox.url, owner("u-tong", "Tong")));
  const toDashk = bridge(dashkBox.url, {
    person: { id: "u-tong", name: "Tong" },
    owner: false,
    grants: world.grants,
  });
  await page.routeWebSocket("wss://dashk.example/ws", (client) => {
    if (world.offline) return client.close();
    void toDashk(client);
  });
  return {
    drop() {
      for (const socket of sockets) if (socket.url?.startsWith(dashkBox.url)) socket.terminate();
    },
  };
}

async function shots(page: Page, name: string, target?: Locator) {
  const directory = process.env["CONCORS_OVERVIEW_SHOTS"] ?? test.info().outputDir;
  await mkdir(directory, { recursive: true });
  for (const scheme of ["dark", "light"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.waitForTimeout(400);
    const path = join(directory, `${name}-${scheme}.png`);
    await (target ? target.screenshot({ path }) : page.screenshot({ path }));
  }
  await page.emulateMedia({ colorScheme: "dark" });
}

const card = (scope: Locator, name: string) =>
  scope
    .locator("[data-overview-card]")
    .filter({ has: scope.page().getByText(name, { exact: true }) });

test("Overview lists what is shared with you, where your role on each chat puts it", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const tong = await connect(tongBox, owner("u-tong", "Tong"));
  const dashk = await connect(dashkBox, owner("u-dashk", "Dashk"));
  const desk = await workspaceWith(tong, "Concors site", tongBox.directory);
  await waitingChat(tong, desk, "Changelog page", "Please approve the test command");
  const ava = await workspaceWith(dashk, "Ava Studio", dashkBox.directory);
  const signup = await waitingChat(dashk, ava, "Signup bug", "Please approve the test command");
  // Steer approves ordinary steps, such as a plan; a command needs an Admin.
  const docs = await waitingChat(dashk, ava, "Docs typo", "primitive-plan");
  const deploy = await waitingChat(dashk, ava, "Deploy", "Please approve the build");
  const notes = await waitingChat(dashk, ava, "Release notes", "Please approve the build");
  const world: World = {
    grants: [
      { p: ava, s: signup, r: "admin" },
      { p: ava, s: docs, r: "steer" },
      { p: ava, s: deploy, r: "steer" },
      { p: ava, s: notes, r: "watch" },
    ],
    names: {
      workspaces: [{ projectId: ava, name: "Ava Studio" }],
      chats: [
        { projectId: ava, sessionId: signup, name: "Signup bug" },
        { projectId: ava, sessionId: docs, name: "Docs typo" },
        { projectId: ava, sessionId: deploy, name: "Deploy" },
        { projectId: ava, sessionId: notes, name: "Release notes" },
      ],
    },
    offline: false,
  };

  await page.setViewportSize({ width: 1360, height: 850 });
  const network = await tongBrowser(page, world);
  await page.goto("/");
  const switcher = page.getByRole("button", { name: "Switch machine", exact: true });
  await switcher.click();
  await page.getByRole("menuitem", { name: /^Tong box/ }).click();
  await expect(switcher).toContainText("Tong box");
  const sidebar = page.getByRole("navigation", { name: "Primary" });
  await sidebar.getByRole("button", { name: /^Overview/ }).click();
  const overview = page.getByTestId("overview-page");

  // Needs you holds what Tong can act on: his own approval, and Dashk's Admin and Steer chats.
  const needs = overview.getByRole("region", { name: "Needs you" });
  await expect(card(needs, "Signup bug")).toBeVisible({ timeout: 30_000 });
  await expect(card(needs, "Changelog page")).toBeVisible();
  await expect(card(needs, "Docs typo")).toBeVisible();
  await expect(needs.locator("[data-overview-card]")).toHaveCount(3);
  await expect(card(needs, "Signup bug").getByRole("button", { name: "Allow once" })).toBeEnabled();
  await expect(card(needs, "Signup bug")).toContainText("Ava Studio");
  // Whose chat each card is.
  await expect(card(needs, "Signup bug").getByLabel("Dashk's chat")).toBeVisible();
  await expect(card(needs, "Changelog page").getByLabel("Tong's chat")).toBeVisible();
  // A Watch chat waits on Dashk: under Working, saying so, with nothing to press.
  const working = overview.getByRole("region", { name: "Working" });
  const waiting = card(working, "Release notes");
  await expect(waiting).toContainText("Waiting on Dashk to allow echo test");
  await expect(
    waiting.getByRole("button", { name: /Allow once|Decline|Ask Supervisor/ }),
  ).toHaveCount(0);
  // Commands need an Admin to approve: Tong's Steer chat with one waits on Dashk too.
  const command = card(working, "Deploy");
  await expect(command).toContainText("Waiting on Dashk to allow echo test");
  await expect(command.getByRole("button", { name: /Allow once|Decline/ })).toHaveCount(0);
  // The sidebar counts only what Tong can act on.
  await expect(sidebar.getByRole("button", { name: "Overview, 3 need you" })).toBeVisible();
  await page.mouse.move(0, 0);
  await shots(page, "e02-everything");
  await shots(page, "e05-watch-waiting", waiting);

  // The filter: Everything, then My machine, Shared with me, and each machine's workspaces.
  const filter = overview.getByRole("button", { name: "Workspace: Everything" });
  await filter.click();
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitemradio")).toHaveText([
    "Everything",
    "My machine",
    "Shared with me",
    "Concors site",
    "Ava Studio",
  ]);
  await expect(menu.getByRole("group", { name: "Tong box (yours)" })).toContainText("Concors site");
  await expect(menu.getByRole("group", { name: "Dashk's machine" })).toContainText("Ava Studio");
  await shots(page, "e03-filter");
  await menu.getByRole("menuitemradio", { name: "Shared with me" }).click();
  await expect(card(overview, "Changelog page")).toHaveCount(0);
  await expect(card(overview, "Signup bug")).toBeVisible();
  await overview.getByRole("button", { name: "Workspace: Shared with me" }).click();
  await page.getByRole("menuitemradio", { name: "Concors site" }).click();
  await expect(card(overview, "Signup bug")).toHaveCount(0);
  await expect(card(overview, "Changelog page")).toBeVisible();
  await overview.getByRole("button", { name: "Workspace: Concors site" }).click();
  await page.getByRole("menuitemradio", { name: "Everything" }).click();
  await expect(card(overview, "Signup bug")).toBeVisible();

  // The board, the same cards a column each.
  await overview.getByRole("tab", { name: "Board" }).click();
  await expect(overview.getByRole("region", { name: "Working" })).toContainText("Release notes");
  await shots(page, "e04-board-everything");
  await overview.getByRole("tab", { name: "List" }).click();

  // Allow once on Dashk's machine, from Tong's Overview: Dashk's machine takes it.
  await card(needs, "Signup bug").getByRole("button", { name: "Allow once" }).click();
  await expect
    .poll(() => dashk.agents.find((agent) => agent.id === signup)?.status, { timeout: 20_000 })
    .not.toBe("needs_input");
  await expect(card(needs, "Signup bug")).toHaveCount(0);
  await expect(sidebar.getByRole("button", { name: "Overview, 2 need you" })).toBeVisible();

  // Dashk's machine goes offline: its cards stay where they were, faded, and do nothing.
  world.offline = true;
  network.drop();
  const offline = card(needs, "Docs typo");
  await expect(offline).toHaveAttribute("data-overview-offline", "", { timeout: 30_000 });
  await expect(offline).toContainText("Dashk's machine is offline");
  await expect(offline.getByRole("button")).toHaveCount(0);
  await expect(card(working, "Release notes")).toHaveAttribute("data-overview-offline", "");
  await expect(sidebar.getByRole("button", { name: "Overview, 1 need you" })).toBeVisible();
  await page.mouse.move(0, 0);
  await shots(page, "e06-offline");

  tong.disconnect();
  dashk.disconnect();
});
