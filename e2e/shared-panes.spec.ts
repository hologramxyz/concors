import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import type { Page, Route } from "@playwright/test";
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
 * Each person has their own machine. Tong works on his; Dashk shares two chats from his own with
 * Tong, one he may steer and one he may only watch. Tong opens them from "Shared with you" as panes
 * beside his own chat, on his own desk, and the app reaches Dashk's machine with Tong's own
 * identity (as the managed gateway would hand it over). Then Dashk's machine goes offline, and then
 * Dashk stops sharing.
 */

const SECRET = "e2e-host-secret";
const SHOTS = process.env["CONCORS_E2E_SHOTS"] ?? "/dev/shm/pw-share-shots/shared-panes";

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
    machine("concors-tong-box-"),
    machine("concors-dashk-box-"),
  ]);
  await mkdir(SHOTS, { recursive: true });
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
    client: { kind: "test", name: "shared panes setup", version: "0.0.0" },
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

async function chatIn(connection: DaemonConnection, projectId: string, name: string) {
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
  return id;
}

/** Tong's own ChatGPT login on Dashk's machine, which his prompts there run on. */
async function connectAccount(box: Machine, personId: string) {
  const home = join(
    box.directory,
    "accounts",
    "codex",
    `person-${createHash("sha256").update(personId).digest("hex").slice(0, 32)}`,
  );
  await mkdir(home, { recursive: true });
  await writeFile(join(home, "auth.json"), "{}");
}

const machineRecord = (id: string, name: string, hostname: string) => ({
  id,
  organizationId: "e2e-org",
  createdByUserId: "e2e-user",
  name,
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
  hostname,
  agentSeenAt: new Date().toISOString(),
  agentVersion: "0.2.0",
});
const TONG_MACHINE = machineRecord("tong-machine", "Tong box", "tong.example");

