import { chooseProvider } from "./support/agents.ts";
import { managedHost } from "./support/managed-host.ts";
import { seedProject } from "./support/projects.ts";
import { test, expect, signedIn } from "./signed-in.ts";

test("an empty computer stays available in Add project and Resources", async ({ page }) => {
  await signedIn(page);
  await managedHost(page);
  await page.goto("/");
  await seedProject(page, "Remote only", process.cwd(), { url: "ws://127.0.0.1:7430/ws" });
  const projects = page.getByRole("region", { name: "Projects", exact: true });
  const local = projects.getByRole("button", { name: "This computer", exact: true });
  await expect(local).toHaveCount(0);
  await expect(projects.getByText("No projects yet")).toHaveCount(0);
  await projects.getByRole("button", { name: "Open project menu" }).click();
  await page.getByRole("menuitem", { name: "This computer", exact: true }).click();
  await expect(page.getByRole("menuitem", { name: "Open folder" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /^Workspace: / }).click();
  await page.getByRole("menuitem", { name: "Resources", exact: true }).click();
  await expect(local).toBeVisible();
});

test("project tree distinguishes section, machine, project, chat and metadata", async ({
  page,
}, info) => {
  await signedIn(page);
  await managedHost(page);
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  await seedProject(page, "Local studio", process.cwd());
  await seedProject(page, "Remote studio", process.cwd(), { url: "ws://127.0.0.1:7430/ws" });
  await page.getByRole("button", { name: "New tab", exact: true }).click();
  await chooseProvider(page);
  await expect(page.getByRole("textbox", { name: "Message Codex" })).toBeEnabled();

  const projects = page.getByRole("region", { name: "Projects", exact: true });
  const header = projects.getByRole("button", { name: "Projects", exact: true });
  const machine = projects.getByRole("button", { name: "Second machine", exact: true });
  const project = projects.getByText("Remote studio", { exact: true }).first();
  const chat = projects
    .getByRole("list", { name: "Remote studio tabs" })
    .locator("button[data-agent-id]")
    .first();
  await expect(header).toHaveCSS("font-size", "12px");
  await expect(header).toHaveCSS("font-weight", "600");
  for (const label of [machine, project]) {
    await expect(label).toHaveCSS("font-size", "14px");
    await expect(label).toHaveCSS("font-weight", "500");
  }
  await expect(chat).toHaveCSS("font-size", "14px");
  await expect(chat).toHaveCSS("font-weight", "400");
  const age = projects.locator("[data-tab-row] .tabular-nums").first();
  await expect(age).toHaveCSS("font-size", "12px");
  await expect(age).toHaveCSS("font-weight", "400");
  for (const width of [1360, 560]) {
    await page.setViewportSize({ width, height: 850 });
    await expect
      .poll(async () => {
        const [host, folder, name] = await Promise.all([
          machine.locator("span").first().boundingBox(),
          project.boundingBox(),
          chat.locator(".truncate").first().boundingBox(),
        ]);
        return host && folder && name && [folder.x - host.x, name.x - folder.x];
      })
      .toEqual([16, 0]);
    await expect(projects.evaluate((el) => el.scrollWidth <= el.clientWidth)).resolves.toBe(true);
    await projects.screenshot({
      path: info.outputPath("projects-" + width + ".png"),
      animations: "disabled",
    });
  }
});

test("fold and reorder machine groups independently across reloads", async ({ page }, info) => {
  await signedIn(page);
  await managedHost(page);
  await page.goto("/");
  await seedProject(page, "Local studio", process.cwd());
  await seedProject(page, "Remote studio", process.cwd(), { url: "ws://127.0.0.1:7430/ws" });
  const projects = page.getByRole("region", { name: "Projects", exact: true });
  const button = (name: string) => projects.getByRole("button", { name, exact: true });
  const local = button("This computer");
  const cloud = button("Second machine");
  const remoteProject = projects.getByText("Remote studio", { exact: true }).first();
  const headers = projects.locator("[aria-keyshortcuts='Alt+ArrowUp Alt+ArrowDown']");
  await expect(remoteProject).toBeVisible();
  await button("Collapse Second machine").click();
  await expect(remoteProject).toBeHidden();
  await expect(projects.getByText("Local studio", { exact: true }).first()).toBeVisible();
  await cloud.dragTo(local);
  await expect(headers.first()).toHaveAccessibleName("Second machine");
  await page.reload();
  await expect(button("Expand Second machine")).toHaveAttribute("aria-expanded", "false");
  await expect(headers.first()).toHaveAccessibleName("Second machine");
  await expect(remoteProject).toBeHidden();
  await page.screenshot({ path: info.outputPath("machine-rows.png"), animations: "disabled" });
  await button("Expand Second machine").click();
  await expect(remoteProject).toBeVisible();
  await cloud.press("Alt+ArrowDown");
  await expect(headers.first()).toHaveAccessibleName("This computer");
});

test("projects on both machines stay visible when opening and searching across hosts", async ({
  page,
}) => {
  await signedIn(page);
  await managedHost(page);
  await page.goto("/");
  await seedProject(page, "Local test studio", process.cwd());
  await seedProject(page, "Remote test studio", process.cwd(), { url: "ws://127.0.0.1:7430/ws" });
  const local = page.getByRole("region", { name: "This computer", exact: true });
  const cloud = page.getByRole("region", { name: "Second machine", exact: true });
  await expect(page.getByRole("button", { name: "Workspace: Personal" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Switch machine" })).toHaveCount(0);
  await expect(local).toContainText("Local test studio");
  await expect(cloud).toContainText("Remote test studio");
  await cloud.getByText("Remote test studio", { exact: true }).first().click();
  await expect(
    page.getByRole("heading", { name: "Remote test studio", exact: true }),
  ).toBeVisible();
  await expect(local).toContainText("Local test studio");
  // The button, not the shortcut: Control+K belongs to a terminal that has the focus.
  await page
    .getByRole("navigation", { name: "Primary" })
    .getByRole("button", { name: "Search", exact: true })
    .click();
  const search = page.getByRole("dialog", { name: "Search" });
  await expect(search).toContainText("This computer");
  await expect(search).toContainText("Second machine");
  await search.getByText("Local test studio", { exact: false }).first().click();
  await expect(search).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Local test studio", exact: true })).toBeVisible();
  const create = page.getByRole("button", { name: "Open project menu" });
  await expect(create).toHaveCount(1);
  await create.click();
  await expect(page.getByRole("menuitem", { name: "Second machine" })).toBeVisible();
  await page.keyboard.press("Escape");
  const fold = cloud.getByRole("button", { name: "Collapse Second machine" });
  const machine = fold.locator("[data-machine-icon]");
  const chevron = fold.locator("svg:not([data-machine-icon])");
  await page.mouse.move(800, 200);
  await expect(machine).toBeVisible();
  await expect(chevron).toBeHidden();
  const before = await machine.boundingBox();
  await cloud.getByRole("button", { name: "Second machine", exact: true }).hover();
  await expect(chevron).toBeVisible();
  await expect(machine).toBeHidden();
  await expect.poll(() => chevron.boundingBox()).toEqual(before);
  await page.mouse.move(800, 200);
  await expect(machine).toBeVisible();
  await page.keyboard.press("Tab");
  await fold.focus();
  await expect(chevron).toBeVisible();
  await fold.click();
  await expect(cloud).not.toContainText("Remote test studio");
  await page.reload();
  await expect(local).toContainText("Local test studio");
  await page.getByRole("button", { name: "Expand Second machine" }).click();
  await expect(cloud).toContainText("Remote test studio");
});

test("a background VM stays in Projects when its heartbeat is late", async ({ page }) => {
  await page.clock.install();
  await signedIn(page);
  const vm = await managedHost(page, true);
  await page.goto("/");
  await seedProject(page, "Local work", process.cwd());
  await seedProject(page, "VM work", process.cwd(), { url: "ws://127.0.0.1:7430/ws" });
  const projects = page.getByRole("region", { name: "Projects", exact: true });
  await projects.getByText("Local work", { exact: true }).first().click();
  await expect(page.getByRole("heading", { name: "Local work", exact: true })).toBeVisible();
  const tokens = vm.tokenCount();

  // Rename on the same poll so the assertion cannot pass on the previous machine list.
  const agentSeenAt = new Date(Date.now() - 120_000).toISOString();
  vm.setMachine({ name: "Renamed VM", agentSeenAt });
  await page.clock.fastForward(16_000);
  const cloud = projects.getByRole("region", { name: "Renamed VM", exact: true });
  await expect(cloud).toContainText("VM work");
  await expect(
    projects.getByRole("button", { name: "Offline machine Offline", exact: true }),
  ).toContainText("Offline");
  await expect(cloud).not.toContainText("Offline");
  expect(vm.tokenCount()).toBe(tokens);

  // Refresh again while a network interruption keeps the socket from reconnecting.
  const token = "**/api/v1/machines/second-machine/token";
  await page.route(token, (route) => route.abort());
  const retry = page.waitForRequest(token);
  await vm.dropSockets();
  await retry;
  vm.setMachine({ name: "Reconnecting VM", agentSeenAt });
  await page.clock.fastForward(16_000);
  const reconnecting = projects.getByRole("region", { name: "Reconnecting VM", exact: true });
  await expect(reconnecting).toContainText("VM work");
  await expect(reconnecting).toContainText("Reconnecting…");

  // A connection to the old address must not qualify a replacement with a stale heartbeat.
  vm.setMachine({ name: "Reconnecting VM", hostname: "replacement.example", agentSeenAt });
  await page.clock.fastForward(16_000);
  await expect(
    projects.getByRole("button", { name: "Reconnecting VM Offline", exact: true }),
  ).toContainText("Offline");
  await expect(projects.getByText("VM work", { exact: true })).toHaveCount(0);
});

test("the same project name on two machines keeps tasks and responses separate", async ({
  page,
}, info) => {
  test.setTimeout(90_000);
  await signedIn(page);
  await managedHost(page);
  await page.goto("/");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const project = "Two copies";
  for (const options of [{}, { url: "ws://127.0.0.1:7430/ws" }]) {
    await seedProject(page, project, process.cwd(), options);
    await button("New tab options").click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    await page.getByRole("textbox", { name: "Message Codex" }).fill("question");
    await button("Send message").click();
    await expect(page.locator("[data-pending-input]:visible")).toBeVisible();
  }
  await button("Tasks").click();
  const waiting = page.getByRole("region", { name: "Needs you", exact: true });
  const card = (host: string) =>
    waiting.locator("[data-session-card]").filter({ hasText: project }).filter({ hasText: host });
  await expect(card("This computer")).toContainText("Which color?");
  await expect(card("Second machine")).toContainText("Which color?");
  await page.screenshot({ path: info.outputPath("both-machines.png"), animations: "disabled" });
  await card("This computer").getByRole("button").filter({ hasText: project }).click();
  const dialog = page.getByRole("dialog", { name: "Review Needs you item" });
  await expect(dialog).toContainText("This computer");
  await expect(dialog).toContainText("2 of 2");
  await dialog.evaluate(async (node) => {
    await Promise.all(node.getAnimations().map((animation) => animation.finished));
  });
  const top = (await button("Close review").boundingBox())?.y;
  await button("Previous item").click();
  await expect(dialog).toContainText("Second machine");
  await button("Next item").click();
  await expect(dialog).toContainText("This computer");
  await dialog.getByRole("radio", { name: "Blue Use blue" }).click();
  await page.screenshot({ path: info.outputPath("review-machines.png"), animations: "disabled" });
  await button("Confirm").click();
  await expect(dialog).toContainText("1 of 1");
  await expect(dialog).toContainText("Second machine");
  await expect(dialog.getByRole("radio", { name: "Blue Use blue" })).not.toBeChecked();
  await expect.poll(async () => (await button("Close review").boundingBox())?.y).toBe(top);
  await button("Close review").click();
  // The answered chat finishes and waits as a result; only the other machine still asks.
  await expect(card("This computer")).not.toContainText("Which color?");
  await expect(card("Second machine")).toContainText("Which color?");
  await card("Second machine").getByRole("button").filter({ hasText: project }).click();
  await dialog.getByRole("link").click();
  await expect(page.locator("[data-pending-input]:visible")).toBeVisible();
});

test("Projects shows a cold offline machine without opening a connection", async ({ page }) => {
  await signedIn(page);
  const vm = await managedHost(page);
  vm.setMachine({ agentSeenAt: new Date(Date.now() - 120_000).toISOString() });
  await page.goto("/");
  const tree = page.getByRole("region", { name: "Projects", exact: true });
  await expect(tree.getByRole("button", { name: /^Second machine/ })).toContainText("Offline");
  expect(vm.tokenCount()).toBe(0);
});

test("Projects keeps a background VM through stale heartbeats and reconnects", async ({ page }) => {
  await page.clock.install();
  await signedIn(page);
  const vm = await managedHost(page);
  await page.goto("/");
  await seedProject(page, "Local work", process.cwd());
  await seedProject(page, "VM work", process.cwd(), { url: "ws://127.0.0.1:7430/ws" });
  const tree = page.getByRole("region", { name: "Projects", exact: true });
  const vmRow = tree.getByRole("button", { name: /^Second machine/ });
  await expect(tree.getByText("VM work", { exact: true }).first()).toBeVisible();
  // The foreground host stays mounted even if its last heartbeat is stale.
  await tree.getByText("Local work", { exact: true }).first().click();
  await expect(page.getByRole("heading", { name: "Local work", exact: true })).toBeVisible();
  // Wait for a changed name to prove the stale listing reached the tree.
  const agentSeenAt = new Date(Date.now() - 120_000).toISOString();
  vm.setMachine({ name: "Second machine renamed", agentSeenAt });
  await page.clock.fastForward(16_000);
  await expect(vmRow).toContainText("Second machine renamed");
  await expect(vmRow).not.toContainText("Offline");
  await expect(tree.getByText("VM work", { exact: true }).first()).toBeVisible();

  // Keep the VM unreachable through another discovery poll, then let it recover.
  const before = vm.tokenCount();
  const tokenUrl = "**/api/v1/machines/second-machine/token";
  await page.route(tokenUrl, (route) => route.abort());
  await vm.dropSockets();
  await page.clock.fastForward(16_000);
  await expect(vmRow).toContainText("Reconnecting");
  vm.setMachine({ name: "Second machine reconnecting", agentSeenAt });
  await page.clock.fastForward(16_000);
  await expect(vmRow).toContainText("Second machine reconnecting");
  await expect(tree.getByText("VM work", { exact: true }).first()).toBeVisible();
  await page.unroute(tokenUrl);
  await page.clock.fastForward(16_000);
  await expect.poll(() => vm.tokenCount()).toBeGreaterThan(before);
  await expect(vmRow).not.toContainText("Reconnecting");
  await expect(tree.getByText("VM work", { exact: true }).first()).toBeVisible();

  vm.setMachine({ status: "provisioning", hostname: null });
  await page.clock.fastForward(16_000);
  await expect(vmRow).toContainText("Setting up");
  await expect(tree.getByText("Local work", { exact: true }).first()).toBeVisible();
  await expect(tree.getByText("VM work", { exact: true })).toHaveCount(0);
  vm.setMachine({});
  await page.clock.fastForward(16_000);
  await expect(tree.getByText("VM work", { exact: true }).first()).toBeVisible();
  await expect(vmRow).toHaveCount(1);
  await expect(vmRow).not.toContainText("Offline");
});
