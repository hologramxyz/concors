import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { Identity } from "../packages/daemon/src/access/identity.ts";
import { test, expect } from "./signed-in.ts";
import {
  SHARED_MACHINE,
  TeamMachine,
  TONG,
  act,
  addProject,
  chatIn,
  openChat,
  shoot,
  say,
  type ExtraRoutes,
} from "./support/team-machine.ts";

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
  await toggle.click();
  await expect(toggle).toBeChecked();
  await expect(dialog.getByRole("textbox", { name: "Watch link address" })).toHaveValue(
    `http://localhost:1420/watch/${LINK}`,
  );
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
