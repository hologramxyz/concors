import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Browser, Page } from "@playwright/test";
import { test, expect, signedIn } from "../../../e2e/signed-in.ts";
import { managedHost } from "../../../e2e/support/managed-host.ts";
import { seedProject } from "../../../e2e/support/projects.ts";

/** A phone with a project's terminal open on a machine the test can take away. */
async function openTerminal(desktop: Page, browser: Browser, name: string, directory: string) {
  await signedIn(desktop);
  await managedHost(desktop);
  await desktop.goto("/");
  await seedProject(desktop, name, directory, { url: "ws://127.0.0.1:7430/ws" });
  await expect(desktop.locator(".concors-terminal")).toBeVisible();
  const phone = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  await phone.clock.install();
  await signedIn(phone);
  const host = await managedHost(phone);
  await phone.goto("http://localhost:8088/?view=workspaces");
  const ui = phone.frameLocator('iframe[title="Concors project"]');
  const terminal = ui.getByLabel("Terminal output", { exact: true });
  await expect(terminal).toHaveAttribute("aria-busy", "false", { timeout: 30_000 });
  return { phone, host, ui, terminal };
}

test("the phone says once that its machine is away, then that it is out of reach", async ({
  page: desktop,
  browser,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-phone-away-"));
  const { phone, host, ui, terminal } = await openTerminal(
    desktop,
    browser,
    "Phone away",
    directory,
  );
  try {
    await host.setReachable(false);
    const line = ui.locator(".mobile-notice");
    await expect(line).toHaveCount(1);
    await expect(line).toContainText("Reconnecting to Second machine…");
    // Attempts fail meanwhile, and none of them adds a word to it. Nor does the terminal.
    const first = host.attemptCount();
    await expect.poll(host.attemptCount, { timeout: 30_000 }).toBeGreaterThan(first + 1);
    await expect(line).toHaveCount(1);
    await expect(line).toContainText("Reconnecting to Second machine…");
    await expect(ui.getByText(/^Reconnecting/)).toHaveCount(1);
    await expect(ui.getByRole("alert")).toHaveCount(0);

    await phone.clock.fastForward(60_000);
    await expect(line).toContainText("Can't reach Second machine. Concors keeps retrying.");
    await expect(line).toHaveCount(1);
    await expect(ui.getByText(/^Reconnecting/)).toHaveCount(0);
    await expect(terminal).toBeVisible();

    const before = host.attemptCount();
    await line.getByRole("button", { name: "Retry now" }).tap();
    await expect(line.getByRole("button", { name: "Retrying…" })).toBeVisible();
    await expect.poll(host.attemptCount).toBeGreaterThan(before);
    await expect(line.getByRole("button", { name: "Retry now" })).toBeVisible();

    await host.setReachable(true);
    await expect(line).toHaveCount(0, { timeout: 30_000 });
    await expect(terminal).toHaveAttribute("aria-busy", "false");
  } finally {
    await phone.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test("access taken away from an open project keeps its own words", async ({
  page: desktop,
  browser,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-phone-revoked-"));
  const { phone, host, ui } = await openTerminal(desktop, browser, "Phone revoked", directory);
  try {
    await phone.route("**/machines/second-machine/token", (route) =>
      route.request().method() === "OPTIONS"
        ? route.fallback()
        : route.fulfill({ status: 401, json: { error: "unauthorized" } }),
    );
    await host.setReachable(false);
    const line = ui.locator(".mobile-notice");
    await expect(line).toContainText("Access revoked", { timeout: 30_000 });
    await expect(line).toHaveCount(1);
    await expect(line.getByRole("button", { name: "What's wrong?" })).toHaveCount(0);
  } finally {
    await phone.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test("a terminal restoring its own session says so while its machine is connected", async ({
  page: desktop,
  browser,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-phone-terminal-restore-"));
  const { phone, host, ui } = await openTerminal(desktop, browser, "Phone restore", directory);
  try {
    // The machine is there, but has lost the session and is still on its way to starting it again.
    const lost = (session: object) => ({ ...session, status: "interrupted" });
    host.rewrite((message) => {
      if (message["type"] === "terminal.snapshot" || message["type"] === "terminal.state")
        return { ...message, session: lost(message["session"] as object) };
      const outcome = message["outcome"] as { status: string; sessions?: object[] } | undefined;
      if (message["type"] !== "terminal.result" || !outcome) return message;
      return outcome.sessions
        ? { ...message, outcome: { ...outcome, sessions: outcome.sessions.map(lost) } }
        : { ...message, requestId: crypto.randomUUID() };
    });
    await host.dropSockets();
    await expect(ui.getByRole("status").filter({ hasText: /^Reconnecting…$/ })).toBeVisible({
      timeout: 30_000,
    });
    await expect(ui.locator(".mobile-notice")).toHaveCount(0);
  } finally {
    await phone.close();
    await rm(directory, { recursive: true, force: true });
  }
});
