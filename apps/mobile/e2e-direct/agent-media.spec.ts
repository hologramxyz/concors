import { test, expect } from "./fixtures";
import { mobileDesktopSocket } from "../../../e2e/support/mobile-direct-ports.cjs";
import { copyFile, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DaemonConnection, describeDaemonEndpoint } from "@concors/daemon-client";
import type { WorkspaceOperation } from "@concors/protocol";
import { chooseProvider } from "../../../e2e/support/agents.ts";

const fixtures = join(__dirname, "../../../e2e/fixtures");
const report = `<!doctype html><html><body><h1>Launch report</h1>
<button>Show week 2</button><output></output>
<script>document.querySelector("button").onclick = () => { document.querySelector("output").value = " Week 2: 1,284 sign-ups"; };</script>
</body></html>`;

// The phone's project runs under its own policy (scripts/assets.mjs), which the page's frame
// inherits: without a frame rule there, the page an agent made stays blank in the reply.
test("a page an agent made runs in its reply on the phone", async ({ page }) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-mobile-media-"));
  const desktop = new DaemonConnection({
    endpoint: describeDaemonEndpoint(mobileDesktopSocket),
    client: { kind: "desktop", name: "mobile-media-test", version: "0.1.0" },
  });
  const off = desktop.subscribeWorkspace(() => undefined);
  const projectId = crypto.randomUUID(),
    tabId = crypto.randomUUID(),
    paneId = crypto.randomUUID();
  const execute = async (operation: WorkspaceOperation) => {
    const workspace = desktop.workspace;
    if (!workspace) throw new Error("Missing desktop project");
    const result = await desktop.executeWorkspace({
      type: "workspace.command",
      commandId: crypto.randomUUID(),
      epoch: workspace.epoch,
      operation,
    });
    expect(result.outcome.status).toBe("accepted");
  };
  try {
    await writeFile(join(directory, "report.html"), report);
    await writeFile(join(directory, "numbers.html"), "<!doctype html><h1>Numbers</h1>");
    await writeFile(join(directory, "field-kit.zip"), Buffer.from("Field kit archive fixture"));
    await copyFile(join(fixtures, "poster.png"), join(directory, "poster.png"));
    await copyFile(join(fixtures, "clip.webm"), join(directory, "clip.webm"));
    await desktop.connect();
    await expect.poll(() => desktop.workspace).toBeTruthy();
    await execute({ kind: "project.add", projectId, name: "Mobile media", directory });
    await execute({
      kind: "tab.create",
      projectId,
      tabId,
      paneId,
      expectedVersion: 0,
      name: "Tab 1",
      profile: "chat",
    });
    await page.goto("/?view=workspaces");
    await page.getByRole("button", { name: "Connect to desktop", exact: true }).click();
    const ui = page.frameLocator('iframe[title="Concors project"]');
    await chooseProvider(ui);
    const composer = ui.getByRole("textbox", { name: "Message Codex" });
    await expect(composer).toBeEnabled();
    await composer.fill("media-reply");
    await ui.getByRole("button", { name: "Send message", exact: true }).click();
    const log = ui.getByRole("log");
    const frame = log
      .frameLocator('iframe[title="Launch report"]')
      .frameLocator('iframe[title="Interactive demo"]');
    await expect(frame.getByRole("heading", { name: "Launch report" })).toBeVisible();
    // The reply ends below the page, and a frame off the screen never settles for a press.
    const card = log.locator('iframe[title="Launch report"]');
    // Scrolled by hand, as a person would: the timeline otherwise keeps to its newest message.
    await log.hover({ position: { x: 8, y: 8 } });
    await page.mouse.wheel(0, -4000);
    await card.evaluate((node) => node.scrollIntoView({ block: "center" }));
    await expect(card).toBeInViewport({ ratio: 0.9 });
    await page.screenshot({ path: test.info().outputPath("mobile-agent-page.png") });
    await frame.getByRole("button", { name: "Show week 2" }).click({ timeout: 8000 });
    await expect(frame.getByText("Week 2: 1,284 sign-ups")).toBeVisible();
    await expect(log.getByRole("button", { name: "Open Launch poster" })).toBeVisible();
    await expect(log.locator('video[aria-label="clip.webm"]')).toHaveJSProperty("controls", true);
    await page.screenshot({ path: test.info().outputPath("mobile-agent-media.png") });
  } finally {
    off();
    desktop.disconnect();
    await rm(directory, { recursive: true, force: true });
  }
});
