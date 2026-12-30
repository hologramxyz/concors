import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect, signedIn } from "../../../e2e/signed-in.ts";
import { chooseProvider } from "../../../e2e/support/agents.ts";
import { managedHost } from "../../../e2e/support/managed-host.ts";
import { seedProject } from "../../../e2e/support/projects.ts";

test("a phone chat and its draft stay on screen while the machine reconnects", async ({
  page: desktop,
  browser,
}, info) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-phone-reconnect-"));
  const phone = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    colorScheme: "light",
  });
  try {
    await signedIn(desktop);
    await managedHost(desktop);
    await desktop.goto("/");
    await seedProject(desktop, "Phone reconnect", directory, {
      url: "ws://127.0.0.1:7430/ws",
      initialPane: "default",
    });
    await chooseProvider(desktop);
    await desktop.getByRole("textbox", { name: "Message Codex" }).fill("question");
    await desktop.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(desktop.locator("[data-pending-input]:visible")).toBeVisible();

    await signedIn(phone);
    const host = await managedHost(phone);
    await phone.goto("http://localhost:8088/?view=workspaces");
    const ui = phone.frameLocator('iframe[title="Concors project"]');
    const timeline = ui.locator('[aria-label="Chat timeline"]:visible');
    const composer = ui.locator("[data-agent-composer]:visible");
    await expect(timeline).toContainText("question", { timeout: 30_000 });
    await expect(ui.locator("[data-pending-input]:visible")).toContainText("Which color?");
    await composer.fill("half a thought");

    // Every repaint from here on must still show the sent message and the reply box.
    await ui.locator("body").evaluate(() => {
      const state = { blank: 0, unexplained: 0 };
      (window as unknown as { __reconnect: typeof state }).__reconnect = state;
      const look = () => {
        const log = document.querySelector('[aria-label="Chat timeline"]');
        const reply = document.querySelector("[data-agent-composer]");
        if (!log?.textContent?.includes("question") || !reply) state.blank++;
        // The draft covers the placeholder, so the wait has to be said beside it, in every frame.
        const waiting = reply?.getAttribute("placeholder") === "Reconnecting…";
        const said = [...(reply?.closest("form")?.querySelectorAll('[role="status"]') ?? [])].some(
          (status) => status.textContent === "Reconnecting…",
        );
        if (waiting && !said) state.unexplained++;
        requestAnimationFrame(look);
      };
      look();
    });
    // The reply box itself must come through, not one like it: a new one has no keyboard.
    await composer.focus();
    await composer.evaluate((node) => ((node as unknown as { kept: boolean }).kept = true));
    // Check all controls during the same outage, regardless of how long the assertions take.
    const resume = Promise.withResolvers<undefined>();
    await host.dropSockets(resume.promise);
    try {
      // Said in the reply box, which stays writable: only sending waits.
      await expect(composer).toHaveAttribute("placeholder", "Reconnecting…");
      await expect(composer).toBeEnabled();
      await expect(ui.getByRole("status").filter({ hasText: /^Reconnecting…$/ })).toBeVisible();
      await expect(ui.locator('form[data-expanded] button[type="submit"]:visible')).toBeDisabled();
      await phone.screenshot({ path: info.outputPath("reconnecting.png") });
    } finally {
      resume.resolve(undefined);
    }
    await expect(composer).not.toHaveAttribute("placeholder", "Reconnecting…", { timeout: 30_000 });
    const seen = await ui
      .locator("body")
      .evaluate(
        () =>
          (window as unknown as { __reconnect: { blank: number; unexplained: number } })
            .__reconnect,
      );
    expect(seen).toEqual({ blank: 0, unexplained: 0 });
    await expect(composer).toHaveValue("half a thought");
    expect(
      await composer.evaluate(
        (node) => (node as unknown as { kept?: boolean }).kept && node === document.activeElement,
      ),
    ).toBe(true);
    await expect(timeline).toContainText("question");
  } finally {
    await phone.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test("one lost reply does not cost the phone its machine", async ({ page: desktop, browser }) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-phone-lost-reply-"));
  const phone = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  try {
    await signedIn(desktop);
    await managedHost(desktop);
    await desktop.goto("/");
    await seedProject(desktop, "Phone lost reply", directory, {
      url: "ws://127.0.0.1:7430/ws",
      initialPane: "default",
    });
    await chooseProvider(desktop);
    await desktop.getByRole("textbox", { name: "Message Codex" }).fill("question");
    await desktop.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(desktop.locator("[data-pending-input]:visible")).toBeVisible();

    await signedIn(phone);
    const host = await managedHost(phone);
    await phone.goto("http://localhost:8088/?view=workspaces");
    const ui = phone.frameLocator('iframe[title="Concors project"]');
    const composer = ui.locator("[data-agent-composer]:visible");
    await expect(ui.locator("[data-pending-input]:visible")).toContainText("Which color?", {
      timeout: 30_000,
    });
    await composer.fill("half a thought");
    const send = ui.locator('form[data-expanded] button[type="submit"]:visible');
    await expect(send).toBeEnabled();

    // The socket stays up and keeps answering everything else, as after a patch of bad signal.
    host.lose("resource.result");
    await expect.poll(host.lostCount, { timeout: 30_000 }).toBeGreaterThan(0);
    host.lose(undefined);
    // Longer than the app waits for that reply before giving up on it.
    await phone.waitForTimeout(12_000);
    await expect(composer).not.toHaveAttribute("placeholder", "Reconnecting…");
    await expect(send).toBeEnabled();
    await expect(composer).toHaveValue("half a thought");
  } finally {
    await phone.close();
    await rm(directory, { recursive: true, force: true });
  }
});
