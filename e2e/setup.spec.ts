import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { test, signedIn } from "./signed-in.ts";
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

async function chooseWelcomeProject(page: Page, name: string) {
  await setup(page).getByRole("button", { name: "New project", exact: true }).click();
  await page.getByRole("menuitem", { name, exact: true }).click();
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
    await expect(start.getByRole("button", { name: "Set up Concors" })).toHaveCount(0);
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

test("a device left part-way through the removed five steps opens the app, with nothing to resume", async ({
  page,
}) => {
  await signedIn(page, undefined, undefined, { freshSetup: true });
  await page.addInitScript(() =>
    localStorage.setItem(
      "concors.setup.v1",
      JSON.stringify({ status: "open", step: 2, flow: "guided", where: "local" }),
    ),
  );
  await page.goto("/");
  await expect(page.getByRole("textbox", { name: "First message" })).toBeEditable();
  await expect(setup(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Explore Concors" }).click();
  await expect(page.getByRole("menuitem", { name: "Machines" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /Resume setup/ })).toHaveCount(0);
});

test("Explore Concors is a card held open after first run, and its row again once closed", async ({
  page,
}, testInfo) => {
  await signedIn(page, undefined, undefined, { freshSetup: true });
  await page.goto("/");
  await setup(page).getByRole("button", { name: "Skip setup" }).click();
  const card = page.getByRole("region", { name: "Explore Concors" });
  const row = page.getByRole("button", { name: "Explore Concors" });
  await expect(card.getByRole("button", { name: "Add a bot" })).toBeVisible();
  await expect(card.getByRole("button", { name: "Machines" })).toBeVisible();
  await expect(card.getByRole("button", { name: "Concors for iPhone" })).toBeVisible();
  await expect(row).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("card.png"), animations: "disabled" });

  // It is still there on the next launch, until the person closes it.
  await page.reload();
  await expect(card).toBeVisible();
  await card.getByRole("button", { name: "Dismiss" }).click();
  await expect(card).toHaveCount(0);
  await row.click();
  await expect(page.getByRole("menuitem", { name: "Machines" })).toBeVisible();
  await page.keyboard.press("Escape");

  await page.reload();
  await expect(row).toBeVisible();
  await expect(card).toHaveCount(0);
});

test("a device that finished setup before the card keeps the Explore Concors row", async ({
  page,
}) => {
  await signedIn(page);
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Explore Concors" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Explore Concors" })).toHaveCount(0);
});
