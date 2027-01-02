import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect, signedIn } from "../../../e2e/signed-in.ts";
import { managedHost } from "../../../e2e/support/managed-host.ts";
import { seedProject } from "../../../e2e/support/projects.ts";
import { restartableDaemon } from "../../../e2e/support/restartable-daemon.ts";

test("an open phone terminal works again by itself after its machine restarts", async ({
  page: desktop,
  browser,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-phone-terminal-"));
  const daemon = await restartableDaemon(directory);
  const phone = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  try {
    await signedIn(desktop);
    await managedHost(desktop);
    await daemon.serve(desktop);
    await desktop.goto("/");
    await seedProject(desktop, "Phone terminal", directory, { url: daemon.url });
    await expect(desktop.locator(".concors-terminal")).toBeVisible();
    // Only the phone may restore the terminal, or this would pass on the desktop's work.
    await desktop.close();

    await signedIn(phone);
    await managedHost(phone);
    await daemon.serve(phone);
    await phone.goto("http://localhost:8088/?view=workspaces");
    const terminal = phone
      .frameLocator('iframe[title="Concors project"]')
      .getByLabel("Terminal output", { exact: true });
    await expect(terminal).toHaveAttribute("aria-busy", "false", { timeout: 30_000 });

    await daemon.stop();
    await expect(terminal).toHaveAttribute("aria-busy", "true");
    await daemon.start();
    await expect(terminal).toHaveAttribute("aria-busy", "false", { timeout: 30_000 });
    await terminal.tap();
    await phone.keyboard.type("echo restored-$((40+2))");
    await phone.keyboard.press("Enter");
    await expect(terminal).toContainText("restored-42");
  } finally {
    await phone.close();
    await daemon.stop();
    await rm(directory, { recursive: true, force: true });
  }
});
