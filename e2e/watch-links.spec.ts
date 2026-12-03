import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { Identity } from "../packages/daemon/src/access/identity.ts";
import { test, expect } from "./signed-in.ts";
import {
  SHARED_MACHINE,
  TeamMachine,
  guest,
  TONG,
  act,
  addProject,
  chatIn,
  openChat,
  shoot,
  say,
  type ExtraRoutes,
} from "./support/team-machine.ts";
import { FakeDirectMessages } from "./support/direct-messages.ts";

/*
 * A chat's watch link (docs/watch-links.md). The control plane is faked here as the spec in that
 * doc describes it (links, tokens for team members only, 404 once off), and the gateway's cut is
 * the 4401 close it sends; the machine side is the real daemon with a link identity.
 */

const SHOTS = process.env["CONCORS_E2E_SHOTS"] ?? "/dev/shm/pw-team-shots";
const LINK = "wl_e2e0123456789abcd";
const machine = new TeamMachine();

test.beforeAll(async () => {
  await machine.start();
  await mkdir(SHOTS, { recursive: true });
});
test.afterAll(() => machine.stop());

test("a watch link shows one chat live and read only to the team, and dies when turned off", async ({
  browser,
  page: _cleanup,
}) => {
  test.setTimeout(150_000);
  const tong = await machine.connect();
  const folder = join(machine.directory, "watch");
  await mkdir(folder, { recursive: true });
  const projectId = await addProject(tong, folder, "Launch");
  const chat = await chatIn(tong, projectId, "Launch day");
  await say(tong, chat, "Draft the launch post");
  await chatIn(tong, projectId, "Hiring notes");

  // The control plane: off until Tong turns it on; tokens only while on, only for the team.
  let on = false;
  let created = 0;
  let revoked = 0;
  const link = () => ({
    id: LINK,
    organizationId: "team",
    machineId: SHARED_MACHINE.id,
    projectId,
    sessionId: chat,
    url: `http://localhost:1420/watch/${LINK}`,
    createdBy: { userId: "u-tong", name: "Tong" },
    createdAt: new Date().toISOString(),
    expiresAt: null,
  });
  const routes: ExtraRoutes = async (path, request, reply) => {
    if (path === "/api/v1/machines/team-machine/watch-links") {
      if (request.method() === "POST") {
        created++;
        on = true;
        await reply({ link: link() }, 201);
      } else await reply({ links: on ? [link()] : [] });
      return true;
    }
    if (path === `/api/v1/machines/team-machine/watch-links/${LINK}`) {
      revoked++;
      on = false;
      await reply(null, 204);
      return true;
    }
    return false;
  };
  const tokens =
    (member: boolean): ExtraRoutes =>
    async (path, _request, reply) => {
      if (path !== `/api/v1/watch-links/${LINK}/token`) return false;
      if (!member) await reply({ error: { message: "Not in this team" } }, 403);
      else if (!on) await reply({ error: { message: "Watch link not found" } }, 404);
      else
        await reply({
          token: "link-token",
          link: { id: LINK, projectId, sessionId: chat, ownerName: "Tong" },
          machine: SHARED_MACHINE,
        });
      return true;
    };
  // What the gateway hands the machine for a link token: one chat, Watch, on the link channel.
  const viewer: Identity = {
    person: { id: "u-simone", name: "Simone" },
    owner: false,
    grants: [{ p: projectId, s: chat, r: "watch" }],
    channel: "link",
  };

  // Tong turns the link on from the chat's Share dialog.
  const owner = await machine.person(browser, TONG, { projectId, routes });
  await openChat(owner.page, "Launch day");
  // The chat's own Share, in its pane header.
  await owner.page.getByRole("button", { name: /Share Launch day$/ }).click();
  const dialog = owner.page.getByRole("dialog");
  const toggle = dialog.getByRole("switch", { name: "Watch link" });
  await expect(toggle).not.toBeChecked();
  await expect(toggle).toBeEnabled();
  await expect(dialog.getByRole("region", { name: "Watch link" })).toContainText("can read along.");
  await toggle.click();
  await expect(toggle).toBeChecked();
  const copy = dialog.getByRole("button", { name: "Copy link" });
  await expect(copy).toHaveAttribute("title", `http://localhost:1420/watch/${LINK}`);
  await owner.page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await copy.click();
  await expect(dialog.getByRole("region", { name: "Watch link" })).toContainText("Copied");
  expect(created).toBe(1);
  await shoot(owner.page, SHOTS, "watch-1-share-dialog");

  // Simone, in the team, opens it: the chat alone, live, no composer, files or terminal.
  const simone = await machine.person(browser, viewer, {
    projectId,
    routes: tokens(true),
    open: `/watch/${LINK}`,
  });
  const watched = simone.page.getByRole("main", { name: "Launch day, watching" });
  await expect(watched).toBeVisible();
  await expect(watched.getByRole("log", { name: "Chat timeline" })).toContainText(
    "Draft the launch post",
  );
  await expect(
    watched.getByText("You are watching through a link.", { exact: false }),
  ).toBeVisible();
  await expect(simone.page.getByRole("textbox")).toHaveCount(0);
  await expect(simone.page.getByRole("navigation", { name: "Primary" })).toHaveCount(0);
  await expect(simone.page.getByText("Hiring notes")).toHaveCount(0);
  await say(tong, chat, "Add the pricing table");
  await expect(watched.getByRole("log", { name: "Chat timeline" })).toContainText(
    "Add the pricing table",
  );
  await shoot(simone.page, SHOTS, "watch-2-viewer");

  // The machine gives a link connection that chat and nothing else, whatever the app does.
  const socket = await machine.connect(viewer);
  await expect.poll(() => socket.agents.map((agent) => agent.id)).toEqual([chat]);
  const epoch = socket.workspace?.epoch ?? "";
  expect(
    (await socket.requestFile({ kind: "read", projectId, epoch, path: "." } as never, randomUUID()))
      .outcome.status,
  ).toBe("error");
  expect((await socket.requestTerminal({ kind: "list" }, randomUUID())).outcome.status).toBe(
    "error",
  );
  expect(
    (await act(socket, { kind: "send", sessionId: chat, text: "Delete everything" })).outcome
      .status,
  ).toBe("error");
  socket.disconnect();

  // Someone outside the team gets nothing, not even the chat's name.
  const outsider = await machine.person(browser, viewer, {
    projectId,
    routes: tokens(false),
    open: `/watch/${LINK}`,
  });
  await expect(outsider.page.getByText("This link is for another team")).toBeVisible();
  await expect(outsider.page.getByText("Launch day")).toHaveCount(0);

  // Tong turns it off: Simone's view is cut and the link stays dead.
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  expect(revoked).toBe(1);
  await expect(dialog.getByRole("status")).toContainText("Link turned off");
  simone.sockets.cut(4401, "Watch link turned off");
  await expect(simone.page.getByText("This watch link was turned off")).toBeVisible();
  await expect(simone.page.getByText("Add the pricing table")).toHaveCount(0);
  await shoot(simone.page, SHOTS, "watch-3-turned-off");
  await simone.page.reload();
  await expect(simone.page.getByText("This watch link was turned off")).toBeVisible();

  tong.disconnect();
  for (const each of [owner, simone, outsider]) await each.context.close();
});

