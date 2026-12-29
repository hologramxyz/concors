// A reload of the phone app must go straight from loading to the open chat. "Open a project" is
// what someone with no project sees, so showing it while a project is on its way reads as the
// project being gone.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FrameLocator } from "@playwright/test";
import { test, expect, signedIn } from "../../../e2e/signed-in.ts";
import { chooseProvider } from "../../../e2e/support/agents.ts";
import { managedHost } from "../../../e2e/support/managed-host.ts";
import { seedProject } from "../../../e2e/support/projects.ts";

const runs = Number(process.env["CONCORS_RELOADS"] ?? 5);
const video = process.env["CONCORS_RELOAD_VIDEO"];
const phoneContext = {
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  colorScheme: "light" as const,
  ...(video ? { recordVideo: { dir: video, size: { width: 390, height: 844 } } } : {}),
};

/** Reads the screen's headings as fast as it can until `done`, so a brief one is not missed. */
async function headingsUntil(ui: FrameLocator, done: () => Promise<boolean>) {
  const seen = new Set<string>();
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    const titles = await ui
      .locator("h1:visible")
      .allTextContents()
      .catch(() => []);
    for (const title of titles) seen.add(title);
    if (await done().catch(() => false)) return seen;
  }
  throw new Error(`The screen did not settle; saw ${[...seen].join(", ")}`);
}

