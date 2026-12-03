import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import type { Browser, Page } from "@playwright/test";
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
import { FakeDirectMessages, type FakePerson } from "./support/direct-messages.ts";
import { useTestCodex } from "./support/codex-path.ts";
import { test, expect, signedIn } from "./signed-in.ts";

const NodeSocket = createRequire(new URL("../packages/daemon/package.json", import.meta.url))(
  "ws",
) as typeof WsSocket;

/*
 * Sharing has two levels (docs/sharing.md, "Two levels"): the workspace's, in its header and its
 * sidebar menu, and each chat's own, in its pane header. Tong's desk holds two chats side by side,
 * one shared with Simone (Steer) and Dashk (Watch) and one Only me, and each header says so.
 * Dashk, with Watch on that one chat, sees only its header. Bots wear their characters, with
 * "Bot" beside their names, in the sidebar and in direct messages.
 */

const SECRET = "e2e-share-split-secret";
const HOST = "split.example";
const SHOTS = process.env["CONCORS_E2E_SHOTS"] ?? join(tmpdir(), "pw-share-split-shots");
let daemon: DaemonServer;
let daemonUrl = "";
let directory = "";
let restorePath: (() => void) | undefined;

test.beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), "concors-share-split-"));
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
const tongIdentity: Identity = {
  person: { id: TONG.id, name: TONG.name, owner: true },
  owner: true,
  grants: [],
};

const MACHINE = {
  id: "split-machine",
  organizationId: "e2e-org",
  createdByUserId: TONG.id,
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

interface Scene {
  projectId: string;
  pricing: string;
  changelog: string;
}

/** The control plane's shares of this machine: Pricing page fix, chat by chat. */
function sharesOf(scene: Scene) {
  return [
    [SIMONE, "steer"],
    [DASHK, "watch"],
  ].map(([who, role]) => {
    const person = who as FakePerson;
    return {
      id: `share-${person.id}`,
      organizationId: "team",
      machineId: MACHINE.id,
      resource: {
        kind: "session",
        projectId: scene.projectId,
        sessionId: scene.pricing,
        path: null,
        workspaceName: "Concors site",
        sessionName: "Pricing page fix",
      },
      grantee: {
        kind: "user",
        userId: person.id,
        name: person.name,
        email: `${person.name.toLowerCase()}@hologram.test`,
        image: null,
      },
      role,
      createdBy: { userId: TONG.id, name: TONG.name },
      createdAt: "2026-12-02T00:00:00.000Z",
      updatedAt: "2026-12-02T00:00:00.000Z",
    };
  });
}

/** One person's browser on the machine: signed in, the control plane faked, reached as them. */
async function person(
  browser: Browser,
  who: FakePerson,
  identity: Identity,
  scene: Scene,
  dms: FakeDirectMessages,
  colorScheme: "dark" | "light" = "dark",
) {
  const context = await browser.newContext({
    viewport: { width: 1360, height: 850 },
    colorScheme,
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
    if (await dms.handle(route, who)) return;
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
          activeOrganizationId: "team",
        },
      });
    if (path === `/api/v1/machines/${MACHINE.id}/token`)
      return reply({ token: "machine-token", expiresAt: new Date(Date.now() + 600_000) }, 201);
    if (path === "/api/v1/machines") return reply({ machines: owner ? [MACHINE] : [] });
    if (path === `/api/v1/machines/${MACHINE.id}`) return reply({ machine: MACHINE });
    if (path === "/api/v1/shares")
      return reply({
        machines: owner
          ? []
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
          {
            id: "team",
            name: "Hologram",
            slug: "hologram",
            logo: null,
            isPersonal: false,
            role: owner ? "owner" : "member",
            createdAt: "2026-12-01T00:00:00.000Z",
          },
        ],
      });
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
    // Only someone who may share lists the shares; the control plane refuses anyone else.
    if (path === `/api/v1/machines/${MACHINE.id}/shares`)
      return owner
        ? reply({ shares: sharesOf(scene) })
        : reply({ error: { message: "Not allowed" } }, 403);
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
  await page.goto("/");
  const switcher = page.getByRole("button", { name: "Switch machine", exact: true });
  await switcher.click();
  await page.getByRole("menuitem", { name: /^Hologram box/ }).click();
  await expect(switcher).toContainText("Hologram box");
  return { page, context };
}