test("with no watch links on the control plane yet, the Share dialog leaves them out, and shows them once it answers", async ({
  browser,
  page: _cleanup,
}) => {
  test.setTimeout(120_000);
  const consistency = process.env["CONCORS_CONSISTENCY_SHOTS"] ?? join(SHOTS, "consistency");
  await mkdir(consistency, { recursive: true });
  const tong = await machine.connect();
  const folder = join(machine.directory, "no-watch-links");
  await mkdir(folder, { recursive: true });
  const projectId = await addProject(tong, folder, "Pricing");
  await chatIn(tong, projectId, "Pricing table");

  // The control plane answers 404 until it has watch links.
  let ready = false;
  let asked = 0;
  const routes: ExtraRoutes = async (path, _request, reply) => {
    if (path !== "/api/v1/machines/team-machine/watch-links") return false;
    asked++;
    if (ready) await reply({ links: [] });
    else await reply({ error: { message: "Not found" } }, 404);
    return true;
  };
  const owner = await machine.person(browser, TONG, { projectId, routes });
  await openChat(owner.page, "Pricing table");
  const share = async () => {
    // A chat's own Share lives in its pane menu since sharing split into workspace and chat.
    await owner.page.getByRole("button", { name: "Pane actions" }).first().click();
    await owner.page.getByRole("menuitem", { name: "Share chat" }).click();
    return owner.page.getByRole("dialog");
  };
  let dialog = await share();
  await expect.poll(() => asked).toBeGreaterThan(0);
  await expect(dialog.getByRole("heading").first()).toBeVisible();
  // No switch that cannot work: the section is not there at all.
  await expect(dialog.getByRole("region", { name: "Watch link" })).toHaveCount(0);
  await expect(dialog.getByRole("switch", { name: "Watch link" })).toHaveCount(0);
  await shoot(owner.page, consistency, "3-share-without-watch-links");
  await owner.page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  // Once the control plane answers, the section is back by itself, next time the dialog opens.
  ready = true;
  dialog = await share();
  const toggle = dialog.getByRole("switch", { name: "Watch link" });
  await expect(toggle).toBeEnabled();
  await expect(toggle).not.toBeChecked();
  await shoot(owner.page, consistency, "3-share-with-watch-links");

  tong.disconnect();
  await owner.context.close();
});

