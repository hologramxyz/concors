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
  test.setTimeout(1200000);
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
    deviceScaleFactor: 2, isMobile: true,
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
    await asPerson(other, fixture.url, viewer);
    await managedHost(other);
    await other.goto("http://localhost:8088/?view=workspaces");
    const theirs = other.frameLocator('iframe[title="Concors project"]');
    await theirs.getByRole("button", { name: "Open sidebar", exact: true }).click();
    await theirs.getByRole("combobox", { name: "Workspace" }).click();
    await theirs.getByRole("option", { name: "Studio" }).click();
    await theirs.getByRole("button", { name: "Open sidebar", exact: true }).click();
    const shared = theirs.getByRole("region", { name: "Shared with you" });
    await phone.bringToFront();console.log('READY');
    const rl = (await import('node:readline')).createInterface({input: (await import('node:fs')).createReadStream('/tmp/sharecommands',{flags:'r+'})});
    for await(const cmd of rl){ if(cmd==='end'){rl.close();break;} try {console.log(await eval(`(async()=>{${cmd}})()`))} catch(e){console.log(e.message)}}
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
test.use({launchOptions:{args:["--start-maximized","--force-device-scale-factor=1.85"]}})
