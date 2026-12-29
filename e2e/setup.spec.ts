import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { test, signedIn } from "./signed-in.ts";
import { managedHost } from "./support/managed-host.ts";
import { seedProject } from "./support/projects.ts";

/** Which folders the fixture CLIs say they were used in; empty again after each test. */
async function recentFolders(folders: Record<string, { directory: string; updatedAt: string }[]>) {
  const response = await fetch("http://127.0.0.1:7429/e2e/recent-folders", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(folders),
  });
  expect(response.ok).toBe(true);
}

/** Where the Channels clip's third step starts (`start-options.ts`), less a frame's rounding. */
const CHANNEL_FOLLOW_UP = 16.8;

const setup = (page: Page) => page.getByRole("dialog", { name: "Set up Concors" });
const step = (page: Page, title: string) =>
  expect(setup(page).getByRole("heading", { level: 2, name: title })).toBeVisible();
const primary = (page: Page) => setup(page).locator("[data-setup-primary]");

async function guidedSetup(page: Page) {
  await setup(page).getByRole("button", { name: "Set up Concors" }).click();
  await step(page, "Where should your agents run?");
}

test.afterEach(() => recentFolders({}));

test("first run opens directly on project actions and continues into the workspace", async ({
  page,
}, testInfo) => {
  await signedIn(page, undefined, undefined, { freshSetup: true });
  await page.addInitScript(() => localStorage.setItem("concors.theme", "dark"));
  await page.goto("/");
  await step(page, "Welcome to Concors");
  await expect(setup(page)).not.toContainText("Where should your agents run?");
  await page.screenshot({ path: testInfo.outputPath("welcome.png"), animations: "disabled" });
  for (const name of ["Open folder", "Clone repository"]) {
    await setup(page).getByRole("button", { name }).click();
    const dialog = page.getByRole("dialog", { name });
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await step(page, "Welcome to Concors");
  }
  await setup(page).getByRole("button", { name: "New project" }).click();
  await expect(setup(page)).toHaveCount(0);
  await expect(page.getByRole("group", { name: "Start with" })).toBeVisible();
  expect(
    JSON.parse((await page.evaluate(() => localStorage.getItem("concors.setup.v1"))) ?? "{}"),
  ).toEqual({ status: "done", outcome: "finished" });
});

test("a guest returning to the old first step gets the project picker", async ({ page }) => {
  await page.route("**/api/**", (route) =>
    route.fulfill({ status: 401, json: { message: "Authentication required" } }),
  );
  await page.addInitScript(() =>
    localStorage.setItem("concors.setup.v1", JSON.stringify({ status: "open", step: 0 })),
  );
  await page.goto("/");
  await step(page, "Welcome to Concors");
  await expect(setup(page).getByRole("button", { name: "Open folder" })).toBeEnabled();
  await expect(setup(page)).not.toContainText("Sign in to continue");
  await setup(page).getByRole("button", { name: "New project" }).click();
  await expect(setup(page)).toHaveCount(0);
  await expect(page.getByRole("group", { name: "Start with" })).toBeVisible();
  // The init script restores the stale welcome record, as if completion was missed during reload.
  await page.reload();
  await expect(page.getByRole("group", { name: "Start with" })).toBeVisible();
  await expect(setup(page)).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("concors.setup.v1")))
    .toContain("finished");
});

test("guest cloning fits the URL and destination forms to their contents", async ({
  page,
}, testInfo) => {
  await page.route("**/api/**", (route) =>
    route.fulfill({ status: 401, json: { message: "Authentication required" } }),
  );
  await page.addInitScript(() => localStorage.setItem("concors.theme", "dark"));
  await page.goto("/");
  await setup(page).getByRole("button", { name: "Clone repository" }).click();
  const clone = page.getByRole("dialog", { name: "Clone repository" });
  const url = clone.getByLabel("Repository URL or local path");
  await expect(url).toBeFocused();
  await expect(clone.getByRole("button", { name: "Continue" })).toBeDisabled();
  await clone.screenshot({ path: testInfo.outputPath("clone.png"), animations: "disabled" });
  expect(await clone.evaluate((el) => el.clientHeight)).toBeLessThan(300);
  await url.fill("https://github.com/example/website.git");
  await url.press("Enter");
  await expect(clone.getByLabel("Destination folder")).toHaveValue("~/repos/example/website");
  await clone.screenshot({ path: testInfo.outputPath("destination.png"), animations: "disabled" });
  await clone.getByRole("button", { name: "Back" }).click();
  await expect(url).toHaveValue("https://github.com/example/website.git");
});

