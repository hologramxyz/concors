import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect, signedIn } from "../../../e2e/signed-in.ts";
import { chooseProvider } from "../../../e2e/support/agents.ts";
import { managedHost } from "../../../e2e/support/managed-host.ts";
import { seedProject } from "../../../e2e/support/projects.ts";

// CONCORS_RECORD=1 keeps a video of the phone and holds each state long enough to read.
const record = !!process.env["CONCORS_RECORD"];

test("the phone says what is true of its machine after a reconnect and after a revoke", async ({
  page: desktop,
  browser,
}, info) => {
  test.setTimeout(300_000);
  const directory = await mkdtemp(join(tmpdir(), "concors-phone-machine-status-"));
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    colorScheme: "light",
    ...(record
      ? { recordVideo: { dir: info.outputPath("video"), size: { width: 390, height: 844 } } }
      : {}),
  });
  const open = async () => {
    const phone = await context.newPage();
    await signedIn(phone);
    await managedHost(phone);
    return { phone, ui: phone.frameLocator('iframe[title="Concors project"]') };
  };
  const chat = (ui: Awaited<ReturnType<typeof open>>["ui"]) =>
    expect(ui.locator('[aria-label="Chat timeline"]:visible')).toContainText("question", {
      timeout: 60_000,
    });
  const hold = (phone: Awaited<ReturnType<typeof open>>["phone"], ms: number) =>
    phone.waitForTimeout(record ? Math.max(ms, 3_000) : ms);
  try {
    await signedIn(desktop);
    await managedHost(desktop);
    await desktop.goto("/");
    await seedProject(desktop, "Phone machine status", directory, {
      url: "ws://127.0.0.1:7430/ws",
      initialPane: "default",
    });
    await chooseProvider(desktop);
    await desktop.getByRole("textbox", { name: "Message Codex" }).fill("question");
    await desktop.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(desktop.locator("[data-pending-input]:visible")).toBeVisible();

    // The first open picks the machine and its chat, as the last use of the app did.
    const first = await open();
    await first.phone.goto("http://localhost:8088/?view=workspaces");
    await chat(first.ui);
    await first.phone.close();

    // The network comes back for the machine before the machine list has loaded again. The chat is
    // usable, so nothing says the list could not load.
    const back = await open();
    let online = false;
    await back.phone.route("**/api/v1/**", (route) => {
      const list = new URL(route.request().url()).pathname.endsWith("/machines");
      return online && !list ? route.fallback() : route.abort("internetdisconnected");
    });
    await back.phone.goto("http://localhost:8088/?view=workspaces");
    await expect(back.ui.getByRole("heading", { name: "Can't reach your machine" })).toBeVisible({
      timeout: 60_000,
    });
    // Long enough for the lists to have failed.
    await back.phone.waitForTimeout(6_000);
    online = true;
    await chat(back.ui);
    await hold(back.phone, 1_000);
    await expect.soft(back.ui.locator(".mobile-notice")).toHaveCount(0);
    await expect.soft(back.ui.getByText("Could not load machines")).toHaveCount(0);
    await back.phone.close();

    // A machine that has refused this phone is not shown as running and current in Settings.
    const refused = await open();
    await refused.phone.route("**/machines/second-machine/token", (route) =>
      route.request().method() === "OPTIONS"
        ? route.fallback()
        : route.fulfill({ status: 401, json: { error: "unauthorized" } }),
    );
    await refused.phone.goto("http://localhost:8088/?view=workspaces");
    await refused.ui.getByRole("button", { name: "Manage machines" }).click({ timeout: 60_000 });
    const card = refused.ui.locator("#cloud-machine-second-machine");
    await expect.soft(card.getByText("Access revoked")).toBeVisible();
    await expect.soft(card.getByText("Running")).toHaveCount(0);
    await expect.soft(card.getByText("Current")).toHaveCount(0);
    await hold(refused.phone, 0);

    // Refreshing asks only for what this app shows: the phone sells no machines, so no error
    // about buying them appears.
    const section = refused.ui.getByRole("region", { name: "Machines" });
    await section.getByRole("button", { name: "Refresh" }).click();
    await refused.phone.waitForTimeout(2_000);
    await expect(section.getByRole("alert")).toHaveCount(0);
    await expect(section.getByText("Purchasing, subscriptions and billing")).toHaveCount(0);

    // A machine list that did not load says so, without naming the API's address, and is asked for
    // again from its own notice. The notice stays, saying it is retrying, until the answer is in.
    let response = Promise.resolve(false);
    await refused.phone.route("**/api/v1/**", async (route) => {
      if (
        route.request().method() !== "GET" ||
        !new URL(route.request().url()).pathname.endsWith("/machines")
      )
        return route.fallback();
      return (await response) ? route.fallback() : route.abort("internetdisconnected");
    });
    await section.getByRole("button", { name: "Refresh" }).click();
    const notice = section.getByRole("alert");
    const retry = notice.getByRole("button", { name: "Retry", exact: true });
    const retrying = notice.getByRole("button", { name: "Retrying…" });
    await expect(retry).toBeVisible({ timeout: 30_000 });
    await expect(notice).toContainText("Could not load machines.");
    await expect(notice).not.toContainText("control-plane");
    await expect(notice.getByRole("button", { name: "Dismiss" })).toHaveCount(0);
    await hold(refused.phone, 0);

    // Keep the response pending for the whole observation. An automatic
    // three-second response could land while the phone was still drawing the tap.
    const checkPending = async (success: boolean) => {
      const held = Promise.withResolvers<boolean>();
      response = held.promise;
      try {
        await Promise.all([
          refused.phone.waitForRequest(
            (req) => req.method() === "GET" && new URL(req.url()).pathname.endsWith("/machines"),
          ),
          retry.click(),
        ]);
        // The minimum feedback duration is 1.5 s. A slow request must keep
        // the control disabled beyond that, whether it succeeds or fails.
        for (const started = Date.now(); Date.now() - started < 2_500;) {
          await expect(retrying).toBeDisabled();
          await refused.phone.waitForTimeout(100);
        }
        await expect(retrying).toBeDisabled();
      } finally {
        held.resolve(success);
      }
    };
    await checkPending(false);
    await expect(retry).toBeVisible({ timeout: 30_000 });
    await checkPending(true);
    await expect(notice).toHaveCount(0, { timeout: 30_000 });
    await hold(refused.phone, 0);
    await refused.phone.close();
  } finally {
    await context.close();
    await rm(directory, { recursive: true, force: true });
  }
});
