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

const setup = (page: Page) => page.getByRole("dialog", { name: "Set up Concors" });
const step = (page: Page, title: string) =>
  expect(setup(page).getByRole("heading", { level: 2, name: title })).toBeVisible();
const primary = (page: Page) => setup(page).locator("[data-setup-primary]");

async function chooseWelcomeProject(page: Page, name: string) {
  await setup(page).getByRole("button", { name: "New project", exact: true }).click();
  await page.getByRole("menuitem", { name, exact: true }).click();
}

async function guidedSetup(page: Page) {
  await setup(page).getByRole("button", { name: "Set up Concors" }).click();
  await step(page, "Where should your agents run?");
}

test.afterEach(() => recentFolders({}));

test("first run preserves a draft through project choices without sending it", async ({
  page,
}, testInfo) => {
  await signedIn(page, undefined, undefined, { freshSetup: true });
  await page.addInitScript(() => localStorage.setItem("concors.theme", "dark"));
  await page.goto("/");
  await step(page, "What should we work on today?");
  await expect(setup(page)).not.toContainText("Where should your agents run?");
  await page.screenshot({ path: testInfo.outputPath("welcome.png"), animations: "disabled" });
  const field = setup(page).getByRole("textbox", { name: "First message" });
  await field.fill("Keep this as a draft");
  for (const name of ["Open folder", "Clone repository"]) {
    await chooseWelcomeProject(page, name);
    const dialog = page.getByRole("dialog", { name });
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await step(page, "What should we work on today?");
    await expect(field).toHaveValue("Keep this as a draft");
  }
  await chooseWelcomeProject(page, "New project");
  await expect(setup(page)).toHaveCount(0);
  await expect(page.getByRole("group", { name: "Start with" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: /Message / })).toHaveValue("Keep this as a draft");
  await expect(page.getByRole("log")).toHaveText("");
  expect(
    JSON.parse((await page.evaluate(() => localStorage.getItem("concors.setup.v1"))) ?? "{}"),
  ).toEqual({ status: "done", outcome: "finished" });
});

test("first message starts a new project and sends once", async ({ page }) => {
  await signedIn(page, undefined, undefined, { freshSetup: true });
  await page.goto("/");
  await step(page, "What should we work on today?");
  const field = setup(page).getByRole("textbox", { name: "First message" });
  await expect(field).toBeFocused();
  const send = setup(page).getByRole("button", { name: "Send message" });
  await field.fill("  ");
  await expect(send).toBeDisabled();
  await expect(setup(page).getByRole("button", { name: "Sign in" })).toHaveCount(0);
  await page.setViewportSize({ width: 480, height: 640 });
  await expect(send).toBeInViewport({ ratio: 1 });
  await expect(setup(page).getByRole("button", { name: "New project" })).toBeInViewport({
    ratio: 1,
  });
  await field.fill("Help me plan a launch");
  await field.press("Shift+Enter");
  await expect(field).toHaveValue("Help me plan a launch\n");
  await expect(send).toBeEnabled();
  await field.press("Enter");
  await expect(setup(page)).toHaveCount(0);
  const log = page.getByRole("log");
  await expect(log).toContainText("Hello from");
  await expect(log.getByText("Help me plan a launch", { exact: true })).toHaveCount(1);
});

test("returning to an empty workspace starts a chat without reopening setup", async ({
  page,
}, info) => {
  await signedIn(page);
  await page.addInitScript(() => localStorage.setItem("concors.theme", "dark"));
  await page.goto("/");
  const prompt = page.getByRole("textbox", { name: "First message" });
  await expect(prompt).toBeEditable();
  await expect(setup(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Skip setup" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Manage bots", exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath("empty-workspace.png"), animations: "disabled" });
  await prompt.fill("Draft a project plan");
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  const log = page.getByRole("log");
  await expect(log).toContainText("Hello from", { timeout: 15_000 });
  await expect(log.getByText("Draft a project plan", { exact: true })).toHaveCount(1);
});