test("inside the app, a watch link posted in a direct message or pasted into search opens its chat read only", async ({
  browser,
  page: _cleanup,
}) => {
  test.setTimeout(240_000);
  const shots = process.env["CONCORS_WATCH_DESKTOP_SHOTS"] ?? join(SHOTS, "watch-desktop");
  await mkdir(shots, { recursive: true });
  const tong = await machine.connect();
  const folder = join(machine.directory, "watch-desk");
  await mkdir(folder, { recursive: true });
  const projectId = await addProject(tong, folder, "Launch site");
  const chat = await chatIn(tong, projectId, "Launch post");
  await say(tong, chat, "Draft the launch post");

  // The control plane: links as the doc has them, at the address production gives them.
  const url = `https://concors.dev/watch/${LINK}`;
  let on = false;
  const link = () => ({
    id: LINK,
    organizationId: "team",
    machineId: SHARED_MACHINE.id,
    projectId,
    sessionId: chat,
    url,
    createdBy: { userId: "u-tong", name: "Tong" },
    createdAt: new Date().toISOString(),
    expiresAt: null,
  });
  const me =
    (who: { id: string; name: string }): ExtraRoutes =>
    async (path, _request, reply) => {
      if (path !== "/api/v1/me") return false;
      await reply({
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
      return true;
    };
  const owner: ExtraRoutes = async (path, request, reply) => {
    if (path === "/api/v1/machines/team-machine/watch-links") {
      if (request.method() === "POST") {
        on = true;
        await reply({ link: link() }, 201);
      } else await reply({ links: on ? [link()] : [] });
      return true;
    }
    if (path === `/api/v1/machines/team-machine/watch-links/${LINK}`) {
      on = false;
      await reply(null, 204);
      return true;
    }
    return me({ id: "u-tong", name: "Tong" })(path, request, reply);
  };
  // Simone has nothing shared with her: the link alone lets her read the chat.
  const viewerRoutes: ExtraRoutes = async (path, request, reply) => {
    if (path === `/api/v1/watch-links/${LINK}/token`) {
      if (!on) await reply({ error: { message: "Watch link not found" } }, 404);
      else
        await reply({
          token: "link-token",
          link: { id: LINK, projectId, sessionId: chat, ownerName: "Tong" },
          machine: SHARED_MACHINE,
        });
      return true;
    }
    if (path === "/api/v1/shares") {
      await reply({ machines: [] });
      return true;
    }
    return me({ id: "u-simone", name: "Simone" })(path, request, reply);
  };
  const viewer: Identity = {
    person: { id: "u-simone", name: "Simone" },
    owner: false,
    grants: [{ p: projectId, s: chat, r: "watch" }],
    channel: "link",
  };
  const TONG_P = { id: "u-tong", name: "Tong" };
  const SIMONE_P = { id: "u-simone", name: "Simone" };
  const dms = new FakeDirectMessages([TONG_P, SIMONE_P], () => true);
  const direct = {
    id: crypto.randomUUID(),
    title: null,
    createdByUserId: TONG_P.id,
    members: [TONG_P, SIMONE_P].map((who) => ({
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
  dms.conversations.push(direct);
  dms.post(
    direct,
    { kind: "person", userId: SIMONE_P.id, name: SIMONE_P.name, image: null },
    "Can I see the launch post?",
  );

  // Tong turns the link on, and posts it to Simone.
  const tongPage = await machine.person(browser, TONG, {
    projectId,
    routes: owner,
    raw: (route) => dms.handle(route, TONG_P),
  });
  await openChat(tongPage.page, "Launch post");
  await tongPage.page.getByRole("button", { name: /Share Launch post$/ }).click();
  const dialog = tongPage.page.getByRole("dialog");
  const toggle = dialog.getByRole("switch", { name: "Watch link" });
  await toggle.click();
  await expect(dialog.getByRole("button", { name: "Copy link" })).toHaveAttribute("title", url);
  await shoot(tongPage.page, shots, "1-share-dialog");
  await tongPage.page.keyboard.press("Escape");
  const tongNav = tongPage.page.getByRole("navigation", { name: "Primary" });
  await tongNav.getByRole("button", { name: /^Simone/ }).click();
  const composer = tongPage.page.getByRole("textbox", { name: "Message Simone" });
  await composer.fill(`Watch the launch post here: ${url}`);
  await composer.press("Enter");
  await expect(
    tongPage.page.getByRole("log", { name: "Conversation" }).getByRole("link", { name: url }),
  ).toBeVisible();
  // The same shape on another site is that site's: it stays as typed, for the browser.
  const elsewhere = `https://example.com/watch/${LINK}`;
  await composer.fill(`Not this one: ${elsewhere}`);
  await composer.press("Enter");

  // Simone clicks it in the conversation: the chat opens beside it, read only, in the app.
  const simone = await machine.person(browser, viewer, {
    projectId,
    routes: viewerRoutes,
    raw: (route) => dms.handle(route, SIMONE_P),
    open: "/",
  });
  const page = simone.page;
  const nav = page.getByRole("navigation", { name: "Primary" });
  await nav.getByRole("button", { name: /^Tong/ }).click();
  const conversation = page.getByRole("log", { name: "Conversation" });
  const posted = conversation.getByRole("link", { name: url });
  await expect(posted).toBeVisible();
  await expect(conversation.getByText(`Not this one: ${elsewhere}`)).toBeVisible();
  await expect(conversation.getByRole("link", { name: elsewhere })).toHaveCount(0);
  await shoot(page, shots, "2-link-in-dm");
  await posted.click();
  const panel = page.getByRole("complementary", { name: "Launch post, watching" });
  await expect(panel).toBeVisible();
  await expect(panel.getByRole("heading", { name: "Launch post" })).toBeVisible();
  await expect(panel.getByText("On Tong's machine")).toBeVisible();
  await expect(panel.getByLabel("Your role: Watch")).toBeVisible();
  await expect(panel.getByRole("log", { name: "Chat timeline" })).toContainText(
    "Draft the launch post",
  );
  await expect(panel.getByText("You are watching through a link.", { exact: false })).toBeVisible();
  await expect(panel.getByRole("textbox")).toHaveCount(0);
  // Still in the app: the conversation is beside it, and it updates live.
  await expect(conversation).toBeVisible();
  expect(page.url()).not.toContain("/watch/");
  await say(tong, chat, "Add the pricing table");
  await expect(panel.getByRole("log", { name: "Chat timeline" })).toContainText(
    "Add the pricing table",
  );
  await shoot(page, shots, "3-opened-in-panel");
  await panel.getByRole("button", { name: "Close chat" }).click();
  await expect(panel).toHaveCount(0);

  // Pasted into search, away from the conversation, it opens on a page of its own.
  await nav.getByRole("button", { name: /^Overview/ }).click();
  await page.keyboard.press("ControlOrMeta+k");
  const search = page.getByRole("dialog", { name: "Search", exact: true });
  await search.getByRole("combobox").fill(url);
  const open = search.getByRole("option", { name: "Open watch link" });
  await expect(open).toBeVisible();
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.waitForTimeout(200);
    await page.screenshot({ path: join(shots, `4-search-paste-${scheme}.png`) });
  }
  await page.emulateMedia({ colorScheme: null });
  await open.click();
  const watched = page.getByRole("region", { name: "Launch post, watching" });
  await expect(watched.getByRole("log", { name: "Chat timeline" })).toContainText(
    "Add the pricing table",
  );
  await expect(watched.getByRole("textbox")).toHaveCount(0);
  await shoot(page, shots, "5-opened-from-search");

  // Tong turns it off: the open chat is cut, and the link in the message opens to that.
  await openChat(tongPage.page, "Launch post");
  await tongPage.page.getByRole("button", { name: /Share Launch post$/ }).click();
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  simone.sockets.cut(4401, "Watch link turned off");
  await expect(page.getByText("This watch link was turned off")).toBeVisible();
  await expect(page.getByText("Add the pricing table")).toHaveCount(0);
  await shoot(page, shots, "6-turned-off-page");
  await page.getByRole("button", { name: "Close chat" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await nav.getByRole("button", { name: /^Tong/ }).click();
  await posted.click();
  const off = page.getByRole("complementary", { name: "Watch link" });
  await expect(off.getByText("This watch link was turned off")).toBeVisible();
  await shoot(page, shots, "7-turned-off-panel");

  tong.disconnect();
  for (const each of [tongPage, simone]) await each.context.close();
});

test("someone the chat is already shared with opens a watch link with their own access, not the link's", async ({
  browser,
  page: _cleanup,
}) => {
  test.setTimeout(180_000);
  const shots = process.env["CONCORS_WATCH_DESKTOP_SHOTS"] ?? join(SHOTS, "watch-desktop");
  await mkdir(shots, { recursive: true });
  const tong = await machine.connect();
  const folder = join(machine.directory, "watch-shared");
  await mkdir(folder, { recursive: true });
  const projectId = await addProject(tong, folder, "Docs site");
  const chat = await chatIn(tong, projectId, "Docs refresh");
  await say(tong, chat, "Refresh the docs");

  // The link is on; Dashk is in the team and has the workspace shared with him at Watch.
  const url = `https://concors.dev/watch/${LINK}`;
  let minted = 0;
  const dashkWho = { id: "u-dashk", name: "Dashk" };
  const routes: ExtraRoutes = async (path, _request, reply) => {
    if (path === `/api/v1/watch-links/${LINK}/token`) {
      minted++;
      await reply({
        token: "link-token",
        link: { id: LINK, projectId, sessionId: chat, ownerName: "Tong" },
        machine: SHARED_MACHINE,
      });
      return true;
    }
    if (path !== "/api/v1/me") return false;
    await reply({
      user: {
        id: dashkWho.id,
        name: dashkWho.name,
        email: "dashk@hologram.test",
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
    return true;
  };
  const tongWho = { id: "u-tong", name: "Tong" };
  const dms = new FakeDirectMessages([tongWho, dashkWho], () => true);
  const direct = {
    id: crypto.randomUUID(),
    title: null,
    createdByUserId: tongWho.id,
    members: [tongWho, dashkWho].map((who) => ({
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
  dms.conversations.push(direct);
  dms.post(
    direct,
    { kind: "person", userId: tongWho.id, name: tongWho.name, image: null },
    `Docs here: ${url}`,
  );

  const dashk = await machine.person(
    browser,
    guest("u-dashk", "Dashk", [{ p: projectId, r: "watch" }]),
    {
      projectId,
      routes,
      raw: (route) => dms.handle(route, dashkWho),
      open: "/",
    },
  );
  const page = dashk.page;
  const nav = page.getByRole("navigation", { name: "Primary" });
  await nav.getByRole("button", { name: /^Tong/ }).click();
  await page.getByRole("log", { name: "Conversation" }).getByRole("link", { name: url }).click();

  // The chat a card of it would open: its name, its workspace, Open in workspace; not the link's.
  const panel = page.getByRole("complementary", { name: "Docs refresh" });
  await expect(panel.getByRole("log", { name: "Chat timeline" })).toContainText("Refresh the docs");
  await expect(panel.getByRole("heading", { name: "Docs refresh" })).toBeVisible();
  await expect(panel.getByText("Docs site", { exact: true })).toBeVisible();
  await expect(panel.getByRole("button", { name: "Open in workspace" })).toBeVisible();
  await expect(page.getByText("You are watching through a link.", { exact: false })).toHaveCount(0);
  expect(minted).toBeGreaterThan(0);
  await shoot(page, shots, "8-shared-opens-normally");
  await panel.getByRole("button", { name: "Close chat" }).click();

  // Pasted into Search elsewhere, it opens the way a shared chat does: on Tong's machine.
  await nav.getByRole("button", { name: /^Overview/ }).click();
  await page.keyboard.press("ControlOrMeta+k");
  const search = page.getByRole("dialog", { name: "Search", exact: true });
  await search.getByRole("combobox").fill(url);
  await search.getByRole("option", { name: "Open watch link" }).click();
  await expect(page.getByRole("button", { name: "Switch machine", exact: true })).toContainText(
    "Team machine",
  );
  await expect(page.getByRole("log", { name: "Chat timeline" }).first()).toContainText(
    "Refresh the docs",
  );
  await expect(page.getByRole("region", { name: /watching$/ })).toHaveCount(0);
  await expect(page.getByText("You are watching through a link.", { exact: false })).toHaveCount(0);

  tong.disconnect();
  await dashk.context.close();
});