test("opening or reloading never shows Open a project while the project is on its way", async ({
  page: desktop,
  browser,
}) => {
  test.setTimeout(600_000);
  const directory = await mkdtemp(join(tmpdir(), "concors-phone-reload-"));
  const context = await browser.newContext(phoneContext);
  try {
    await signedIn(desktop);
    await managedHost(desktop);
    await desktop.goto("/");
    await seedProject(desktop, "Phone reload", directory, {
      url: "ws://127.0.0.1:7430/ws",
      initialPane: "default",
    });
    await chooseProvider(desktop);
    await desktop.getByRole("textbox", { name: "Message Codex" }).fill("question");
    await desktop.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(desktop.locator("[data-pending-input]:visible")).toBeVisible();

    const phone = await context.newPage();
    await signedIn(phone);
    await managedHost(phone);
    await phone.goto("http://localhost:8088/?view=workspaces");
    const ui = phone.frameLocator('iframe[title="Concors project"]');
    const chat = ui.locator('[aria-label="Chat timeline"]:visible');
    // The first open after sign-in has no remembered machine, and is still not an empty phone.
    const first = await headingsUntil(ui, async () => (await chat.count()) > 0);
    expect([...first]).not.toContain("Open a project");
    await expect(chat).toContainText("question", { timeout: 60_000 });
    let flashed = 0;
    for (let run = 0; run < runs; run++) {
      await phone.reload();
      const seen = await headingsUntil(ui, async () => (await chat.count()) > 0);
      await expect(chat).toContainText("question", { timeout: 60_000 });
      if (seen.has("Open a project")) flashed++;
    }
    console.warn(`OPEN_A_PROJECT_FLASHES ${flashed}/${runs}`);
    expect(flashed).toBe(0);
  } finally {
    await context.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test("a phone with no project still shows Open a project after a reload", async ({
  // The page fixture clears the projects earlier specs left on the machine.
  page: desktop,
  browser,
}) => {
  const context = await browser.newContext(phoneContext);
  try {
    await desktop.close();
    const phone = await context.newPage();
    await signedIn(phone);
    await managedHost(phone);
    await phone.goto("http://localhost:8088/?view=workspaces");
    const ui = phone.frameLocator('iframe[title="Concors project"]');
    const empty = ui.getByRole("heading", { name: "Open a project", exact: true });
    await expect(empty).toBeVisible({ timeout: 60_000 });
    await expect(ui.getByRole("button", { name: "Open folder" })).toBeVisible({ timeout: 60_000 });
    await phone.reload();
    await expect(ui.getByRole("button", { name: "Open folder" })).toBeVisible({ timeout: 60_000 });
    await expect(empty).toBeVisible();
    await expect(ui.locator('[aria-label="Chat timeline"]')).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("a phone whose only machine is offline says so, and opens it once it is back", async ({
  page: desktop,
  browser,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-phone-offline-"));
  const shots = process.env["CONCORS_OFFLINE_SHOTS"];
  try {
    await signedIn(desktop);
    await managedHost(desktop);
    await desktop.goto("/");
    await seedProject(desktop, "Phone offline", directory, {
      url: "ws://127.0.0.1:7430/ws",
      initialPane: "default",
    });
    await desktop.close();
    for (const colorScheme of ["light", "dark"] as const) {
      const context = await browser.newContext({ ...phoneContext, colorScheme });
      try {
        const phone = await context.newPage();
        await signedIn(phone);
        const machine = await managedHost(phone);
        machine.setAvailability("offline");
        await phone.goto("http://localhost:8088/?view=workspaces");
        const ui = phone.frameLocator('iframe[title="Concors project"]');
        const notice = ui.getByRole("heading", { name: "Second machine is offline", exact: true });
        await expect(notice).toBeVisible({ timeout: 60_000 });
        await expect(ui.getByRole("heading", { name: "Open a project" })).toHaveCount(0);
        await expect(
          ui.getByText("Turn it on and check its connection. It opens here once it is back."),
        ).toBeVisible();
        await expect(ui.getByRole("button", { name: "Manage machines" })).toBeVisible();
        if (shots) await phone.screenshot({ path: join(shots, `offline-${colorScheme}.png`) });
        // Still offline: the notice stays, and the tap is answered.
        await ui.getByRole("button", { name: "Check again" }).click();
        await expect(ui.getByRole("button", { name: "Checking…" })).toBeDisabled();
        await expect(ui.getByRole("button", { name: "Check again" })).toBeEnabled();
        await expect(notice).toBeVisible();
        machine.setAvailability("connectable");
        // Light taps Check again; dark leaves the phone alone, which must notice by itself.
        if (colorScheme === "light") await ui.getByRole("button", { name: "Check again" }).click();
        await expect(ui.getByRole("button", { name: "Phone offline" }).first()).toBeVisible({
          timeout: 60_000,
        });
        await expect(notice).toHaveCount(0);
      } finally {
        await context.close();
      }
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("a phone says its only machine is starting up, or that none of several is online", async ({
  browser,
}) => {
  const shots = process.env["CONCORS_OFFLINE_SHOTS"];
  const context = await browser.newContext(phoneContext);
  try {
    const phone = await context.newPage();
    await signedIn(phone);
    const machine = await managedHost(phone);
    machine.setAvailability("provisioning");
    await phone.goto("http://localhost:8088/?view=workspaces");
    const ui = phone.frameLocator('iframe[title="Concors project"]');
    await expect(
      ui.getByRole("heading", { name: "Second machine is starting up", exact: true }),
    ).toBeVisible({ timeout: 60_000 });
    await expect(ui.getByText("It opens here once it is ready.")).toBeVisible();
    await expect(ui.getByRole("heading", { name: "Open a project" })).toHaveCount(0);
    if (shots) await phone.screenshot({ path: join(shots, "starting.png") });
  } finally {
    await context.close();
  }
  const several = await browser.newContext(phoneContext);
  try {
    const phone = await several.newPage();
    await signedIn(phone);
    const machine = await managedHost(phone, true);
    machine.setAvailability("offline");
    await phone.goto("http://localhost:8088/?view=workspaces");
    const ui = phone.frameLocator('iframe[title="Concors project"]');
    await expect(
      ui.getByRole("heading", { name: "No machine is online", exact: true }),
    ).toBeVisible({ timeout: 60_000 });
    await expect(
      ui.getByText("Turn one on and check its connection. It opens here once it is back."),
    ).toBeVisible();
    await expect(ui.getByRole("heading", { name: "Open a project" })).toHaveCount(0);
    if (shots) await phone.screenshot({ path: join(shots, "several.png") });
  } finally {
    await several.close();
  }
});

test("a link to a machine that is off says so, offers one that is on, and opens it once it is back", async ({
  page: desktop,
  browser,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-phone-linked-"));
  const shots = process.env["CONCORS_OFFLINE_SHOTS"];
  const banner = "This machine is offline.";
  try {
    await signedIn(desktop);
    await managedHost(desktop);
    await desktop.goto("/");
    await seedProject(desktop, "Phone linked", directory, {
      url: "ws://127.0.0.1:7430/ws",
      initialPane: "default",
    });
    await desktop.close();
    for (const colorScheme of ["light", "dark"] as const) {
      // Another machine is online: the link is not followed to it, and it is one tap away.
      const several = await browser.newContext({ ...phoneContext, colorScheme });
      try {
        const phone = await several.newPage();
        await signedIn(phone);
        const machine = await managedHost(phone, true);
        await phone.goto("http://localhost:8088/session?machineId=offline");
        const ui = phone.frameLocator('iframe[title="Concors project"]');
        const notice = ui.getByRole("heading", { name: "Offline machine is offline", exact: true });
        await expect(notice).toBeVisible({ timeout: 60_000 });
        await expect(ui.getByRole("heading", { name: "Open a project" })).toHaveCount(0);
        await expect(ui.getByText(banner)).toHaveCount(0);
        await expect(ui.getByRole("button", { name: "Check again" })).toBeVisible();
        if (shots) await phone.screenshot({ path: join(shots, `linked-${colorScheme}.png`) });
        // A long name is cut short, and both buttons stay on screen.
        const long = "Second machine with a very long name for the studio render farm";
        machine.setListing({ name: long });
        await ui.getByRole("button", { name: "Check again" }).click();
        const open = ui.getByRole("button", { name: `Open ${long}` });
        await expect(open).toBeVisible();
        await expect(open).toBeInViewport({ ratio: 1 });
        await expect(ui.getByRole("button", { name: "Check again" })).toBeInViewport({ ratio: 1 });
        if (shots) await phone.screenshot({ path: join(shots, `linked-long-${colorScheme}.png`) });
        // Two others online: neither is picked for the person, who chooses in Settings.
        machine.setListing({ name: "Second machine", twin: true });
        await ui.getByRole("button", { name: "Check again" }).click();
        await expect(ui.getByRole("button", { name: "Choose a machine" })).toBeVisible();
        await expect(ui.getByRole("button", { name: "Open Second machine" })).toHaveCount(0);
        await expect(ui.getByRole("button", { name: "Check again" })).toBeVisible();
        if (shots)
          await phone.screenshot({ path: join(shots, `linked-several-${colorScheme}.png`) });
        machine.setListing({ twin: false });
        await ui.getByRole("button", { name: "Check again" }).click();
        await ui.getByRole("button", { name: "Open Second machine" }).click();
        await expect(ui.getByRole("button", { name: "Phone linked" }).first()).toBeVisible({
          timeout: 60_000,
        });
        await expect(notice).toHaveCount(0);
        await expect(ui.getByText(banner)).toHaveCount(0);
      } finally {
        await several.close();
      }
      // The linked machine comes back by itself: it opens, with no offline banner left over it.
      const only = await browser.newContext({ ...phoneContext, colorScheme });
      try {
        const phone = await only.newPage();
        await signedIn(phone);
        const machine = await managedHost(phone);
        machine.setAvailability("offline");
        await phone.goto("http://localhost:8088/session?machineId=second-machine");
        const ui = phone.frameLocator('iframe[title="Concors project"]');
        const notice = ui.getByRole("heading", { name: "Second machine is offline", exact: true });
        await expect(notice).toBeVisible({ timeout: 60_000 });
        await expect(ui.getByText(banner)).toHaveCount(0);
        machine.setAvailability("connectable");
        await expect(ui.getByRole("button", { name: "Phone linked" }).first()).toBeVisible({
          timeout: 60_000,
        });
        await expect(notice).toHaveCount(0);
        await expect(ui.getByText(banner)).toHaveCount(0);
      } finally {
        await only.close();
      }
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("a remembered machine that is off says how to bring it back, and opens once it is back", async ({
  page: desktop,
  browser,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-phone-remembered-"));
  const shots = process.env["CONCORS_OFFLINE_SHOTS"];
  try {
    await signedIn(desktop);
    await managedHost(desktop);
    await desktop.goto("/");
    await seedProject(desktop, "Phone remembered", directory, {
      url: "ws://127.0.0.1:7430/ws",
      initialPane: "default",
    });
    await desktop.close();
    for (const colorScheme of ["light", "dark"] as const) {
      const context = await browser.newContext({ ...phoneContext, colorScheme });
      try {
        const phone = await context.newPage();
        await signedIn(phone);
        const machine = await managedHost(phone);
        const link = "http://localhost:8088/session?machineId=second-machine";
        await phone.goto(link);
        const ui = phone.frameLocator('iframe[title="Concors project"]');
        const project = ui.getByRole("button", { name: "Phone remembered" }).first();
        await expect(project).toBeVisible({ timeout: 60_000 });
        // The phone now remembers the machine. It goes off, and the link is opened again.
        machine.setAvailability("offline");
        await phone.goto(link);
        const notice = ui.getByRole("heading", { name: "Second machine is offline", exact: true });
        await expect(notice).toBeVisible({ timeout: 60_000 });
        await expect(
          ui.getByText("Turn it on and check its connection. It opens here once it is back."),
        ).toBeVisible();
        await expect(ui.getByRole("button", { name: "Check again" })).toBeVisible();
        await expect(ui.getByRole("button", { name: "Manage machines" })).toBeVisible();
        await expect(ui.getByRole("heading", { name: "Can't open this machine" })).toHaveCount(0);
        if (shots) await phone.screenshot({ path: join(shots, `remembered-${colorScheme}.png`) });
        // Light waits for the phone to notice by itself; dark asks.
        machine.setAvailability("connectable");
        if (colorScheme === "dark") await ui.getByRole("button", { name: "Check again" }).click();
        await expect(project).toBeVisible({ timeout: 60_000 });
        await expect(notice).toHaveCount(0);
        await expect(ui.getByText("This machine is offline.")).toHaveCount(0);
        if (shots)
          await phone.screenshot({ path: join(shots, `remembered-back-${colorScheme}.png`) });
      } finally {
        await context.close();
      }
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