async function owner() {
  const connection = new DaemonConnection({
    endpoint: describeDaemonEndpoint(daemonUrl),
    client: { kind: "test", name: "share split setup", version: "0.0.0" },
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

/** A tab with two chats side by side, each started and answered. */
async function desk(connection: DaemonConnection, projectId: string, names: [string, string]) {
  const workspace = () => {
    if (!connection.workspace) throw new Error("Workspace disconnected");
    return connection.workspace;
  };
  const version = () => workspace().projects.find((p) => p.id === projectId)?.version ?? 0;
  const command = async (operation: WorkspaceOperation) => {
    const result = await connection.executeWorkspace({
      type: "workspace.command",
      commandId: crypto.randomUUID(),
      epoch: workspace().epoch,
      operation,
    });
    expect(result.outcome.status).toBe("accepted");
  };
  const act = (operation: AgentOperation) =>
    connection.requestAgent(operation, crypto.randomUUID());
  const tabId = crypto.randomUUID(),
    first = crypto.randomUUID(),
    second = crypto.randomUUID();
  await command({
    kind: "tab.create",
    projectId,
    tabId,
    paneId: first,
    expectedVersion: version(),
    name: names[0],
    profile: "chat",
  });
  await command({
    kind: "pane.split",
    projectId,
    tabId,
    paneId: first,
    expectedVersion: version(),
    splitId: crypto.randomUUID(),
    newPaneId: second,
    axis: "horizontal",
    profile: "chat",
  });
  const ids: string[] = [];
  for (const [index, paneId] of [first, second].entries()) {
    const started = await act({
      kind: "start",
      epoch: workspace().epoch,
      projectId,
      tabId,
      paneId,
      expectedVersion: version(),
    });
    if (started.outcome.status !== "ok") throw new Error("Could not start a chat");
    const id = started.outcome.conversation.agent.id;
    await expect.poll(() => connection.agents.find((a) => a.id === id)?.status).toBe("idle");
    await act({ kind: "send", sessionId: id, text: names[index] ?? "" });
    await expect.poll(() => connection.agents.find((a) => a.id === id)?.status).toBe("done");
    ids.push(id);
  }
  /** Moves the second chat out into a tab of its own. */
  const separate = () =>
    command({
      kind: "pane.transfer",
      projectId,
      tabId,
      paneId: second,
      expectedVersion: version(),
      targetTabId: crypto.randomUUID(),
      splitId: crypto.randomUUID(),
      newTab: true,
    });
  return { tabId, ids, separate };
}

const sidebar = (page: Page) => page.getByRole("navigation", { name: "Primary" });
const pane = (page: Page, name: string) =>
  page.locator("section[data-pane-id]").filter({
    has: page.locator("header").getByText(name, { exact: true }),
  });

/** The screen in the scheme the page was opened with, and then the other. */
async function shots(page: Page, name: string) {
  for (const scheme of ["dark", "light"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.waitForTimeout(400);
    await page.screenshot({ path: join(SHOTS, `${name}-${scheme}.png`) });
  }
  await page.emulateMedia({ colorScheme: "dark" });
}

test("each chat's header shows its own sharing, the workspace's Share is the workspace's, and bots wear their characters", async ({
  browser,
  page: _cleanup,
}) => {
  test.setTimeout(240_000);
  const tong = await owner();
  const projectId = crypto.randomUUID();
  const folder = join(directory, "site");
  await mkdir(folder, { recursive: true });
  await tong.executeWorkspace({
    type: "workspace.command",
    commandId: crypto.randomUUID(),
    epoch: tong.workspace?.epoch ?? "",
    operation: { kind: "project.add", projectId, name: "Concors site", directory: folder },
  });
  const {
    ids: [pricing, changelog],
    separate,
  } = await desk(tong, projectId, ["Pricing page fix", "Changelog page"]);
  if (!pricing || !changelog) throw new Error("Missing chats");
  const hidden = await tong.requestAgent(
    { kind: "privacy", sessionId: changelog, onlyMe: true },
    crypto.randomUUID(),
  );
  expect(hidden.outcome.status).toBe("ok");
  // Two bots: one with the character picked in New bot, one wearing the one its id chooses.
  const growth = await tong.requestBot(
    {
      kind: "create",
      name: "Growthooor",
      job: "Hold launch emails until the site ships.",
      projectId,
      provider: "codex",
      model: null,
      look: { color: "olive", texture: "fuzzy", face: "plate" },
    },
    crypto.randomUUID(),
  );
  if (growth.outcome.status !== "ok" || !growth.outcome.bot) throw new Error("No bot");
  const qa = await tong.requestBot(
    {
      kind: "create",
      name: "QA Engineer",
      job: "Run the tests when a pull request opens.",
      projectId,
      provider: "codex",
      model: null,
    },
    crypto.randomUUID(),
  );
  if (qa.outcome.status !== "ok") throw new Error("No bot");
  const scene: Scene = { projectId, pricing, changelog };

  // A conversation with the bot in it, as New message adds one (its character as its colour).
  const dms = new FakeDirectMessages([TONG, DASHK, SIMONE], () => true);
  const bot = growth.outcome.bot;
  const crew = {
    id: crypto.randomUUID(),
    title: "Launch crew",
    createdByUserId: TONG.id,
    members: [
      ...[TONG, DASHK, SIMONE].map((who) => ({
        id: crypto.randomUUID(),
        kind: "person" as const,
        userId: who.id,
        name: who.name,
        image: null,
      })),
      {
        id: crypto.randomUUID(),
        kind: "bot" as const,
        userId: TONG.id,
        name: bot.name,
        image: null,
        machineId: MACHINE.id,
        botId: bot.id,
        color: "olive-fuzzy-plate",
        ownerName: TONG.name,
      },
    ],
    messages: [],
    version: 0,
    reads: new Map<string, number>(),
    createdAt: new Date().toISOString(),
  };
  dms.conversations.push(crew);
  const botMember = crew.members.at(-1);
  if (!botMember) throw new Error("No bot member");
  dms.post(
    crew,
    { kind: "person", userId: DASHK.id, name: DASHK.name, image: null },
    "@Growthooor hold the signup email until this ships.",
    { mentions: [botMember.id] },
  );
  dms.post(
    crew,
    { kind: "bot", memberId: botMember.id, name: bot.name, color: "olive-fuzzy-plate" },
    "Holding it. I moved the send to Thursday in the launch plan.",
  );

  // Simone connects first, so the machine has met her when Dashk looks.
  const simone = await person(
    browser,
    SIMONE,
    {
      person: { id: SIMONE.id, name: SIMONE.name },
      owner: false,
      grants: [{ p: projectId, s: pricing, r: "steer" }],
    },
    scene,
    dms,
  );
  const dashkGrants: AccessGrant[] = [{ p: projectId, s: pricing, r: "watch" }];
  const dashk = await person(
    browser,
    DASHK,
    { person: { id: DASHK.id, name: DASHK.name }, owner: false, grants: dashkGrants },
    scene,
    dms,
  );
  const tongPage = await person(browser, TONG, tongIdentity, scene, dms);
  const page = tongPage.page;

  // Tong's desk: two chats side by side, each header with its own sharing.
  await sidebar(page).getByText("Pricing page fix", { exact: true }).first().click();
  const pricingPane = pane(page, "Pricing page fix");
  const changelogPane = pane(page, "Changelog page");
  await expect(pricingPane).toBeVisible();
  await expect(changelogPane).toBeVisible();
  const pricingAccess = pricingPane.getByRole("button", { name: /Share Pricing page fix$/ });
  await expect(pricingAccess).toHaveAccessibleName(
    "Who can see this chat: Simone can steer this chat, Dashk can watch this chat. Share Pricing page fix",
  );
  await expect(pricingAccess.locator("[data-access-role]")).toHaveText(["S", "D"]);
  const changelogAccess = changelogPane.getByRole("button", { name: /Share Changelog page$/ });
  await expect(changelogAccess).toHaveText("Only me");
  await expect(changelogAccess).toHaveAccessibleName(
    "Only you can see this chat. Share Changelog page",
  );
  // The workspace header shares the workspace, never "this chat".
  const workspaceShare = page.getByRole("button", { name: "Share Concors site", exact: true });
  await expect(workspaceShare).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "This chat" })).toHaveCount(0);
  // Bots wear their characters in the sidebar: the picked one, and the one the id chose.
  const growthRow = sidebar(page).locator("[data-sidebar-row]", { hasText: "Growthooor" });
  await expect(growthRow.locator("[data-bot-character]")).toHaveAttribute(
    "data-bot-character",
    "olive-fuzzy-plate",
  );
  const qaRow = sidebar(page).locator("[data-sidebar-row]", { hasText: "QA Engineer" });
  await expect(qaRow.locator("[data-bot-character]")).toBeVisible();
  for (const row of [growthRow, qaRow])
    await expect(row.locator("[data-bot-character] img")).toHaveJSProperty("complete", true);
  await shots(page, "01-desk-two-chats");

  // A chat's own Share opens that chat's dialog, with who has it and from where.
  await pricingAccess.click();
  let dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Share Pricing page fix");
  await expect(dialog.getByRole("list", { name: "People with access" })).toContainText("Simone");
  await shots(page, "02-share-chat-dialog");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  // The pane menu has it too.
  await pricingPane.getByRole("button", { name: "Pane actions" }).click();
  await expect(page.getByRole("menuitem", { name: "Share chat" })).toBeVisible();
  await page.keyboard.press("Escape");

  // The workspace's Share, from its sidebar menu: every chat in it.
  await sidebar(page).getByRole("button", { name: "Actions for Concors site" }).click();
  await expect(page.getByRole("menuitem", { name: "Share Concors site" })).toBeVisible();
  await shots(page, "03-workspace-menu");
  await page.getByRole("menuitem", { name: "Share Concors site" }).click();
  dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Share Concors site");
  // A workspace has no watch link or Only me: just who has access and the team.
  await expect(dialog.getByRole("list", { name: "People with access" })).toContainText("Owner");
  await expect(dialog.getByRole("list", { name: "General access" })).toContainText("Everyone at");
  await expect(dialog.getByRole("switch")).toHaveCount(0);
  await shots(page, "04-workspace-share-dialog");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  // An Only me chat's Share says only that, with its switch, under the invite row.
  await changelogAccess.click();
  dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Share Changelog page");
  await expect(dialog).toContainText("Only you can see this chat. Turn off Only me to share it.");
  await expect(dialog.getByRole("textbox", { name: "Email" })).toBeVisible();
  await expect(dialog.getByRole("list", { name: "People with access" })).toHaveCount(0);
  await expect(dialog.getByRole("switch", { name: "Only me" })).toBeChecked();
  await expect(dialog.getByRole("switch", { name: "Watch link" })).toHaveCount(0);
  await shots(page, "05-only-me-share-dialog");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  // Dashk watches the one chat: its header names who else reaches it, with no Share, and the
  // Only me chat is nowhere. A tab is shown to someone only whole, so Tong first moves the Only me
  // chat out into a tab of its own.
  await separate();
  await sidebar(dashk.page).getByText("Pricing page fix", { exact: true }).first().click();
  const theirs = pane(dashk.page, "Pricing page fix");
  await expect(theirs).toBeVisible();
  const seen = theirs.getByRole("img", { name: /^Who can see this chat/ });
  await expect(seen).toHaveAccessibleName(
    "Who can see this chat: Tong owns this machine, Simone can steer this chat",
  );
  await expect(theirs.getByRole("button", { name: /Share/ })).toHaveCount(0);
  await expect(dashk.page.getByRole("button", { name: /^Share/ })).toHaveCount(0);
  await expect(dashk.page.getByText("Changelog page")).toHaveCount(0);
  await expect(dashk.page.getByText("You can watch this chat.", { exact: false })).toBeVisible();
  await shots(dashk.page, "05-teammate-watch");

  // In a direct message, the bot's message carries its character and says it is a bot.
  await sidebar(page)
    .getByRole("button", { name: /^Launch crew/ })
    .click();
  const log = page.getByRole("log", { name: "Conversation" });
  const said = log.locator('[data-dm-message="bot"]');
  await expect(said).toContainText("Holding it.");
  await expect(said.locator("[data-bot-character]")).toHaveAttribute(
    "data-bot-character",
    "olive-fuzzy-plate",
  );
  await expect(said.getByText("Bot", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("list", { name: "Members" }).locator("[data-bot-character]"),
  ).toHaveAttribute("data-bot-character", "olive-fuzzy-plate");
  await shots(page, "06-dm-bot");

  // Its own pane and tab say "Bot" next to its name, with its character.
  await growthRow.click();
  const botPane = pane(page, "Growthooor");
  await expect(botPane.locator("header").getByText("Bot", { exact: true })).toBeVisible();
  await expect(botPane.locator("header [data-bot-character]")).toBeVisible();
  await shots(page, "07-bot-pane");

  tong.disconnect();
  for (const each of [simone, dashk, tongPage]) await each.context.close();
});
