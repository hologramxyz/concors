import { execFileSync, spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { test, expect, signedIn } from "../../../e2e/signed-in.ts";
import { chooseProvider } from "../../../e2e/support/agents.ts";
import { managedHost } from "../../../e2e/support/managed-host.ts";
import { seedProject } from "../../../e2e/support/projects.ts";

interface Person {
  id: string;
  name: string;
  email: string;
  token: string;
}

/** Sends one browser's team calls to the control plane as this person. */
async function asPerson(page: Page, url: string, person: Person) {
  await signedIn(page, person.name, undefined, {
    teamPilot: true,
    userId: person.id,
    email: person.email,
  });
  await page.route("**/api/v1/team/**", async (route) => {
    if (route.request().method() === "OPTIONS") return route.fallback();
    const uri = new URL(route.request().url());
    const response = await route.fetch({
      url: url + uri.pathname + uri.search,
      headers: {
        authorization: "Bearer " + person.token,
        ...(route.request().postData() !== null && { "content-type": "application/json" }),
      },
    });
    await route.fulfill({
      response,
      headers: {
        ...response.headers(),
        "access-control-allow-origin":
          route.request().headers()["origin"] ?? new URL(page.url()).origin,
        "access-control-allow-credentials": "true",
      },
    });
  });
}

const closedDuo = { width: 466, height: 678 };
/** An open Duo on its side, which keeps the clock's column on the right too. */
const openDuoSide = { width: 951, height: 669 };

/**
 * Gives the page a closed Duo's safe area (the clock's column on the right) while it has a closed
 * Duo's size. The shell is told its safe area once, so a resize tells it again.
 */
async function duoSafeArea(page: Page) {
  await page.addInitScript(
    (duo) => {
      let last: MessageEvent | undefined;
      window.addEventListener("message", (event) => {
        const message = (event.data as { concorsMobile?: { type: string; state: object } } | null)
          ?.concorsMobile;
        if (window.parent === window || message?.type !== "state") return;
        last = new MessageEvent("message", {
          data: structuredClone(event.data),
          origin: event.origin,
          source: event.source,
        });
        const sizes = [window.innerWidth, window.innerHeight].sort().join();
        if (duo.some((size) => sizes === [size.width, size.height].sort().join()))
          Object.assign(message.state, { safeArea: { top: 0, bottom: 34, left: 0, right: 84 } });
      });
      window.addEventListener("resize", () => {
        if (last) window.dispatchEvent(last);
      });
    },
    [closedDuo, openDuoSide],
  );
}

test("share a chat with a teammate and a bot from a phone, and steer it from another", async ({
  page: desktop,
  browser,
}, info) => {
  const server = process.env["CONCORS_TEAM_SERVER_DIR"],
    database = process.env["TEST_TEAM_DATABASE_URL"];
  test.skip(
    !server || !database,
    "Set the control-plane checkout and a disposable PostgreSQL URL for this cross-repository test.",
  );
  if (!server || !database) return;
  test.setTimeout(240000);
  const dir = await mkdtemp(join(tmpdir(), "concors-phone-share-")),
    path = join(dir, "sessions.json");
  const child = spawn(
    process.execPath,
    ["--import", "tsx", "tests/support/team-browser.ts", path],
    {
      cwd: server,
      stdio: "inherit",
      env: {
        ...process.env,
        BOT_JOBS_ENABLED: "true",
        BOT_JOB_CONTINUATION_ENABLED: "true",
        CHAT_SHARES_ENABLED: "true",
        CHAT_DISCOVERY_ENABLED: "true",
        NODE_ENV: "test",
        DATABASE_URL: database,
        PUBLIC_API_URL: "http://localhost:3000",
        CORS_ORIGINS: "http://localhost:15432,http://localhost:8088",
      },
    },
  );
  const closed = new Promise((resolve) => child.once("close", resolve));
  const handset = {
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    colorScheme: "light" as const,
  };
  const phone = await browser.newPage(handset);
  phone.setDefaultTimeout(15000);
  const other = await (await browser.newContext(handset)).newPage();
  try {
    await expect
      .poll(
        () =>
          readFile(path, "utf8").then(
            () => true,
            () => false,
          ),
        { timeout: 20000 },
      )
      .toBe(true);
    const fixture: { url: string; users: [Person, Person] } = JSON.parse(
      await readFile(path, "utf8"),
    );
    const [owner, viewer] = fixture.users;
    const api = fixture.url + "/api/v1/team/";
    const post = async (person: Person, route: string, data: object) => {
      const response = await desktop.request.post(api + route, {
        headers: { authorization: "Bearer " + person.token },
        data,
      });
      expect(response.ok(), route + " returned " + response.status()).toBe(true);
      return ((await response.json()) as { id: string }).id;
    };
    const team = await post(owner, "", { name: "Studio" });
    const invite = await post(owner, team + "/commands", { kind: "invite", email: viewer.email });
    await post(viewer, "join", { id: invite });
    await post(owner, team + "/commands", {
      kind: "bot",
      name: "reviewer",
      model: "fixture",
      instructions: "Check release notes",
      people: [viewer.id],
    });

    // The mocked control plane lists a machine the real one has never heard of, and sharing
    // checks that the chat's machine is the person's.
    execFileSync("psql", [database, "-v", "ON_ERROR_STOP=1", "-v", "owner=" + owner.id], {
      input: `insert into organization (id, name, slug) values ('e2e-org', 'E2E', 'e2e-org')
        on conflict (id) do nothing;
        insert into machine (id, organization_id, created_by_user_id, name, region, size, status)
        values ('second-machine', 'e2e-org', :'owner', 'Second machine', 'US-EAST-VA', 'small', 'running')
        on conflict (id) do update set created_by_user_id = excluded.created_by_user_id;`,
    });
    await asPerson(desktop, fixture.url, owner);
    await managedHost(desktop);
    await desktop.goto("/");
    await seedProject(desktop, "Website", dir, {
      url: "ws://127.0.0.1:7430/ws",
      initialPane: "default",
    });
    await chooseProvider(desktop);
    await desktop.getByRole("textbox", { name: "Message Codex" }).fill("Review the checklist");
    await desktop.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(desktop.getByRole("log")).toContainText("Hello from Codex");

    await asPerson(phone, fixture.url, owner);
    await managedHost(phone);
    await duoSafeArea(phone);
    await phone.goto("http://localhost:8088/?view=workspaces");
    const ui = phone.frameLocator('iframe[title="Concors project"]');
    await expect(ui.getByRole("log").first()).toContainText("Hello from Codex", {
      timeout: 30000,
    });
    await ui.getByRole("button", { name: "Open sidebar", exact: true }).click();
    await phone.screenshot({ path: info.outputPath("phone-sidebar.png") });
    await ui.getByRole("combobox", { name: "Workspace" }).click();
    await phone.screenshot({ path: info.outputPath("phone-switch.png") });
    await ui.getByRole("option", { name: "Studio" }).click();
    await phone.screenshot({ path: info.outputPath("phone-team.png") });
    await ui.getByRole("button", { name: "Open sidebar", exact: true }).click();
    await ui
      .getByRole("button", { name: /^Agent status:/ })
      .first()
      .click();
    await phone.screenshot({ path: info.outputPath("phone-studio.png") });
    await ui.getByRole("button", { name: "Only you", exact: true }).click();
    const sheet = ui.getByRole("dialog", { name: "Chat access" });
    await sheet.getByRole("searchbox", { name: "Add people, bots or channels" }).fill("");
    await phone.screenshot({ path: info.outputPath("phone-share-empty.png") });
    await sheet.getByRole("group", { name: "People" }).getByRole("button").first().click();
    await sheet.getByRole("combobox", { name: /^Access for / }).click();
    await ui.getByRole("option", { name: "Can steer" }).click();
    await sheet.getByRole("textbox", { name: "Message" }).fill("Take a look at the checklist");
    await phone.screenshot({ path: info.outputPath("phone-share.png") });
    await sheet.getByRole("button", { name: "Share", exact: true }).click();
    await Promise.race([
      expect(sheet).toHaveCount(0, { timeout: 45000 }),
      sheet
        .getByRole("alert")
        .textContent({ timeout: 45000 })
        .then((text) => {
          throw new Error("Share failed: " + text);
        }),
    ]);
    const access = ui.getByRole("button", { name: /^Shared with / });
    await expect(access).toBeVisible();
    await access.click();
    await expect(sheet.getByRole("group", { name: "Who has access" })).toBeVisible();
    await phone.screenshot({ path: info.outputPath("phone-access.png") });
    await phone.keyboard.press("Escape");
    // Focus goes back to the button that opened the sheet, not to the sidebar's.
    await expect(sheet).toHaveCount(0);
    await expect(access).toBeFocused();

    // A closed Duo held upright has no room for it beside the places: it is a row behind "…",
    // opens the same sheet, and hands focus back to "…".
    await phone.setViewportSize(closedDuo);
    const strip = ui.locator(".mobile-strip-more");
    await expect(access).toBeHidden();
    await strip.click();
    await ui
      .getByRole("dialog", { name: "More", exact: true })
      .getByRole("menuitem", { name: /^Shared with / })
      .click();
    await expect(sheet.getByRole("group", { name: "Who has access" })).toBeVisible();
    await phone.screenshot({ path: info.outputPath("duo-access.png") });
    await phone.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
    await expect(strip).toBeFocused();
    await phone.setViewportSize(handset.viewport);
    await expect(access).toBeVisible();

    // The teammate finds the chat in their own Projects and steers it from their phone.
    await asPerson(other, fixture.url, viewer);
    await managedHost(other);
    await other.goto("http://localhost:8088/?view=workspaces");
    const theirs = other.frameLocator('iframe[title="Concors project"]');
    await theirs.getByRole("button", { name: "Open sidebar", exact: true }).click();
    await theirs.getByRole("combobox", { name: "Workspace" }).click();
    await theirs.getByRole("option", { name: "Studio" }).click();
    await theirs.getByRole("button", { name: "Open sidebar", exact: true }).click();
    const shared = theirs.getByRole("region", { name: "Shared with you" });
    await expect(shared).toContainText("Can steer", { timeout: 20000 });
    await other.screenshot({ path: info.outputPath("viewer-projects.png") });
    await shared.getByRole("button").first().click();
    await expect(theirs.getByRole("log", { name: "Shared messages" })).toContainText(
      "Hello from Codex",
      { timeout: 30000 },
    );
    await other.screenshot({ path: info.outputPath("viewer-steer-empty.png") });
    await theirs.getByRole("textbox", { name: "Message this chat" }).fill("Add the rollback step");
    await expect(theirs.getByRole("button", { name: "Send", exact: true })).toBeEnabled();
    await other.screenshot({ path: info.outputPath("viewer-steer.png") });
    await theirs.getByRole("button", { name: "Send", exact: true }).click();
    await expect(desktop.getByRole("log").first()).toContainText("Add the rollback step", {
      timeout: 45000,
    });

    // Forking it opens a private chat with the shared history in its composer. The phone keeps
    // drafts under the machine, not the connection the fork writes its draft through.
    await theirs.getByRole("button", { name: "Fork", exact: true }).last().click();
    const fork = theirs.getByRole("dialog", { name: "Fork chat" });
    await fork.getByRole("combobox", { name: "Project" }).click();
    await theirs.getByRole("option", { name: "Website" }).click();
    await fork.getByRole("button", { name: "Fork" }).click();
    await expect(theirs.getByRole("textbox", { name: "Message Codex" })).toHaveValue(
      /> Assistant\n> Hello from Codex/,
    );
    // The fork says where it came from, though the phone's webview has no storage to keep it in.
    await expect(theirs.getByRole("button", { name: /^Forked from / })).toBeVisible();
    await other.screenshot({ path: info.outputPath("viewer-fork.png") });

    // A bot gets the chat the same way, and its work is run from the chat's header.
    await access.click();
    await sheet.getByRole("searchbox", { name: "Add people, bots or channels" }).fill("rev");
    await sheet
      .getByRole("group", { name: "Bots" })
      .getByRole("button", { name: "reviewer" })
      .click();
    await sheet.getByRole("combobox", { name: "Access for reviewer" }).click();
    await ui.getByRole("option", { name: "Can steer" }).click();
    await sheet.getByRole("textbox", { name: "Message" }).fill("Verify the release notes");
    await sheet.getByRole("button", { name: "Share", exact: true }).click();
    await expect(sheet).toHaveCount(0, { timeout: 45000 });
    const bot = ui.getByRole("button", { name: /^reviewer / });
    await expect(bot).toBeVisible({ timeout: 45000 });
    // Its status is as wide as what it says and fills the row: files, changes and the chat's
    // messages go behind "…" while it shows, and nothing moves down onto the chat.
    const messages = ui.getByRole("button", { name: "Browse your messages" });
    const more = ui.locator(".mobile-strip-more");
    for (const folded of [messages, ui.getByRole("button", { name: "Changes", exact: true })])
      await expect(folded).toBeHidden();
    await expect(ui.getByRole("button", { name: "Project files" })).toBeHidden();
    await expect(access).toBeVisible();
    await more.click();
    const rows = ui.getByRole("dialog", { name: "More", exact: true }).getByRole("menuitem");
    await expect(rows).toHaveText(["Files", "Changes", "Messages"]);
    await phone.screenshot({ path: info.outputPath("phone-bot-more.png") });
    await rows.filter({ hasText: "Messages" }).click();
    await expect(ui.getByRole("dialog", { name: "Your messages" })).toBeVisible();
    await phone.keyboard.press("Escape");
    await expect(more).toBeFocused();
    await phone.screenshot({ path: info.outputPath("phone-bot-row.png") });
    // On a closed Duo the status is a button of the strip under the clock, below "…", so it
    // covers no message; it opens the same sheet.
    await phone.setViewportSize(closedDuo);
    const [under, status] = await Promise.all(
      [strip, bot].map((control) =>
        control.evaluate((element) => {
          const { left, top, bottom, width, height } = element.getBoundingClientRect();
          return { left, top, bottom, width, height };
        }),
      ),
    );
    expect(status).toMatchObject({ left: under?.left, width: 44, height: 44 });
    expect(status?.top).toBeGreaterThanOrEqual(under?.bottom ?? 0);
    await phone.screenshot({ path: info.outputPath("duo-bot-strip.png") });
    // On its side the screen is too short for anything over the chat's top: Share is behind "…"
    // there too, and the status stands in the strip, clear of the bot's note.
    await phone.setViewportSize({ width: closedDuo.height, height: closedDuo.width });
    await expect(access).toBeHidden();
    await expect(ui.getByRole("button", { name: "Browse your messages" })).toBeHidden();
    const note = await ui.locator(".mobile-user-bubble").last().boundingBox();
    const aside = await bot.boundingBox();
    expect(aside).toMatchObject({ width: 44, height: 44 });
    expect(aside?.x).toBeGreaterThanOrEqual((note?.x ?? 0) + (note?.width ?? 0));
    await phone.screenshot({ path: info.outputPath("duo-side-bot-strip.png") });
    // An open Duo on its side has no bar either, and keeps Share in sight: the status, the fork's
    // mark and Share are round buttons of the strip after the project's own, so none of them is
    // on a message, or on the title of Changes when that opens beside the chat.
    await phone.setViewportSize(openDuoSide);
    await expect(access).toBeVisible();
    const changes = ui.getByRole("button", { name: "Changes", exact: true });
    const last = await changes.boundingBox();
    let foot = (last?.y ?? 0) + (last?.height ?? 0);
    for (const control of [bot, access]) {
      const box = await control.boundingBox();
      expect(box).toMatchObject({ x: last?.x, width: 44, height: 44 });
      expect(box?.y).toBeGreaterThanOrEqual(foot);
      foot = (box?.y ?? 0) + 44;
    }
    const bubble = await ui.locator(".mobile-user-bubble").first().boundingBox();
    expect(last?.x).toBeGreaterThanOrEqual((bubble?.x ?? 0) + (bubble?.width ?? 0));
    await changes.click();
    const title = await ui
      .getByRole("complementary", { name: "Changes" })
      .getByText("Changes", { exact: true })
      .first()
      .boundingBox();
    expect(last?.x).toBeGreaterThanOrEqual((title?.x ?? 0) + (title?.width ?? 0));
    await phone.screenshot({ path: info.outputPath("duo-open-side-changes.png") });
    await changes.click();
    // Two chats side by side each keep message navigation over their top: the chat is gone from
    // the button's foot up, so a message scrolled there is not read under it.
    const covered = await ui.locator(".mobile-pane .message-list-trigger").evaluateAll((buttons) =>
      buttons
        .filter((button) => button.getClientRects().length)
        .map((button) => {
          const shell = button.closest(".mobile-pane")?.querySelector(".chat-timeline-shell");
          const fade = shell?.querySelector(".ds-edge-fade");
          if (!shell || !fade) return null;
          const gone = parseFloat(getComputedStyle(fade).getPropertyValue("--edge-inset-start"));
          return {
            foot: button.getBoundingClientRect().bottom,
            gone: fade.getBoundingClientRect().top + gone,
            mask: getComputedStyle(fade).maskImage !== "none",
          };
        }),
    );
    expect(covered.length).toBeGreaterThan(0);
    for (const chat of covered) {
      expect(chat?.mask).toBe(true);
      expect(chat?.gone).toBeGreaterThanOrEqual(chat?.foot ?? Infinity);
    }
    await phone.screenshot({ path: info.outputPath("duo-open-side-bot-strip.png") });
    await phone.setViewportSize(handset.viewport);
    await bot.click();
    const work = ui.getByRole("dialog", { name: "reviewer in this chat" });
    await expect(work).toBeVisible();
    // The owner reads their own note, not the lines written for the coding agent or a done
    // condition nobody typed.
    await expect(work).toContainText("Verify the release notes");
    await expect(work).not.toContainText("Done when");
    await expect(ui.locator(".mobile-user-bubble").last()).toHaveText(
      "From @reviewerVerify the release notes",
    );
    await phone.screenshot({ path: info.outputPath("phone-bot.png") });

    // The owner runs the bot's work from the phone: hold it, hand it back, change its note,
    // and end it.
    const press = (name: string) => work.getByRole("button", { name, exact: true }).click();
    await press("Pause");
    await expect(work).toContainText("Paused");
    await phone.screenshot({ path: info.outputPath("phone-bot-paused.png") });
    await press("Hand back");
    await expect(work.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
    await press("Edit");
    // Edit changes the note the chat was shared with: there is no done condition to fill in.
    await expect(work.getByRole("textbox")).toHaveCount(1);
    await work.getByRole("textbox", { name: "Note" }).fill("Check the notes match the manifest");
    await press("Save");
    await expect(work).toContainText("Check the notes match the manifest");
    await expect(work).not.toContainText("Done when");
    await press("Stop");
    await expect(work).toContainText("Stopped");
    await expect(work.getByRole("button", { name: "Stop", exact: true })).toHaveCount(0);
    await phone.screenshot({ path: info.outputPath("phone-bot-stopped.png") });
    await phone.keyboard.press("Escape");
    await expect(ui.getByRole("button", { name: "reviewer Stopped" })).toBeVisible();
    await phone.screenshot({ path: info.outputPath("phone-header.png") });

    // The same header and sheets in the dark theme, chosen where a person chooses it.
    await ui.getByRole("button", { name: "Open sidebar", exact: true }).click();
    await ui.getByRole("button", { name: /^Account:/ }).click();
    await ui.getByRole("button", { name: "Settings", exact: true }).click();
    const settings = ui.getByRole("dialog", { name: "Settings", exact: true });
    await settings.getByRole("combobox", { name: "Settings section" }).click();
    await ui
      .getByRole("dialog", { name: "Settings section", exact: true })
      .getByRole("option", { name: "Appearance", exact: true })
      .click();
    await settings.getByRole("combobox", { name: "Theme", exact: true }).click();
    await ui
      .getByRole("dialog", { name: "Theme", exact: true })
      .getByRole("option", { name: "Dark", exact: true })
      .click();
    await expect(ui.locator("html")).toHaveClass(/dark/);
    await phone.keyboard.press("Escape");
    await expect(settings).toHaveCount(0);
    const stopped = ui.getByRole("button", { name: "reviewer Stopped" });
    if (!(await stopped.isVisible())) await phone.keyboard.press("Escape");
    await expect(stopped).toBeVisible();
    await phone.screenshot({ path: info.outputPath("phone-header-dark.png") });
    await stopped.click();
    await expect(work).toBeVisible();
    await phone.screenshot({ path: info.outputPath("phone-bot-dark.png") });
    await phone.keyboard.press("Escape");
    await access.click();
    await expect(sheet).toBeVisible();
    await phone.screenshot({ path: info.outputPath("phone-access-dark.png") });
  } finally {
    for (const page of [desktop, phone, other])
      if (!page.isClosed()) await page.unrouteAll({ behavior: "ignoreErrors" });
    await phone.close();
    await other.context().close();
    child.kill("SIGTERM");
    await closed;
    await rm(dir, { recursive: true, force: true });
  }
});
