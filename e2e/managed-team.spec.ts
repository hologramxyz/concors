import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { expect, signedIn, test } from "./signed-in";
import { seedProject } from "./support/projects";
interface Person {
  id: string;
  name: string;
  email: string;
  token: string;
}
interface Fixture {
  url: string;
  users: [Person, Person];
}
async function connect(page: Page, fixture: Fixture, person: Person) {
  await signedIn(page, person.name, undefined, { userId: person.id, email: person.email });
  await page.route("**/api/v1/team/**", async (route) => {
    if (route.request().method() === "OPTIONS") return route.fallback();
    const path = new URL(route.request().url()).pathname;
    const response = await route.fetch({
      url: fixture.url + path,
      headers: { authorization: "Bearer " + person.token, "content-type": "application/json" },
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
  await page.goto("/");
}
test("two teammates use the shared board and only the sender runs delegated work", async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  const server = process.env["CONCORS_TEAM_SERVER_DIR"],
    database = process.env["TEST_TEAM_DATABASE_URL"];
  test.skip(
    !server || !database,
    "Set the control-plane checkout and a disposable PostgreSQL URL for this cross-repository test.",
  );
  if (!server || !database) return;
  test.setTimeout(90000);
  const dir = await mkdtemp(join(tmpdir(), "team-browser-")),
    path = join(dir, "sessions.json");
  const child = spawn(
    process.execPath,
    ["--import", "tsx", "tests/support/team-browser.ts", path],
    {
      cwd: server,
      stdio: "inherit",
      env: {
        ...process.env,
        NODE_ENV: "test",
        DATABASE_URL: database,
        PUBLIC_API_URL: "http://localhost:3000",
        CORS_ORIGINS: "http://localhost:1420",
      },
    },
  );
  const closed = new Promise((resolve) => child.once("close", resolve));
  const peer = await browser.newContext({ baseURL });
  try {
    await expect
      .poll(
        async () => {
          if (child.exitCode !== null) throw new Error("Control plane exited");
          return readFile(path, "utf8").then(
            () => true,
            () => false,
          );
        },
        { timeout: 20000 },
      )
      .toBe(true);
    const fixture: Fixture = JSON.parse(await readFile(path, "utf8"));
    const [owner, caller] = fixture.users;
    await connect(page, fixture, owner);
    const button = (p: Page, name: string) => p.getByRole("button", { name, exact: true });
    await button(page, "Teams").click();
    await page.getByLabel("New team name").fill("Pilot");
    await button(page, "Create team").click();
    await button(page, "Pilot").click();
    await page.getByLabel("Teammate’s sign-in email").fill(caller.email);
    await button(page, "Invite teammate").click();
    await expect(page.getByRole("status").filter({ hasText: "Invitation is ready" })).toBeVisible();
    const other = await peer.newPage();
    // The two clients each have their own local daemon and independent provider settings.
    await other.addInitScript(() => {
      const Native = window.WebSocket;
      window.WebSocket = class extends Native {
        constructor(url: string | URL, protocols?: string | string[]) {
          super(String(url).includes(":7429/ws") ? "ws://127.0.0.1:7430/ws" : url, protocols);
        }
      };
    });
    await connect(other, fixture, caller);
    await mkdir(join(dir, "qa"));
    await seedProject(other, "Personal QA", join(dir, "qa"), { url: "ws://127.0.0.1:7430/ws" });
    await button(other, "Teams").click();
    await button(other, "Join Pilot").click();
    await button(page, "New bot").click();
    await page.getByLabel("Bot name").fill("chief");
    await page.getByLabel("Job", { exact: true }).fill("Coordinate QA");
    await button(page, "Create bot").click();
    await expect(page.getByRole("heading", { name: "chief", exact: true })).toBeVisible();
    await button(page, "New channel").click();
    await page.getByLabel("Channel name").fill("shipping");
    await page.getByLabel("Teammate", { exact: true }).check();
    await page.getByLabel("@chief", { exact: true }).check();
    await button(page, "Create channel").click();
    await button(other, "shipping").click();
    // The workspace is the sender's own; a bot may only ask to work there.
    await other.getByRole("button", { name: "Workspace for this message" }).click();
    await other.getByRole("menuitem", { name: "Personal QA" }).click();
    await other
      .getByLabel("Message", { exact: true })
      .fill("@chief start a QA session and create the release checklist");
    await button(other, "Send message").click();
    // Telling a coding agent what to do waits for the sender, on their machine.
    const action = other.locator('[data-team-action="start_session"]');
    await expect(action).toContainText("Waiting for you", { timeout: 20000 });
    await expect(action).toContainText("Check onboarding.");
    await expect(page.locator('[data-team-action="start_session"]')).toHaveCount(0);
    await action.getByRole("button", { name: "Run on my machine" }).click();
    await expect(other.getByText("Started Team QA in Personal QA")).toBeVisible({ timeout: 20000 });
    await expect(page.getByRole("log")).toContainText("I created the release checklist");
    await expect(page.getByRole("log")).toContainText(
      "Done on Teammate’s machine: started codex session “Team QA”.",
    );
    await expect(page.getByText("Started Team QA in Personal QA")).toHaveCount(0);
    await page.getByRole("button", { name: "Workspace for this message" }).click();
    await expect(page.getByRole("menuitem", { name: "Personal QA" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await other.getByLabel("Message", { exact: true }).fill("@chief ready for review");
    await button(other, "Send message").click();
    // What the bot did arrives as cards: the task, now in review, and the shared PR.
    await expect(other.getByRole("log")).toContainText("Ready for review.");
    await expect(other.getByRole("log")).toContainText("Task · In review");
    await expect(other.getByRole("log")).toContainText("Onboarding QA");
    await button(other, "Tasks").click();
    await expect(other.getByText("Release checklist", { exact: true })).toBeVisible();
    await expect(other.getByRole("region", { name: "In review" })).toContainText(
      "Release checklist",
    );
    await button(other, "List").click();
    await button(other, "Board").click();
    await other.screenshot({ path: testInfo.outputPath("team-board.png") });
    await button(other, "Pull requests").click();
    await expect(other.getByText("Onboarding QA")).toBeVisible();
    await button(other, "Artifacts").click();
    await expect(other.getByText("QA notes", { exact: true })).toBeVisible();
    await button(other, "Pilot").click();
    await expect(other.getByRole("heading", { name: /Your bot credits/ })).toContainText("$9.98");
  } finally {
    await peer.close();
    child.kill("SIGTERM");
    await closed;
    await rm(dir, { recursive: true, force: true });
  }
});