/** What the control plane and Dashk's machine say, changed by the test as it goes. */
interface World {
  grants: AccessGrant[];
  /** The names the control plane keeps with the shares. */
  names: { workspaces: unknown[]; chats: unknown[] };
  /** Dashk's machine cannot be reached: no token, no socket. */
  offline: boolean;
  /** The gateway cannot be reached, even though the control plane still lists it as running. */
  unreachable?: boolean;
  /** Dashk stopped sharing: no shares, and the control plane refuses a token. */
  revoked: boolean;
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
    if (path === "/api/v1/machines/dashk-machine/token") {
      if (world.revoked) return reply({ statusCode: 404, message: "Machine not found" }, 404);
      if (world.offline) return reply({ statusCode: 503, message: "Unavailable" }, 503);
      return token();
    }
    if (path === "/api/v1/machines") return reply({ machines: [TONG_MACHINE] });
    if (path === "/api/v1/machines/tong-machine") return reply({ machine: TONG_MACHINE });
    if (path === "/api/v1/shares")
      return reply({
        machines: world.revoked
          ? []
          : [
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
    (target: string, identity: () => Identity) =>
    async (client: {
      onMessage: (handler: (message: string | Buffer) => void) => void;
      onClose: (handler: () => void) => void;
      send: (message: string) => void;
      close: () => void;
    }) => {
      const server = new NodeSocket(target, {
        headers: {
          authorization: `Bearer ${SECRET}`,
          [IDENTITY_HEADER]: encodeIdentity(identity()),
        },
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
  await page.routeWebSocket(
    "wss://tong.example/ws",
    bridge(tongBox.url, () => owner("u-tong", "Tong")),
  );
  const toDashk = bridge(dashkBox.url, () => ({
    person: { id: "u-tong", name: "Tong" },
    owner: false,
    grants: world.grants,
  }));
  await page.routeWebSocket("wss://dashk.example/ws", (client) => {
    if (world.offline || world.unreachable || world.revoked) return client.close();
    void toDashk(client);
  });
  return {
    /** Cuts every open socket to Dashk's machine, as a network drop would. */
    drop() {
      for (const socket of sockets) if (socket.url?.startsWith(dashkBox.url)) socket.terminate();
    },
  };
}

/** The screen as it is, dark and light. */
async function shots(page: Page, name: string) {
  for (const scheme of ["dark", "light"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    // Buttons fade their colors; a shot taken mid-fade shows the other scheme's text.
    await page.waitForTimeout(400);
    await page.screenshot({ path: join(SHOTS, `${name}-${scheme}.png`) });
  }
  await page.emulateMedia({ colorScheme: "dark" });
}

test("a teammate's chats open as panes beside your own, as your role allows", async ({ page }) => {
  test.setTimeout(180_000);
  const tong = await connect(tongBox, owner("u-tong", "Tong"));
  const dashk = await connect(dashkBox, owner("u-dashk", "Dashk"));
  const desk = await workspaceWith(tong, "Concors site", tongBox.directory);
  await chatIn(tong, desk, "Pricing page fix");
  const ava = await workspaceWith(dashk, "Ava Studio", dashkBox.directory);
  const signup = await chatIn(dashk, ava, "Signup bug");
  const notes = await chatIn(dashk, ava, "Release notes");
  await chatIn(dashk, ava, "Not shared");
  await connectAccount(dashkBox, "u-tong");
  const world: World = {
    grants: [
      { p: ava, s: signup, r: "steer" },
      { p: ava, s: notes, r: "watch" },
    ],
    names: {
      workspaces: [{ projectId: ava, name: "Ava Studio" }],
      chats: [
        { projectId: ava, sessionId: signup, name: "Signup bug" },
        { projectId: ava, sessionId: notes, name: "Release notes" },
      ],
    },
    offline: false,
    revoked: false,
  };

  await page.setViewportSize({ width: 1360, height: 850 });
  const network = await tongBrowser(page, world);
  await page.goto("/");
  const switcher = page.getByRole("button", { name: "Switch machine", exact: true });
  await switcher.click();
  await page.getByRole("menuitem", { name: /^Tong box/ }).click();
  await expect(switcher).toContainText("Tong box");
  const sidebar = page.getByRole("navigation", { name: "Primary" });
  await sidebar.getByText("Pricing page fix", { exact: true }).click();

  // "Shared with you": Dashk's workspace with his initial, and only the chats he shared.
  const shared = sidebar.getByRole("region", { name: "Shared with you" });
  await expect(shared.getByRole("button", { name: "Ava Studio, shared by Dashk" })).toBeVisible();
  await expect(shared.getByRole("button", { name: /Signup bug/ })).toBeVisible();
  await expect(shared.getByRole("button", { name: /Release notes/ })).toBeVisible();
  await expect(shared.getByText("Not shared")).toHaveCount(0);

  // Steer: the chat opens beside Tong's own, says whose machine it is, and takes his message.
  await shared.getByRole("button", { name: /Signup bug/ }).click();
  const pane = page.locator('[data-remote-pane="dashk-machine"]');
  await expect(pane).toHaveCount(1);
  await expect(page.locator("[data-pane-id]")).toHaveCount(2);
  const header = pane.locator("header");
  await expect(header).toContainText("Signup bug");
  await expect(header).toContainText("Dashk's machine");
  await expect(header.getByLabel("Your role: Steer")).toBeVisible();
  const composer = pane.getByRole("textbox").last();
  await composer.fill("Please also check plus addresses");
  await composer.press("Enter");
  await expect(
    pane.locator(".mobile-user-bubble").filter({ hasText: "Please also check plus addresses" }),
  ).toBeVisible();
  await expect
    .poll(() => dashk.agents.find((agent) => agent.id === signup)?.status, { timeout: 20_000 })
    .toBe("done");
  await shots(page, "1-steer-pane");

  // Opening it again focuses the same pane rather than adding another.
  await shared.getByRole("button", { name: /Signup bug/ }).click();
  await expect(page.locator("[data-pane-id]")).toHaveCount(2);

  // Watch: the pane shows the chat with the note in place of a composer.
  await shared.getByRole("button", { name: /Release notes/ }).click();
  const watching = page.locator('[data-remote-pane="dashk-machine"]').filter({
    hasText: "Release notes",
  });
  await expect(watching.locator("header").getByLabel("Your role: Watch")).toBeVisible();
  await expect(watching.getByText("You can watch this chat.", { exact: false })).toBeVisible();
  await expect(watching.getByRole("textbox")).toHaveCount(0);
  await shots(page, "2-watch-pane");

  // A narrow pane keeps the owner's initial and the role; the machine's name is in the tooltip.
  const narrowHeader = watching.locator("header");
  await expect(narrowHeader.getByLabel("Your role: Watch")).toBeVisible();
  const machineName = narrowHeader.locator("[data-remote-machine] span").last();
  await expect
    .poll(() => machineName.evaluate((el) => getComputedStyle(el).position))
    .toBe("absolute");
  await narrowHeader.locator("[data-remote-machine]").hover();
  await expect(page.getByText("This chat runs on Dashk's machine")).toBeVisible();
  await shots(page, "2b-narrow-header");
  await page.mouse.move(0, 0);

  // Dashk's machine refuses a message from a Watcher, whatever the app shows.
  const asWatcher = await connect(dashkBox, {
    person: { id: "u-tong", name: "Tong" },
    owner: false,
    grants: world.grants,
  });
  const refused = await asWatcher.requestAgent(
    { kind: "send", sessionId: notes, text: "let me in" },
    crypto.randomUUID(),
  );
  expect(refused.outcome).toMatchObject({ status: "error" });
  asWatcher.disconnect();

  // The panes are part of Tong's desk: they come back after a reload.
  await page.reload();
  await expect(page.locator('[data-remote-pane="dashk-machine"]')).toHaveCount(2);
  await expect(
    page.locator('[data-remote-pane="dashk-machine"]').filter({ hasText: "Signup bug" }),
  ).toContainText("Please also check plus addresses");

  // Dashk's machine goes offline: the panes say so, and come back with it.
  world.offline = true;
  network.drop();
  await expect(page.getByText("Dashk's machine is offline").first()).toBeVisible({
    timeout: 30_000,
  });
  await expect(
    page.locator("[data-pane-id]").filter({ hasText: "Pricing page fix" }),
  ).toBeVisible();
  // The sidebar keeps what was shared, by the names kept with the shares.
  await expect(
    shared.getByRole("button", { name: "Ava Studio, shared by Dashk, offline" }),
  ).toBeVisible({ timeout: 30_000 });
  await expect(shared.getByRole("button", { name: "Signup bug" })).toBeVisible();
  await expect(shared.getByRole("button", { name: "Release notes" })).toBeVisible();
  await shots(page, "3-offline");
  world.offline = false;
  await page.getByRole("button", { name: "Try again" }).first().click();
  await expect(
    page.locator('[data-remote-pane="dashk-machine"]').filter({ hasText: "Signup bug" }),
  ).toContainText("Please also check plus addresses", { timeout: 30_000 });

  // Dashk stops sharing: the panes say so, and the sidebar section goes away.
  world.revoked = true;
  network.drop();
  await page.reload();
  await expect(page.getByText("Dashk stopped sharing this chat").first()).toBeVisible({
    timeout: 30_000,
  });
  await expect(sidebar.getByRole("region", { name: "Shared with you" })).toHaveCount(0);
  await expect(page.getByText("Please also check plus addresses")).toHaveCount(0);
  await shots(page, "4-revoked");

  tong.disconnect();
  dashk.disconnect();
});

test("the selected shared machine survives reload until access is revoked", async ({ page }) => {
  const dashk = await connect(dashkBox, owner("u-dashk", "Dashk"));
  try {
    const project = await workspaceWith(dashk, "Shared desk", dashkBox.directory);
    const world: World = {
      grants: [{ p: project, r: "watch" }],
      offline: false,
      revoked: false,
    };
    await tongBrowser(page, world);
    await page.goto("/");
    const switcher = page.getByRole("button", { name: "Switch machine", exact: true });
    await switcher.click();
    await page.getByRole("menuitem", { name: "Dashk box, shared by Dashk" }).click();
    await expect(switcher).toContainText("Dashk box");

    await page.reload();
    await expect(switcher).toContainText("Dashk box");
    await switcher.click();
    await expect(
      page.getByRole("menuitem", { name: "Dashk box, shared by Dashk Selected" }),
    ).toBeVisible();

    world.revoked = true;
    await page.reload();
    await expect(switcher).toContainText("This computer");
    await switcher.click();
    await expect(page.getByRole("menuitem", { name: /Dashk box/ })).toHaveCount(0);
  } finally {
    dashk.disconnect();
  }
});

test("an unreachable saved shared machine does not trap startup", async ({ page }) => {
  const dashk = await connect(dashkBox, owner("u-dashk", "Dashk"));
  try {
    const project = await workspaceWith(dashk, "Unreachable desk", dashkBox.directory);
    const world: World = {
      grants: [{ p: project, r: "watch" }],
      offline: false,
      revoked: false,
    };
    await tongBrowser(page, world);
    await page.goto("/");
    const switcher = page.getByRole("button", { name: "Switch machine", exact: true });
    await switcher.click();
    await page.getByRole("menuitem", { name: "Dashk box, shared by Dashk" }).click();
    await expect(switcher).toContainText("Dashk box");

    world.unreachable = true;
    await page.reload();
    await expect(switcher).toContainText("Dashk box");
    await switcher.click();
    await page.getByRole("menuitem", { name: "This computer", exact: true }).click();
    await expect(switcher).toContainText("This computer");
  } finally {
    dashk.disconnect();
  }
});
