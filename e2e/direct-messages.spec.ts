import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import type { Browser, Page } from "@playwright/test";
import type { WebSocket as WsSocket } from "ws";
import { DaemonConnection, describeDaemonEndpoint } from "../packages/daemon-client/src/index.ts";
import type { AgentOperation, WorkspaceOperation } from "../packages/protocol/src/index.ts";
import { createDaemonServer, type DaemonServer } from "../packages/daemon/src/server.ts";
import { loadDaemonConfig } from "../packages/daemon/src/config.ts";
import { TestAgentProvider } from "../packages/daemon/src/agents/testing/provider.ts";
import { TestAccountBackend } from "../packages/daemon/src/agents/testing/account.ts";
import {
  encodeIdentity,
  IDENTITY_HEADER,
  type Identity,
} from "../packages/daemon/src/access/identity.ts";
import { FakeDirectMessages, type FakePerson } from "./support/direct-messages.ts";
import { useTestCodex } from "./support/codex-path.ts";
import { test, expect, signedIn } from "./signed-in.ts";

const NodeSocket = createRequire(new URL("../packages/daemon/package.json", import.meta.url))(
  "ws",
) as typeof WsSocket;

/*
 * Direct messages between Tong and Dashk, with Tong's bot: the sidebar section, New message, a
 * group with a live session card and a tagged bot answering, and what Dashk sees of the same
 * conversation (a chat he cannot open is only "Private chat"). A person with no team sees none of
 * it. The control plane is faked (support/direct-messages.ts); the machine is a real daemon.
 */

const SECRET = "e2e-dm-secret";
const HOST = "dm.example";
const SHOTS = process.env["CONCORS_E2E_SHOTS"] ?? "/dev/shm/pw-dm-shots";
let daemon: DaemonServer;
let daemonUrl = "";
let directory = "";
let restorePath: (() => void) | undefined;

test.beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), "concors-dm-"));
  restorePath = useTestCodex(directory);
  daemon = createDaemonServer(loadDaemonConfig({ port: 0, logLevel: "warn" }, {}), {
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
  daemonUrl = (await daemon.listen()).replace("http", "ws") + "/ws";
  await mkdir(SHOTS, { recursive: true });
});

test.afterAll(async () => {
  try {
    await daemon?.close();
  } finally {
    restorePath?.();
  }
  if (directory) await rm(directory, { recursive: true, force: true });
});

const TONG: FakePerson = { id: "u-tong", name: "Tong" };
const DASHK: FakePerson = { id: "u-dashk", name: "Dashk" };
const SIMONE: FakePerson = { id: "u-simone", name: "Simone" };

const MACHINE = {
  id: "dm-machine",
  organizationId: "e2e-org",
  createdByUserId: "u-tong",
  name: "Hologram box",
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

const organizations = (team: boolean, owner: boolean) => [
  {
    id: "e2e-org",
    name: "e2e",
    slug: "e2e",
    logo: null,
    isPersonal: true,
    role: "owner",
    createdAt: "2026-09-07T00:00:00.000Z",
  },
  ...(team
    ? [
        {
          id: "team",
          name: "Hologram",
          slug: "hologram",
          logo: null,
          isPersonal: false,
          role: owner ? "owner" : "member",
          createdAt: "2026-12-01T00:00:00.000Z",
        },
      ]
    : []),
];

/** One person's browser on the machine, signed in, with the control plane faked. */
async function person(
  browser: Browser,
  who: FakePerson,
  identity: Identity,
  dms: FakeDirectMessages | null,
  options: {
    width?: number;
    dark?: boolean;
    /** A workspace on Simone's machine, shared with this person ("Shared with you"). */
    fromSimone?: { url: string; grants: Identity["grants"] };
  } = {},
) {
  const context = await browser.newContext({
    viewport: { width: options.width ?? 1360, height: 850 },
    colorScheme: options.dark === false ? "light" : "dark",
  });
  const page = await context.newPage();
  await signedIn(page, who.name);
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
    if (dms && (await dms.handle(route, who))) return;
    const path = new URL(request.url()).pathname;
    const reply = (json: unknown, status = 200) => route.fulfill({ status, headers, json });
    if (path === "/api/v1/me")
      return reply({
        user: {
          id: who.id,
          name: who.name,
          email: `${who.name.toLowerCase()}@hologram.test`,
          emailVerified: true,
          image: null,
          createdAt: "2026-09-07T00:00:00.000Z",
          updatedAt: "2026-09-07T00:00:00.000Z",
        },
        session: {
          id: "e2e-session",
          expiresAt: "2036-01-01T00:00:00.000Z",
          activeOrganizationId: dms ? "team" : "e2e-org",
        },
      });
    if (path === `/api/v1/machines/${MACHINE.id}/token`)
      return reply({ token: "machine-token", expiresAt: new Date(Date.now() + 600_000) }, 201);
    if (path === "/api/v1/machines") return reply({ machines: owner ? [MACHINE] : [] });
    if (path === `/api/v1/machines/${MACHINE.id}`) return reply({ machine: MACHINE });
    if (path === "/api/v1/machines/simone-machine/token" && options.fromSimone)
      return reply({ token: "machine-token", expiresAt: new Date(Date.now() + 600_000) }, 201);
    if (path === "/api/v1/shares")
      return reply({
        machines: owner
          ? options.fromSimone
            ? [
                {
                  machine: {
                    id: "simone-machine",
                    name: "Simone box",
                    icon: null,
                    hostname: "simone.example",
                    connection: "direct",
                    status: "running",
                    organizationId: "team",
                  },
                  owner: { userId: SIMONE.id, name: SIMONE.name },
                  grants: options.fromSimone.grants,
                },
              ]
            : []
          : [
              {
                machine: {
                  id: MACHINE.id,
                  name: MACHINE.name,
                  icon: null,
                  hostname: HOST,
                  connection: "direct",
                  status: "running",
                  organizationId: "team",
                },
                owner: { userId: TONG.id, name: TONG.name },
                grants: identity.grants,
              },
            ],
      });
    if (path === "/api/v1/organizations")
      return reply({ organizations: organizations(!!dms, owner) });
    if (path === "/api/v1/organizations/team/members")
      return reply({
        members: [TONG, DASHK, SIMONE].map((member, index) => ({
          id: `m-${member.id}`,
          userId: member.id,
          role: index === 0 ? "owner" : "member",
          name: member.name,
          email: `${member.name.toLowerCase()}@hologram.test`,
          image: null,
          createdAt: "2026-12-01T00:00:00.000Z",
        })),
      });
    if (path === `/api/v1/machines/${MACHINE.id}/shares`) return reply({ shares: [] });
    if (path === "/api/v1/invitations") return reply({ invitations: [] });
    return route.fallback();
  });
  await page.routeWebSocket(`wss://${HOST}/ws`, (client) => {
    const server = new NodeSocket(daemonUrl, {
      headers: { authorization: `Bearer ${SECRET}`, [IDENTITY_HEADER]: encodeIdentity(identity) },
    });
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
    client.onClose(() => server.close());
  });
  const fromSimone = options.fromSimone;
  if (fromSimone)
    await page.routeWebSocket("wss://simone.example/ws", (client) => {
      const server = new NodeSocket(fromSimone.url, {
        headers: {
          authorization: `Bearer ${SECRET}`,
          [IDENTITY_HEADER]: encodeIdentity({
            person: { id: who.id, name: who.name },
            owner: false,
            grants: fromSimone.grants,
          }),
        },
      });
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
      client.onClose(() => server.close());
    });
  await page.goto("/");
  const switcher = page.getByRole("button", { name: "Switch machine", exact: true });
  await switcher.click();
  await page.getByRole("menuitem", { name: /^Hologram box/ }).click();
  await expect(switcher).toContainText("Hologram box");
  return { page, context };
}