test("the first prompt waits for startup even when the provider has given the chat an id", async ({
  page,
}) => {
  // Deliver the first agent snapshot with a thread id and hold the final ready notification.
  const ready: (() => void)[] = [];
  let released = false;
  await page.routeWebSocket("ws://127.0.0.1:7429/ws", (socket) => {
    const server = socket.connectToServer();
    server.onMessage((raw) => {
      const message = JSON.parse(String(raw));
      if (!released && message.type === "agent.state") {
        if (!message.agent.threadId) return;
        if (message.agent.status === "idle") {
          ready.push(() => socket.send(raw));
          return;
        }
      }
      socket.send(raw);
    });
  });
  await signedIn(page);
  await page.goto("/");
  await page.getByRole("textbox", { name: "First message" }).fill("Review my plan");
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await expect.poll(() => ready.length).toBeGreaterThan(0);
  await expect(
    page.getByRole("status").filter({ hasText: /^Sending once .+ is ready/ }),
  ).toBeVisible();
  released = true;
  for (const deliver of ready) deliver();
  const log = page.getByRole("log");
  await expect(log).toContainText("Hello from");
  await expect(log.getByText("Review my plan", { exact: true })).toHaveCount(1);
});

test("a guest can take a draft into an existing folder without sending", async ({ page }) => {
  const folder = await mkdtemp(join(tmpdir(), "concors-welcome-"));
  try {
    await page.route("**/api/**", (route) =>
      route.fulfill({ status: 401, json: { message: "Authentication required" } }),
    );
    await page.goto("/");
    await setup(page).getByRole("textbox", { name: "First message" }).fill("Explain this project");
    await chooseWelcomeProject(page, "Open folder");
    await expect(page.getByRole("menu")).toHaveCount(0);
    const dialog = page.getByRole("dialog", { name: "Open folder" });
    await dialog.getByRole("button", { name: "Type a path", exact: true }).click();
    const path = dialog.getByRole("textbox", { name: "Folder path", exact: true });
    await path.fill(folder);
    await path.press("Enter");
    await dialog.getByRole("button", { name: "Open " + basename(folder), exact: true }).click();
    await expect(setup(page)).toHaveCount(0);
    await expect(page.getByRole("textbox", { name: /Message / })).toHaveValue(
      "Explain this project",
    );
    await expect(page.getByRole("log")).toHaveText("");
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test("a guest returning to the old first step gets the welcome prompt", async ({ page }) => {
  await page.route("**/api/**", (route) =>
    route.fulfill({ status: 401, json: { message: "Authentication required" } }),
  );
  await page.addInitScript(() =>
    localStorage.setItem("concors.setup.v1", JSON.stringify({ status: "open", step: 0 })),
  );
  await page.goto("/");
  await step(page, "What should we work on today?");
  await expect(setup(page).getByRole("button", { name: "New project" })).toBeEnabled();
  await expect(setup(page)).not.toContainText("Sign in to continue");
  await chooseWelcomeProject(page, "New project");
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
  await chooseWelcomeProject(page, "Clone repository");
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

    // 3. Projects: recent folders only get added on explicit selection.
    await step(page, "Add your first project");
    const suggestion = setup(page).getByRole("checkbox", { name: new RegExp(project) });
    await expect(suggestion).not.toBeChecked();
    await expect(primary(page)).toHaveText("Continue");
    await suggestion.check();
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
    // The machine tab keeps its interactive demo.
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
  const preview = setup(page).getByRole("figure", { name: "Bot preview" });
  await expect(preview).toContainText("scout");
  await expect(preview.locator('[data-bot-character="scout"]')).toHaveCount(2);
  await setup(page).getByRole("tab", { name: "Channels" }).click();
  await expect(setup(page).getByRole("textbox", { name: "First request" })).toHaveCount(0);
  await expect(setup(page)).toContainText("Channel creation isn’t available");
  await expect(primary(page)).toHaveText("Finish");
  await page.screenshot({ path: testInfo.outputPath("5-channels.png") });
  await setup(page).getByRole("tab", { name: "Bots" }).click();
  await setup(page).getByRole("button", { name: "Review follow-up" }).click();
  await expect(preview).toContainText("reviewer");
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
    await step(page, "What should we work on today?");
    await setup(page).getByRole("button", { name: "Skip setup" }).click();
    await expect(setup(page)).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole("navigation", { name: "Primary" })).toBeVisible();
    await expect(setup(page)).toHaveCount(0);

    const start = page
      .locator('[data-slot="empty-state"]')
      .filter({ hasText: "What should we work on today?" });
    await expect(start.getByRole("heading", { level: 2 })).toBeVisible();
    await expect(start.getByRole("textbox", { name: "First message" })).toBeEditable();
    await expect(start.getByRole("button", { name: "Open folder" })).toHaveCount(0);
    await start.getByRole("button", { name: "New project", exact: true }).click();
    for (const name of ["Open folder", "Clone repository", "New project"]) {
      await expect(page.getByRole("menuitem", { name, exact: true })).toBeEnabled();
    }
    await page.getByRole("menuitem", { name: "Clone repository" }).click();
    await expect(page.getByRole("dialog", { name: "Clone repository" })).toBeVisible();
    await page.keyboard.press("Escape");
    await start.getByRole("button", { name: "Set up Concors" }).click();
    await step(page, "Where should your agents run?");
    await setup(page).getByRole("button", { name: "Skip setup" }).click();
    await page.getByRole("button", { name: /^Account:/ }).click();
    await page.getByRole("menuitem", { name: "Set up Concors" }).click();
    await step(page, "What should we work on today?");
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
  await step(page, "What should we work on today?");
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
    await step(page, "What should we work on today?");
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

test("the Channels tab opens a new channel in the selected team", async ({ page }, testInfo) => {
  await signedIn(page, undefined, undefined, { freshSetup: true, teamPilot: true });
  await page.addInitScript(() => localStorage.setItem("concors:workspace:e2e-user", "studio"));
  await page.route("**/api/v1/team/studio", (route) =>
    route.fulfill({
      json: {
        members: [{ id: "e2e-user", name: "Morgan" }],
        rooms: [],
        bots: [],
        tasks: [],
        pulls: [],
        artifacts: [],
      },
    }),
  );
  await page.route("**/api/v1/team/", (route) =>
    route.fulfill({
      json: {
        teams: [{ id: "studio", name: "Studio", owner: "e2e-user" }],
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
  const people = setup(page).getByRole("list", { name: "Channel setup" });
  await expect(people.getByRole("listitem")).toHaveCount(3);
  await expect(people).toContainText("Invite teammates");
  await expect(setup(page).getByRole("textbox", { name: "First request" })).toHaveCount(0);
  await expect(primary(page)).toHaveText("Create channel");
  await expect(setup(page).locator('[data-bot-character="reviewer"] > *').first()).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("5-channels-team.png") });
  await primary(page).click();
  await expect(setup(page)).toHaveCount(0);
  await expect(page.getByLabel("Channel name")).toBeVisible();
  await expect(page.getByRole("button", { name: "Public", exact: true })).toBeVisible();
});

test("Explore resumes a skipped guided step after reload and clears it on completion", async ({
  page,
}) => {
  await signedIn(page, undefined, undefined, { freshSetup: true });
  await page.goto("/");
  await guidedSetup(page);
  await setup(page)
    .getByRole("radio", { name: /This computer/ })
    .click();
  await primary(page).click();
  await step(page, "Your agents");
  await setup(page).getByRole("button", { name: "Skip setup" }).click();
  await page.reload();
  const explore = page.getByRole("button", { name: "Explore Concors" });
  await explore.click();
  const resume = page.getByRole("menuitem", { name: /Resume setup/ });
  await expect(resume).toContainText("1 of 5 complete");
  await resume.click();
  await step(page, "Your agents");
  await primary(page).click();
  await step(page, "Add your first project");
  await primary(page).click();
  await step(page, "Take your agents with you");
  await primary(page).click();
  await step(page, "Start from a chat");
  await setup(page).getByRole("tab", { name: "Channels" }).click();
  await expect(primary(page)).toHaveText("Finish");
  await primary(page).click();
  await explore.click();
  await expect(page.getByRole("menuitem", { name: "Machines" })).toBeVisible();
  await expect(resume).toHaveCount(0);
});