test("a new user is walked from nothing to a first agent at work", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  const project = await mkdtemp(join(tmpdir(), "concors-setup-"));
  await recentFolders({
    codex: [{ directory: project, updatedAt: new Date(Date.now() - 3_600_000).toISOString() }],
  });
  try {
    await signedIn(page, undefined, undefined, { freshSetup: true });
    await page.goto("/");

    // 1. Where agents run: this computer, without buying anything.
    await guidedSetup(page);
    await expect(
      setup(page).getByRole("radio", { name: /A Concors cloud machine/ }),
    ).toHaveAttribute("aria-checked", "true");
    // Only the chosen one is outlined: opening does not focus another.
    await expect(setup(page)).toBeFocused();
    await setup(page)
      .getByRole("radio", { name: /This computer/ })
      .click();
    await page.screenshot({ path: testInfo.outputPath("1-where.png") });
    await primary(page).click();

    // 2. Agents: Codex is installed on the fixture machine and signs in from here.
    await step(page, "Your agents");
    const codex = setup(page).getByRole("listitem", { name: "Codex" });
    await expect(codex).toHaveAttribute("data-agent-readiness", /ready|sign-in/);
    if ((await codex.getAttribute("data-agent-readiness")) === "sign-in") {
      await codex.getByRole("button", { name: "Sign in" }).click();
      // The same sign-in as Settings and the model menu, over setup; the fixture connects itself.
      const signIn = page.getByRole("dialog", { name: "Sign in to ChatGPT" });
      await expect(signIn).toContainText("Connected", { timeout: 15_000 });
      await page.keyboard.press("Escape");
      await expect(signIn).toHaveCount(0);
      await expect(codex).toHaveAttribute("data-agent-readiness", "ready");
    }
    await expect(primary(page)).toHaveText("Continue");
    await page.screenshot({ path: testInfo.outputPath("2-agents.png") });
    await primary(page).click();

    // 3. Projects: the folder Codex was used in is offered, ticked, and added.
    await step(page, "Add your first project");
    const suggestion = setup(page).getByRole("checkbox", { name: new RegExp(project) });
    await expect(suggestion).toBeChecked();
    await expect(primary(page)).toHaveText("Add 1 project");
    await page.screenshot({ path: testInfo.outputPath("3-project.png") });
    await primary(page).click();
    await expect(setup(page).getByText("Added")).toBeVisible();
    await expect(primary(page)).toHaveText("Continue");
    await primary(page).click();

    // 4. Phone.
    await step(page, "Take your agents with you");
    await expect(setup(page).getByRole("img", { name: /QR code/ })).toBeVisible();
    await primary(page).click();

    // 5. The first task goes to the new workspace's chat, and setup closes on it.
    await step(page, "Start from a chat");
    const tabs = setup(page).getByRole("tablist", { name: "Ways to start" });
    await expect(tabs.getByRole("tab", { name: "Your machine" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    // Each way to start plays its clip beside what it asks for.
    const clip = setup(page).getByRole("tabpanel").locator("video:visible");
    await expect
      .poll(() => clip.evaluate((video: HTMLVideoElement) => video.readyState))
      .toBeGreaterThanOrEqual(2);
    await expect(setup(page).getByRole("button", { name: "Agent and model" })).toBeVisible({
      timeout: 15_000,
    });
    await setup(page).getByRole("button", { name: "Explain it" }).click();
    await expect(setup(page).getByRole("textbox", { name: "First request" })).toHaveValue(
      "Explain how this project is organised",
    );
    await tabs.getByRole("tab", { name: "Your machine" }).press("ArrowRight");
    await expect(tabs.getByRole("tab", { name: "Bots" })).toBeFocused();
    await expect(primary(page)).toHaveText("Create bot");
    await tabs.getByRole("tab", { name: "Bots" }).press("ArrowLeft");
    // What was typed is still there after a look at another tab.
    await expect(setup(page).getByRole("textbox", { name: "First request" })).toHaveValue(
      "Explain how this project is organised",
    );
    await expect(primary(page)).toHaveText("Start agent");
    await page.screenshot({ path: testInfo.outputPath("5-first-agent.png") });
    await primary(page).click();
    await expect(setup(page)).toHaveCount(0);
    // The chat setup closed on shows the task and the agent's answer, in the workspace's own
    // first chat rather than a second one.
    await expect(page.getByText("New chat", { exact: true })).toHaveCount(0);
    const chat = page.getByRole("log").filter({ visible: true, hasText: "Hello from Codex" });
    await expect(chat).toContainText("Explain how this project is organised");
    await page.screenshot({ path: testInfo.outputPath("6-chat.png") });

    // Finished is remembered: a reload goes straight to work.
    await page.reload();
    await expect(setup(page)).toHaveCount(0);
    await expect(page.getByRole("navigation", { name: "Primary" })).toBeVisible();
    await page
      .getByRole("navigation", { name: "Primary" })
      .getByRole("button", { name: basename(project), exact: true })
      .click();
    await expect(chat).toContainText("Explain how this project is organised");
  } finally {
    await rm(project, { recursive: true, force: true });
  }
});

test("the last step can make a bot instead, and setup closes on its chat", async ({
  page,
}, testInfo) => {
  test.setTimeout(60_000);
  await signedIn(page, undefined, undefined, { freshSetup: true });
  await page.goto("/");
  await guidedSetup(page);
  // Straight to the last step, on this computer.
  await page.evaluate(() =>
    localStorage.setItem(
      "concors.setup.v1",
      JSON.stringify({ status: "open", step: 4, where: "local" }),
    ),
  );
  await page.reload();
  await step(page, "Start from a chat");
  await setup(page)
    .getByRole("tablist", { name: "Ways to start" })
    .getByRole("tab", { name: "Bots" })
    .click();
  await expect(setup(page).getByRole("tabpanel")).toContainText("A bot runs the agents for you");
  // Channels says it is only for the pilot before it is chosen.
  await expect(setup(page).getByRole("tab", { name: "Channels Pilot only" })).toBeVisible();
  // It also says what it is for, and marks the step its clip is on; choosing a step plays from it.
  await setup(page).getByRole("tab", { name: "Channels" }).click();
  await expect(setup(page).getByRole("tabpanel").getByRole("listitem")).toHaveCount(3);
  await expect(setup(page).getByRole("tabpanel")).toContainText("Bring your team in");
  await setup(page)
    .getByRole("button", { name: /^Follow up/ })
    .click();
  await expect(setup(page).locator('[role="tabpanel"] li[aria-current="step"]')).toContainText(
    "Follow up",
  );
  await expect
    .poll(() =>
      setup(page)
        .getByRole("tabpanel")
        .locator("video:visible")
        .evaluate((video: HTMLVideoElement) => video.currentTime),
    )
    .toBeGreaterThan(CHANNEL_FOLLOW_UP);
  await page.screenshot({ path: testInfo.outputPath("5-channels.png") });
  await setup(page).getByRole("tab", { name: "Bots" }).click();
  await setup(page).getByRole("button", { name: "Review follow-up" }).click();
  await expect(setup(page).getByRole("textbox", { name: "Bot name" })).toHaveValue("reviewer");
  await expect(setup(page).getByRole("textbox", { name: "Responsibilities" })).toHaveValue(
    /review comments/,
  );
  await expect(primary(page)).toHaveText("Create bot");
  await expect(primary(page)).toBeEnabled({ timeout: 15_000 });
  await page.screenshot({ path: testInfo.outputPath("5-bot.png") });
  await primary(page).click();
  await expect(setup(page)).toHaveCount(0);
  await expect(page.locator("[data-agent-header] [data-agent-name]")).toHaveText("reviewer");
  // Personal bots outlive project cleanup on the shared test daemon.
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  try {
    await page.screenshot({ path: testInfo.outputPath("6-bot-chat.png") });
  } finally {
    await button("Bot settings").click();
    await button("Remove bot").click();
    await button("Remove bot").click();
    await expect(button("reviewer")).toHaveCount(0);
  }
});

test("setup can be skipped, comes back from the account menu, and leaves existing users alone", async ({
  page,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-setup-skip-"));
  try {
    await signedIn(page, undefined, undefined, { freshSetup: true });
    await page.goto("/");
    await step(page, "Welcome to Concors");
    await setup(page).getByRole("button", { name: "Skip setup" }).click();
    await expect(setup(page)).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole("navigation", { name: "Primary" })).toBeVisible();
    await expect(setup(page)).toHaveCount(0);

    const start = page
      .locator('[data-slot="empty-state"]')
      .filter({ hasText: "Start working on this machine" });
    for (const name of ["Open folder", "Clone repository", "New project"]) {
      await expect(start.getByRole("button", { name, exact: true })).toBeEnabled();
    }
    await start.getByRole("button", { name: "Clone repository" }).click();
    await expect(page.getByRole("dialog", { name: "Clone repository" })).toBeVisible();
    await page.keyboard.press("Escape");
    await start.getByRole("button", { name: "Set up Concors" }).click();
    await step(page, "Where should your agents run?");
    await setup(page).getByRole("button", { name: "Skip setup" }).click();
    await page.getByRole("button", { name: /^Account:/ }).click();
    await page.getByRole("menuitem", { name: "Set up Concors" }).click();
    await step(page, "Welcome to Concors");
    // Escape and clicks outside leave it open: leaving is Skip setup.
    await page.keyboard.press("Escape");
    await expect(setup(page)).toBeVisible();
    await setup(page).getByRole("button", { name: "Skip setup" }).click();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("guided setup opens on the recommended machine, with no focus ring until a key is pressed", async ({
  page,
}) => {
  await signedIn(page, undefined, undefined, { freshSetup: true });
  await page.goto("/");
  await guidedSetup(page);
  const cloud = setup(page).getByRole("radio", { name: /A Concors cloud machine/ });
  await expect(cloud).toHaveAttribute("aria-checked", "true");
  await expect(primary(page)).toHaveText("Continue to payment");
  // The window has the focus, so no choice has a ring until Tab reaches one.
  await expect(setup(page)).toBeFocused();
  await expect(setup(page)).toHaveCSS("outline-style", "none");
  await page.keyboard.press("Tab");
  await expect(setup(page).locator(":focus-visible")).toHaveCount(1);
});

test("someone already on a cloud machine carries on with it rather than buying another", async ({
  page,
}) => {
  await signedIn(page, undefined, undefined, { freshSetup: true });
  await managedHost(page);
  await page.goto("/");
  await step(page, "Welcome to Concors");
  await setup(page).getByRole("button", { name: "Skip setup" }).click();
  await page
    .getByRole("region", { name: "Second machine", exact: true })
    .getByRole("button", { name: "Second machine", exact: true })
    .click();

  await page.getByRole("button", { name: /^Account:/ }).click();
  await page.getByRole("menuitem", { name: "Set up Concors" }).click();
  await guidedSetup(page);
  await expect(setup(page).getByRole("radio", { name: /A Concors cloud machine/ })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await expect(setup(page)).toContainText("You're on Second machine. Setup carries on with it.");
  await expect(primary(page)).toHaveText("Continue");
});

// Reported Dec 15: on this computer with a cloud machine already on the account, setup opened on a
// new cloud machine and its only button was "Continue to payment".
test("someone with a cloud machine is offered it on this computer, not payment", async ({
  page,
}, testInfo) => {
  await signedIn(page, undefined, undefined, { freshSetup: true });
  await managedHost(page);
  await page.goto("/");
  await guidedSetup(page);
  await expect(setup(page).getByRole("radio", { name: /A Concors cloud machine/ })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  const owned = setup(page).getByRole("radiogroup", { name: "Your cloud machines" });
  await expect(owned.getByRole("radio", { name: /Second machine/ })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await expect(primary(page)).toHaveText("Continue with Second machine");
  await page.screenshot({ path: testInfo.outputPath("owned-machine.png") });

  // Buying another is still a choice, and only it leads to payment.
  await owned.getByRole("radio", { name: /A new cloud machine/ }).click();
  await expect(primary(page)).toHaveText("Continue to payment");
  await owned.getByRole("radio", { name: /Second machine/ }).click();
  await primary(page).click();
  await step(page, "Your agents");
});

test("someone who already has workspaces is not stopped by setup", async ({ page }) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-setup-existing-"));
  try {
    await signedIn(page, undefined, undefined, { freshSetup: true });
    await page.goto("/");
    await step(page, "Welcome to Concors");
    await setup(page).getByRole("button", { name: "Skip setup" }).click();
    await seedProject(page, "Existing work", directory);
    // A new device for someone who already works in Concors.
    await page.evaluate(() => localStorage.removeItem("concors.setup.v1"));
    await page.reload();
    await expect(
      page.getByRole("navigation", { name: "Primary" }).getByText("Existing work"),
    ).toBeVisible();
    await expect(setup(page)).toHaveCount(0);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("a guest who picks the cloud signs in, and setup waits for them", async ({ page }) => {
  await page.route("**/api/**", (route) =>
    route.fulfill({ status: 401, json: { message: "Authentication required" } }),
  );
  await page.goto("/");
  await guidedSetup(page);
  await expect(setup(page)).toContainText("Buying a cloud machine needs an account");
  await expect(primary(page)).toHaveText("Sign in to continue");
  await primary(page).click();
  await expect(page.getByRole("heading", { name: "Sign in to Concors" })).toBeVisible();
  expect(
    JSON.parse((await page.evaluate(() => localStorage.getItem("concors.setup.v1"))) ?? "{}"),
  ).toMatchObject({ status: "open", step: 0 });
  // Back without signing in: setup is where it was, and this computer needs no account.
  await page.getByRole("button", { name: "Not now" }).click();
  await step(page, "Where should your agents run?");
  await setup(page)
    .getByRole("radio", { name: /This computer/ })
    .click();
  await expect(primary(page)).toHaveText("Continue");
});

test("someone with Teams is shown how to add people to a channel", async ({ page }, testInfo) => {
  await signedIn(page, undefined, undefined, { freshSetup: true, teamPilot: true });
  await page.route("**/api/v1/team/", (route) =>
    route.fulfill({
      json: {
        teams: [],
        invitations: [],
        models: [],
        turnReserve: 250000,
        micros: 0,
        spent: 0,
        held: 0,
        ledger: [],
      },
    }),
  );
  const stand = (record: object) =>
    page.evaluate(
      (saved) => localStorage.setItem("concors.setup.v1", JSON.stringify(saved)),
      record,
    );
  // A project is added first, with setup out of the way, so the last step has a chat to start.
  await page.goto("/");
  await stand({ status: "done", outcome: "skipped" });
  await page.goto("/?view=workspaces");
  await seedProject(page, "Hologram", tmpdir(), { initialPane: "default" });
  await stand({ status: "open", step: 4, where: "local" });
  await page.reload();
  await step(page, "Start from a chat");
  await setup(page).getByRole("tab", { name: "Channels" }).click();
  // The only steps are the clip's, and the first request can start from the same presets.
  await expect(setup(page).getByRole("tabpanel").getByRole("listitem")).toHaveCount(3);
  await expect(setup(page).getByRole("tabpanel")).toContainText(
    "Start one agent now. Your team can join later.",
  );
  const presets = setup(page).getByRole("group", { name: "Request templates" });
  await expect(presets.getByRole("button")).toHaveText([
    "Explain it",
    "Fix a test",
    "Review a commit",
    "Write a README",
  ]);
  await presets.getByRole("button", { name: "Fix a test" }).click();
  await expect(setup(page).getByRole("textbox", { name: "First request" })).toHaveValue(
    "Find and fix a failing test",
  );
  await expect(setup(page).getByRole("textbox", { name: "First request" })).toBeInViewport({
    ratio: 1,
  });
  await expect(primary(page)).toHaveText("Start agent");
  // The title of the step being played keeps its size, so nothing under the clip moves.
  const titles = setup(page)
    .getByRole("tabpanel")
    .getByRole("button")
    .getByText(/^(Add|Ask)$/);
  await expect(titles).toHaveCount(2);
  const sizes = await titles.evaluateAll((all) =>
    all.map((title) => getComputedStyle(title).fontSize),
  );
  expect(new Set(sizes).size).toBe(1);
  await page.screenshot({ path: testInfo.outputPath("5-channels-team.png") });
});