const tongIdentity: Identity = {
  person: { id: TONG.id, name: TONG.name, owner: true },
  owner: true,
  grants: [],
};

async function owner() {
  const connection = new DaemonConnection({
    endpoint: describeDaemonEndpoint(daemonUrl),
    client: { kind: "test", name: "dm setup", version: "0.0.0" },
    webSocketFactory: (url, protocols) =>
      new NodeSocket(url, protocols, {
        headers: {
          authorization: `Bearer ${SECRET}`,
          [IDENTITY_HEADER]: encodeIdentity(tongIdentity),
        },
      }) as never,
  });
  connection.subscribeWorkspace(() => undefined);
  await connection.connect();
  await expect.poll(() => connection.workspace).not.toBeNull();
  return connection;
}

async function chatIn(connection: DaemonConnection, projectId: string, name: string) {
  const tabId = crypto.randomUUID(),
    paneId = crypto.randomUUID();
  const workspace = () => {
    if (!connection.workspace) throw new Error("Workspace disconnected");
    return connection.workspace;
  };
  const version = workspace().projects.find((p) => p.id === projectId)?.version ?? 0;
  await connection.executeWorkspace({
    type: "workspace.command",
    commandId: crypto.randomUUID(),
    epoch: workspace().epoch,
    operation: {
      kind: "tab.create",
      projectId,
      tabId,
      paneId,
      expectedVersion: version,
      name,
      profile: "chat",
    } satisfies WorkspaceOperation,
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

async function addProject(connection: DaemonConnection, name: string) {
  const projectId = crypto.randomUUID();
  // Its own folder each time: tests share this daemon, which keeps one workspace per folder.
  const folder = join(directory, `${name.replaceAll(" ", "-")}-${projectId.slice(0, 8)}`);
  await mkdir(folder, { recursive: true });
  await connection.executeWorkspace({
    type: "workspace.command",
    commandId: crypto.randomUUID(),
    epoch: connection.workspace?.epoch ?? "",
    operation: { kind: "project.add", projectId, name, directory: folder },
  });
  return projectId;
}

const sidebar = (page: Page) => page.getByRole("navigation", { name: "Primary" });

async function shot(page: Page, name: string) {
  await page.screenshot({ path: join(SHOTS, `${name}.png`) });
}

test("someone with no team sees nothing of direct messages", async ({ browser, page: _ }) => {
  test.setTimeout(60_000);
  const solo = await person(browser, TONG, tongIdentity, null);
  await expect(sidebar(solo.page).getByRole("region", { name: "Workspaces" })).toBeVisible();
  await expect(sidebar(solo.page).getByText("Direct messages")).toHaveCount(0);
  await expect(solo.page.getByRole("button", { name: "New message" })).toHaveCount(0);
  await solo.context.close();
});

test("a group with people and a bot: live session cards, a tagged bot answers, private stays private", async ({
  browser,
  page: _cleanup,
}) => {
  test.setTimeout(180_000);
  const tong = await owner();
  const site = await addProject(tong, "Concors site");
  const studio = await addProject(tong, "Ava Studio");
  await chatIn(tong, site, "Pricing page fix");
  await chatIn(tong, studio, "Salary notes");
  const made = await tong.requestBot(
    {
      kind: "create",
      name: "Growthooor",
      job: "",
      projectId: site,
      provider: "codex",
      model: null,
    },
    crypto.randomUUID(),
  );
  if (made.outcome.status !== "ok") throw new Error(made.outcome.message);

  const dashkIdentity: Identity = {
    person: { id: DASHK.id, name: DASHK.name },
    owner: false,
    grants: [{ p: site, r: "watch" }],
  };
  const dms = new FakeDirectMessages(
    [TONG, DASHK, SIMONE],
    (userId, card) => userId === TONG.id || card.projectId === site,
    () =>
      "Two things are left: the pricing page and the launch post. I will post when both are live.",
  );

  for (const dark of [true, false]) {
    const theme = dark ? "dark" : "light";
    dms.conversations.length = 0;
    const tongPage = await person(browser, TONG, tongIdentity, dms, { dark });
    const page = tongPage.page;
    const section = sidebar(page).getByRole("region", { name: "Direct messages" });
    await expect(section).toBeVisible();
    await expect(section.getByText("No messages yet.")).toBeVisible();
    await shot(page, `1-sidebar-empty-${theme}`);

    // New message: people of the team, and Tong's own bot on this machine.
    await page.getByRole("button", { name: "New message" }).click();
    const dialog = page.getByRole("dialog", { name: "New message" });
    await expect(dialog.getByRole("region", { name: "People" })).toContainText("Simone");
    await expect(dialog.getByRole("region", { name: "People" })).not.toContainText("Tong");
    await dialog.getByRole("button", { name: "Dashk" }).click();
    await dialog.getByRole("button", { name: "Growthooor" }).click();
    await dialog.getByRole("textbox", { name: "Group name" }).fill("Launch crew");
    await shot(page, `2-new-message-${theme}`);
    await dialog.getByRole("button", { name: "Start group" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Launch crew" })).toBeVisible();
    await expect(page.getByText("2 people, 1 bot")).toBeVisible();

    // @ names the chats of this machine: picking one posts it as a live card.
    const composer = page.getByRole("textbox", { name: "Message Launch crew" });
    await composer.fill("Both fixes are running @Pri");
    const mention = page.getByRole("listbox", { name: "Mention" });
    await expect(mention.getByRole("group", { name: "Your chats" })).toContainText(
      "Pricing page fix",
    );
    await shot(page, `3-mention-picker-${theme}`);
    await mention.getByRole("option", { name: /Pricing page fix/ }).click();
    await expect(page.getByRole("list", { name: "Chats to share" })).toContainText(
      "Pricing page fix",
    );
    // A second card, for a chat Dashk cannot open.
    await composer.pressSequentially(" @Sal");
    await expect(composer).toHaveValue("Both fixes are running  @Sal");
    await mention.getByRole("option", { name: /Salary notes/ }).click();
    await composer.press("Enter");
    const log = page.getByRole("log", { name: "Conversation" });
    await expect(log.getByRole("button", { name: /Pricing page fix, Done/ })).toBeVisible();

    // Tagging the bot: it answers as itself.
    await composer.fill("@Gro");
    await mention.getByRole("option", { name: /Growthooor/ }).click();
    await composer.pressSequentially("what is left on the launch?");
    await composer.press("Enter");
    await expect(
      log.getByRole("status").filter({ hasText: "Growthooor is answering" }),
    ).toBeVisible({ timeout: 10_000 });
    await expect(log.locator('[data-dm-message="bot"]')).toContainText("Two things are left", {
      timeout: 20_000,
    });
    await expect(log.locator('[data-mention="Growthooor"]').first()).toBeVisible();
    await shot(page, `4-conversation-${theme}`);

    // Dashk: an unread count, the card he may open, and only "Private chat" for the other.
    const dashk = await person(browser, DASHK, dashkIdentity, dms, { dark });
    const row = sidebar(dashk.page).getByRole("button", { name: /^Launch crew, \d+ unread$/ });
    await expect(row).toBeVisible();
    await shot(dashk.page, `5-unread-${theme}`);
    await row.click();
    const theirs = dashk.page.getByRole("log", { name: "Conversation" });
    await expect(theirs.getByRole("button", { name: /Pricing page fix/ })).toBeVisible();
    await expect(theirs.locator('[data-session-card="private"]')).toContainText("Private chat");
    await expect(theirs).not.toContainText("Salary notes");
    await expect(sidebar(dashk.page).getByRole("button", { name: "Launch crew" })).toBeVisible();
    await shot(dashk.page, `6-private-card-${theme}`);
    // Opening the card opens the chat, which the machine lets him watch.
    await theirs.getByRole("button", { name: /Pricing page fix/ }).click();
    await expect(dashk.page.getByRole("log", { name: "Chat timeline" }).first()).toBeVisible();
    await expect(dashk.page.getByText("You can watch this chat.", { exact: false })).toBeVisible();

    // Narrow windows keep the conversation whole.
    await page.setViewportSize({ width: 900, height: 850 });
    await expect(composer).toBeVisible();
    await page.setViewportSize({ width: 1360, height: 850 });
    for (const each of [tongPage, dashk]) await each.context.close();
  }
  tong.disconnect();
});

test("Direct messages and Shared with you sit together in the sidebar", async ({
  browser,
  page: _cleanup,
}) => {
  test.setTimeout(120_000);
  // Simone's own machine, with a workspace she shares with Tong.
  const simoneDirectory = await mkdtemp(join(tmpdir(), "concors-dm-simone-"));
  const simoneBox = createDaemonServer(loadDaemonConfig({ port: 0, logLevel: "warn" }, {}), {
    workspacePath: join(simoneDirectory, "workspace.sqlite"),
    internalToken: SECRET,
    accountBackendFactory: (info) => new TestAccountBackend(info),
    agentProviderFactory: (cwd, handler, provider, tools) => {
      const agent = new TestAgentProvider(handler, provider, tools);
      agent.cwd = cwd;
      return agent;
    },
  });
  simoneBox.app.addHook("onRequest", async (request) => {
    if (request.headers.origin) request.headers.origin = "http://localhost:1420";
  });
  const simoneUrl = (await simoneBox.listen()).replace("http", "ws") + "/ws";
  const simoneOwner = new DaemonConnection({
    endpoint: describeDaemonEndpoint(simoneUrl),
    client: { kind: "test", name: "dm setup", version: "0.0.0" },
    webSocketFactory: (url, protocols) =>
      new NodeSocket(url, protocols, {
        headers: {
          authorization: `Bearer ${SECRET}`,
          [IDENTITY_HEADER]: encodeIdentity({
            person: { id: SIMONE.id, name: SIMONE.name, owner: true },
            owner: true,
            grants: [],
          }),
        },
      }) as never,
  });
  simoneOwner.subscribeWorkspace(() => undefined);
  await simoneOwner.connect();
  await expect.poll(() => simoneOwner.workspace).not.toBeNull();
  const shared = crypto.randomUUID();
  const folder = join(simoneDirectory, "ava");
  await mkdir(folder, { recursive: true });
  await simoneOwner.executeWorkspace({
    type: "workspace.command",
    commandId: crypto.randomUUID(),
    epoch: simoneOwner.workspace?.epoch ?? "",
    operation: { kind: "project.add", projectId: shared, name: "Ava Studio", directory: folder },
  });
  await chatIn(simoneOwner, shared, "Signup bug");

  const dms = new FakeDirectMessages([TONG, DASHK, SIMONE], () => true);
  const crew = {
    id: crypto.randomUUID(),
    title: "Launch crew",
    createdByUserId: TONG.id,
    members: [TONG, DASHK, SIMONE].map((who) => ({
      id: crypto.randomUUID(),
      kind: "person" as const,
      userId: who.id,
      name: who.name,
      image: null,
    })),
    messages: [],
    version: 0,
    reads: new Map<string, number>(),
    createdAt: new Date().toISOString(),
  };
  dms.conversations.push(crew);
  dms.post(
    crew,
    { kind: "person", userId: DASHK.id, name: DASHK.name, image: null },
    "Ready when you are.",
  );
  const combined = join(SHOTS, "combined");
  await mkdir(combined, { recursive: true });
  for (const dark of [true, false]) {
    const tongPage = await person(browser, TONG, tongIdentity, dms, {
      dark,
      fromSimone: { url: simoneUrl, grants: [{ p: shared, r: "steer" }] },
    });
    const nav = sidebar(tongPage.page);
    const messages = nav.getByRole("region", { name: "Direct messages" });
    const sharedWithYou = nav.getByRole("region", { name: "Shared with you" });
    await expect(messages.getByRole("button", { name: /^Launch crew, 1 unread$/ })).toBeVisible();
    await expect(sharedWithYou).toContainText("Ava Studio");
    // As the mocks have it: Direct messages, then Workspaces, then Shared with you.
    const top = async (region: typeof messages) => (await region.boundingBox())?.y ?? 0;
    const workspaces = nav.getByRole("region", { name: "Workspaces" });
    expect(await top(messages)).toBeLessThan(await top(workspaces));
    expect(await top(workspaces)).toBeLessThan(await top(sharedWithYou));
    await tongPage.page.screenshot({
      path: join(combined, `desktop-sidebar-${dark ? "dark" : "light"}.png`),
    });
    await tongPage.context.close();
  }
  simoneOwner.disconnect();
  await simoneBox.close();
  await rm(simoneDirectory, { recursive: true, force: true });
});

/** A conversation Tong already shared two chats in, as cards. */
function crewWithCards(
  dms: FakeDirectMessages,
  cards: {
    machineId: string;
    projectId: string;
    sessionId: string;
    name: string;
    filesChanged?: number;
  }[],
) {
  const crew = {
    id: crypto.randomUUID(),
    title: "Launch crew",
    createdByUserId: TONG.id,
    members: [TONG, DASHK, SIMONE].map((who) => ({
      id: crypto.randomUUID(),
      kind: "person" as const,
      userId: who.id,
      name: who.name,
      image: null,
    })),
    messages: [],
    version: 0,
    reads: new Map<string, number>(),
    createdAt: new Date().toISOString(),
  };
  dms.conversations.push(crew);
  dms.post(
    crew,
    { kind: "person", userId: TONG.id, name: TONG.name, image: null },
    "Both fixes are running.",
    {
      cards: cards.map((card) => ({
        ...card,
        id: crypto.randomUUID(),
        status: "done" as const,
        filesChanged: card.filesChanged ?? 0,
        updatedAt: new Date().toISOString(),
      })),
    },
  );
  dms.post(
    crew,
    { kind: "person", userId: DASHK.id, name: DASHK.name, image: null },
    "Looking now.",
  );
  return crew;
}

const PANEL_SHOTS = process.env["CONCORS_DM_PANEL_SHOTS"] ?? join(SHOTS, "dm-panel");
const CONSISTENCY_SHOTS = process.env["CONCORS_CONSISTENCY_SHOTS"] ?? join(SHOTS, "consistency");

test("a card opens its chat beside the conversation: swap, close, Escape, Open in workspace, Watch", async ({
  browser,
  page: _cleanup,
}) => {
  test.setTimeout(240_000);
  await mkdir(PANEL_SHOTS, { recursive: true });
  const tong = await owner();
  const site = await addProject(tong, "Concors site");
  const studio = await addProject(tong, "Ava Studio");
  const pricing = await chatIn(tong, site, "Pricing page fix");
  const signup = await chatIn(tong, studio, "Signup bug");
  const dashkIdentity: Identity = {
    person: { id: DASHK.id, name: DASHK.name },
    owner: false,
    grants: [{ p: site, r: "watch" }],
  };
  // As the machine decides: Dashk may open only what is in the workspace he may watch.
  const dms = new FakeDirectMessages(
    [TONG, DASHK, SIMONE],
    (userId, card) => userId === TONG.id || card.projectId === site,
  );
  crewWithCards(dms, [
    { machineId: MACHINE.id, projectId: site, sessionId: pricing, name: "Pricing page fix" },
    // Finished with changes not yet committed: Overview's "Ready for review", on the card too.
    {
      machineId: MACHINE.id,
      projectId: studio,
      sessionId: signup,
      name: "Signup bug",
      filesChanged: 2,
    },
  ]);

  for (const dark of [true, false]) {
    const theme = dark ? "dark" : "light";
    const tongPage = await person(browser, TONG, tongIdentity, dms, { dark });
    const page = tongPage.page;
    await sidebar(page)
      .getByRole("button", { name: /^Launch crew/ })
      .click();
    const log = page.getByRole("log", { name: "Conversation" });
    const pricingCard = log.getByRole("button", { name: /^Pricing page fix, Done/ });
    const signupCard = log.getByRole("button", { name: /^Signup bug, Ready for review/ });
    await expect(signupCard).toBeVisible();
    await mkdir(CONSISTENCY_SHOTS, { recursive: true });
    await page.screenshot({ path: join(CONSISTENCY_SHOTS, `1-stage-words-card-${theme}.png`) });

    // The chat opens on the right; the conversation stays on the left, and still takes messages.
    await pricingCard.click();
    const panel = page.getByRole("complementary", { name: "Pricing page fix" });
    await expect(panel).toBeVisible();
    await expect(panel).toHaveAttribute("data-dm-chat-panel", "beside");
    await expect(panel.getByRole("heading", { name: "Pricing page fix" })).toBeVisible();
    await expect(signupCard).toContainText("Ready for review");
    await expect(signupCard).toContainText("2 files changed");
    await expect(panel.getByText("Concors site", { exact: true })).toBeVisible();
    await expect(panel.getByRole("log", { name: "Chat timeline" })).toContainText(
      "Pricing page fix",
    );
    await expect(panel.getByRole("textbox", { name: /^Message / })).toBeVisible();
    await expect(pricingCard).toHaveAttribute("aria-expanded", "true");
    await expect(log).toBeVisible();
    const panelBox = await panel.boundingBox();
    const logBox = await log.boundingBox();
    expect(panelBox && logBox && panelBox.x >= logBox.x + logBox.width - 1).toBe(true);
    const composer = page.getByRole("textbox", { name: "Message Launch crew" });
    await composer.fill("Watching it here");
    await composer.press("Enter");
    await expect(log).toContainText("Watching it here");
    await expect(panel).toBeVisible();
    await page.screenshot({ path: join(PANEL_SHOTS, `desktop-owner-${theme}.png`) });

    // Another card swaps the chat; the same card again closes it.
    await signupCard.click();
    const signupPanel = page.getByRole("complementary", { name: "Signup bug" });
    await expect(signupPanel).toBeVisible();
    await expect(panel).toHaveCount(0);
    await expect(signupPanel.getByRole("log", { name: "Chat timeline" })).toContainText(
      "Signup bug",
    );
    await expect(signupPanel.getByText("Ava Studio", { exact: true })).toBeVisible();
    await page.screenshot({ path: join(PANEL_SHOTS, `desktop-swapped-${theme}.png`) });
    await signupCard.click();
    await expect(signupPanel).toHaveCount(0);

    // The X, and Escape, close it.
    await pricingCard.click();
    await panel.getByRole("button", { name: "Close chat" }).click();
    await expect(panel).toHaveCount(0);
    await pricingCard.click();
    await expect(panel).toBeVisible();
    await log.click({ position: { x: 5, y: 5 } });
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);

    // Too narrow for both: the chat covers the conversation, and closing shows it again.
    await page.setViewportSize({ width: 900, height: 850 });
    await pricingCard.click();
    await expect(panel).toHaveAttribute("data-dm-chat-panel", "over");
    // Behind it, the conversation is hidden from the keyboard and screen readers until it closes.
    await expect(log).toHaveCount(0);
    await page.screenshot({ path: join(PANEL_SHOTS, `desktop-narrow-${theme}.png`) });
    await panel.getByRole("button", { name: "Close chat" }).click();
    await expect(panel).toHaveCount(0);
    await expect(composer).toBeVisible();
    await page.setViewportSize({ width: 1360, height: 850 });

    // Open in workspace does what the card did before: the chat on the desk.
    await pricingCard.click();
    await panel.getByRole("button", { name: "Open in workspace" }).click();
    await expect(log).toHaveCount(0);
    await expect(
      page.locator("[data-pane-id]").getByRole("log", { name: "Chat timeline" }),
    ).toContainText("Pricing page fix");

    // Dashk may only watch: the chat shows, its composer does not.
    const dashk = await person(browser, DASHK, dashkIdentity, dms, { dark });
    await sidebar(dashk.page)
      .getByRole("button", { name: /^Launch crew/ })
      .click();
    await dashk.page
      .getByRole("log", { name: "Conversation" })
      .getByRole("button", { name: /^Pricing page fix/ })
      .click();
    const watched = dashk.page.getByRole("complementary", { name: "Pricing page fix" });
    await expect(watched.getByRole("log", { name: "Chat timeline" })).toContainText(
      "Pricing page fix",
    );
    await expect(watched.getByText("You can watch this chat.", { exact: false })).toBeVisible();
    await expect(watched.getByRole("textbox", { name: /^Message / })).toHaveCount(0);
    await expect(
      dashk.page
        .getByRole("log", { name: "Conversation" })
        .locator('[data-session-card="private"]'),
    ).toContainText("Private chat");
    await expect(dashk.page.getByRole("textbox", { name: "Message Launch crew" })).toBeVisible();
    await dashk.page.screenshot({ path: join(PANEL_SHOTS, `desktop-teammate-watch-${theme}.png`) });

    // From Tong's avatar in the header, his chat opens in the same panel: the conversation stays.
    await watched.getByRole("button", { name: "Close chat" }).click();
    await expect(watched).toHaveCount(0);
    await dashk.page.locator('[data-member="u-tong"]').click();
    const tongsChats = dashk.page.getByRole("menu", { name: "Tong" });
    // Listed once: the machine in view is Tong's, so its chats are not repeated under it.
    await expect(tongsChats.locator("[data-member-chat]")).toHaveCount(1);
    await expect(tongsChats.getByRole("menuitem", { name: /Pricing page fix/ })).toBeVisible();
    await dashk.page.screenshot({
      path: join(CONSISTENCY_SHOTS, `2-member-panel-menu-${theme}.png`),
    });
    await tongsChats.getByRole("menuitem", { name: /Pricing page fix/ }).click();
    await expect(watched.getByRole("log", { name: "Chat timeline" })).toContainText(
      "Pricing page fix",
    );
    await expect(watched).toHaveAttribute("data-dm-chat-panel", "beside");
    await expect(dashk.page.getByRole("log", { name: "Conversation" })).toBeVisible();
    await expect(dashk.page.getByRole("textbox", { name: "Message Launch crew" })).toBeVisible();
    await dashk.page.screenshot({
      path: join(CONSISTENCY_SHOTS, `2-member-panel-beside-${theme}.png`),
    });
    for (const each of [tongPage, dashk]) await each.context.close();
  }
  tong.disconnect();
});

test("a card from a teammate's shared machine opens beside the conversation without switching", async ({
  browser,
  page: _cleanup,
}) => {
  test.setTimeout(180_000);
  await mkdir(PANEL_SHOTS, { recursive: true });
  // Simone's own machine, with a workspace she shares with Tong (Steer).
  const simoneDirectory = await mkdtemp(join(tmpdir(), "concors-dm-simone-"));
  const simoneBox = createDaemonServer(loadDaemonConfig({ port: 0, logLevel: "warn" }, {}), {
    workspacePath: join(simoneDirectory, "workspace.sqlite"),
    internalToken: SECRET,
    accountBackendFactory: (info) => new TestAccountBackend(info),
    agentProviderFactory: (cwd, handler, provider, tools) => {
      const agent = new TestAgentProvider(handler, provider, tools);
      agent.cwd = cwd;
      return agent;
    },
  });
  simoneBox.app.addHook("onRequest", async (request) => {
    if (request.headers.origin) request.headers.origin = "http://localhost:1420";
  });
  const simoneUrl = (await simoneBox.listen()).replace("http", "ws") + "/ws";
  const simoneOwner = new DaemonConnection({
    endpoint: describeDaemonEndpoint(simoneUrl),
    client: { kind: "test", name: "dm setup", version: "0.0.0" },
    webSocketFactory: (url, protocols) =>
      new NodeSocket(url, protocols, {
        headers: {
          authorization: `Bearer ${SECRET}`,
          [IDENTITY_HEADER]: encodeIdentity({
            person: { id: SIMONE.id, name: SIMONE.name, owner: true },
            owner: true,
            grants: [],
          }),
        },
      }) as never,
  });
  simoneOwner.subscribeWorkspace(() => undefined);
  await simoneOwner.connect();
  await expect.poll(() => simoneOwner.workspace).not.toBeNull();
  const shared = crypto.randomUUID();
  const folder = join(simoneDirectory, "ava");
  await mkdir(folder, { recursive: true });
  await simoneOwner.executeWorkspace({
    type: "workspace.command",
    commandId: crypto.randomUUID(),
    epoch: simoneOwner.workspace?.epoch ?? "",
    operation: { kind: "project.add", projectId: shared, name: "Ava Studio", directory: folder },
  });
  const bug = await chatIn(simoneOwner, shared, "Signup email bug");

  const dms = new FakeDirectMessages([TONG, DASHK, SIMONE], () => true);
  crewWithCards(dms, [
    { machineId: "simone-machine", projectId: shared, sessionId: bug, name: "Signup email bug" },
  ]);
  for (const dark of [true, false]) {
    const tongPage = await person(browser, TONG, tongIdentity, dms, {
      dark,
      fromSimone: { url: simoneUrl, grants: [{ p: shared, r: "steer" }] },
    });
    const page = tongPage.page;
    await sidebar(page)
      .getByRole("button", { name: /^Launch crew/ })
      .click();
    await page
      .getByRole("log", { name: "Conversation" })
      .getByRole("button", { name: /^Signup email bug/ })
      .click();
    const panel = page.getByRole("complementary", { name: "Signup email bug" });
    await expect(panel.getByRole("log", { name: "Chat timeline" })).toContainText(
      "Signup email bug",
    );
    await expect(panel.getByText("Ava Studio", { exact: true })).toBeVisible();
    // Steer on Simone's machine: Tong can type in her chat from here.
    await expect(panel.getByRole("textbox", { name: /^Message / })).toBeVisible();
    // Still on his own machine: nothing switched.
    await expect(page.getByRole("button", { name: "Switch machine", exact: true })).toContainText(
      "Hologram box",
    );
    await expect(page.getByRole("log", { name: "Conversation" })).toBeVisible();
    await page.screenshot({
      path: join(PANEL_SHOTS, `desktop-teammate-machine-${dark ? "dark" : "light"}.png`),
    });

    // Simone's avatar lists her chats on her machine; one opens in the same panel, not a desk.
    await panel.getByRole("button", { name: "Close chat" }).click();
    await expect(panel).toHaveCount(0);
    await page.locator('[data-member="u-simone"]').click();
    const simonesChats = page.getByRole("menu", { name: "Simone" });
    await simonesChats.getByRole("menuitem", { name: /Signup email bug/ }).click();
    await expect(panel.getByRole("log", { name: "Chat timeline" })).toContainText(
      "Signup email bug",
    );
    await expect(page.getByRole("log", { name: "Conversation" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Switch machine", exact: true })).toContainText(
      "Hologram box",
    );
    await tongPage.context.close();
  }
  simoneOwner.disconnect();
  await simoneBox.close();
  await rm(simoneDirectory, { recursive: true, force: true });
});

/** "Launch crew": Tong, Dashk and Tong's bot, with one message Dashk has not read. */
function launchCrew(dms: FakeDirectMessages) {
  const member = (who: FakePerson) => ({
    id: crypto.randomUUID(),
    kind: "person" as const,
    userId: who.id,
    name: who.name,
    image: null,
  });
  const bot = {
    id: crypto.randomUUID(),
    kind: "bot" as const,
    userId: TONG.id,
    name: "Growthooor",
    image: null,
    machineId: MACHINE.id,
    botId: crypto.randomUUID(),
    color: "green",
    ownerName: TONG.name,
  };
  const crew = {
    id: crypto.randomUUID(),
    title: "Launch crew",
    createdByUserId: TONG.id,
    members: [member(TONG), member(DASHK), bot],
    messages: [],
    version: 0,
    reads: new Map<string, number>(),
    createdAt: new Date().toISOString(),
  };
  dms.conversations.push(crew);
  const from = (who: FakePerson) =>
    ({ kind: "person", userId: who.id, name: who.name, image: null }) as const;
  dms.post(crew, from(TONG), "Ready when you are.");
  return {
    crew,
    tong: (body: string) => dms.post(crew, from(TONG), body),
    dashk: (body: string) => dms.post(crew, from(DASHK), body),
    bot: (body: string) =>
      dms.post(crew, { kind: "bot", memberId: bot.id, name: bot.name, color: "green" }, body),
  };
}

/**
 * Records desktop notifications instead of showing them, turns them on (Settings → Notifications;
 * a browser starts with them off) with sound off, and says whether the window is in front.
 */
async function recordNotices(page: Page, inFront: boolean) {
  await page.evaluate((front) => {
    const target = window as unknown as {
      notices: { title: string; body: string; click: () => void }[];
    };
    target.notices = [];
    class Recorded {
      static permission = "granted";
      static requestPermission = async () => "granted";
      onclick: (() => void) | null = null;
      constructor(title: string, options: { body: string }) {
        target.notices.push({ title, body: options.body, click: () => this.onclick?.() });
      }
      close = () => undefined;
    }
    Object.assign(window, { Notification: Recorded });
    document.hasFocus = () => front;
    localStorage.setItem(
      "concors.notifications.v2",
      JSON.stringify({ sound: false, desktop: true, sounds: {}, customNames: {}, volume: 1 }),
    );
    window.dispatchEvent(new StorageEvent("storage", { key: "concors.notifications.v2" }));
  }, inFront);
}
const notices = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { notices: { title: string; body: string }[] }).notices.map(
      ({ title, body }) => ({ title, body }),
    ),
  );

test("new messages and a bot's answer alert the other members, never the author or the one reading", async ({
  browser,
  page: _cleanup,
}) => {
  test.setTimeout(120_000);
  const dms = new FakeDirectMessages([TONG, DASHK], () => true);
  const say = launchCrew(dms);
  const dashkIdentity: Identity = {
    person: { id: DASHK.id, name: DASHK.name },
    owner: false,
    grants: [],
  };
  const dashk = await person(browser, DASHK, dashkIdentity, dms);
  const row = (unread: number) =>
    sidebar(dashk.page).getByRole("button", { name: `Launch crew, ${unread} unread` });
  // What was there when the app opened is not news.
  await expect(row(1)).toBeVisible();
  await recordNotices(dashk.page, false);

  // Window behind: Tong writes, and Dashk is told who wrote, not what.
  say.tong("The launch date is a secret.");
  await expect
    .poll(() => notices(dashk.page), { timeout: 15_000 })
    .toEqual([{ title: "Launch crew", body: "New message from Tong." }]);
  // A burst rings once; his own message does not ring at all.
  say.tong("Friday, 9am.");
  await expect(row(3)).toBeVisible({ timeout: 15_000 });
  say.dashk("Got it.");
  await dashk.page.waitForTimeout(5_000);
  expect(await notices(dashk.page)).toHaveLength(1);

  // A click opens the conversation, which reads it.
  await dashk.page.evaluate(() =>
    (window as unknown as { notices: { click: () => void }[] }).notices[0]?.click(),
  );
  await expect(dashk.page.getByRole("heading", { name: "Launch crew" })).toBeVisible();
  await expect(sidebar(dashk.page).getByRole("button", { name: "Launch crew" })).toBeVisible();

  // Reading it, in front: nothing.
  await recordNotices(dashk.page, true);
  say.tong("See you there.");
  const log = dashk.page.getByRole("log", { name: "Conversation" });
  await expect(log).toContainText("See you there.", { timeout: 15_000 });
  expect(await notices(dashk.page)).toEqual([]);

  // The same conversation with the window behind: a bot's answer is told, as a reply.
  await recordNotices(dashk.page, false);
  say.bot("Two things are left.");
  await expect
    .poll(() => notices(dashk.page), { timeout: 15_000 })
    .toEqual([{ title: "Launch crew", body: "Growthooor replied." }]);

  // Desktop notifications off in Settings: none.
  await dashk.page.evaluate(() => {
    localStorage.setItem(
      "concors.notifications.v2",
      JSON.stringify({ sound: false, desktop: false, sounds: {}, customNames: {}, volume: 1 }),
    );
    window.dispatchEvent(new StorageEvent("storage", { key: "concors.notifications.v2" }));
    (window as unknown as { notices: unknown[] }).notices = [];
  });
  say.tong("One more thing.");
  await expect(log).toContainText("One more thing.", { timeout: 15_000 });
  await dashk.page.waitForTimeout(1_000);
  expect(await notices(dashk.page)).toEqual([]);
  await dashk.context.close();
});

test("says plainly when messages do not load, and tries again", async ({
  browser,
  page: _cleanup,
}) => {
  test.setTimeout(120_000);
  const dms = new FakeDirectMessages([TONG, DASHK], () => true);
  launchCrew(dms);
  let failing = true;
  const flaky = {
    handle: async (route: Parameters<FakeDirectMessages["handle"]>[0], who: FakePerson) => {
      if (!failing || !new URL(route.request().url()).pathname.startsWith("/api/v1/dms"))
        return dms.handle(route, who);
      await route.fulfill({
        status: 503,
        headers: { "access-control-allow-origin": route.request().headers()["origin"] ?? "*" },
        json: { statusCode: 503, message: "Service Unavailable" },
      });
      return true;
    },
  } as unknown as FakeDirectMessages;
  for (const dark of [true, false])
    for (const width of [1360, 375]) {
      failing = true;
      const theme = dark ? "dark" : "light";
      const tong = await person(browser, TONG, tongIdentity, flaky, { dark, width });
      const nav = sidebar(tong.page);
      if (width < 500 && !(await nav.isVisible()))
        await tong.page
          .getByRole("button", { name: /sidebar/i })
          .first()
          .click();
      const messages = nav.getByRole("region", { name: "Direct messages" });
      await expect(messages).toContainText("Messages are not loading right now.");
      await expect(messages.getByRole("alert")).toHaveCount(0);
      await tong.page.screenshot({
        path: join(SHOTS, `dm-not-loading-${width < 500 ? "phone" : "desktop"}-${theme}.png`),
      });
      failing = false;
      await messages.getByRole("button", { name: "Try again" }).click();
      await expect(messages.getByRole("button", { name: /^Launch crew/ })).toBeVisible();
      await expect(messages).not.toContainText("not loading");
      await tong.context.close();
    }
});
