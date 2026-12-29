import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect, signedIn } from "../../../e2e/signed-in.ts";
import { chooseProvider } from "../../../e2e/support/agents.ts";
import { managedHost } from "../../../e2e/support/managed-host.ts";
import { seedProject } from "../../../e2e/support/projects.ts";

// CONCORS_COLD_OPEN_RUNS=3 also times the launch on a slow network and prints each run, which is
// how the numbers in the pull request were taken on both sides of the change.
const runs = Number(process.env["CONCORS_COLD_OPEN_RUNS"] ?? 0);
const API_DELAY_MS = runs ? 350 : 0;
const SOCKET_DELAY_MS = runs ? 175 : 0;
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

test("reopening the phone app reaches its machine without waiting for the account check", async ({
  page: desktop,
  browser,
}, info) => {
  test.setTimeout(240_000);
  const directory = await mkdtemp(join(tmpdir(), "concors-phone-cold-open-"));
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    colorScheme: "light",
    ...(runs
      ? { recordVideo: { dir: info.outputPath("video"), size: { width: 390, height: 844 } } }
      : {}),
  });
  try {
    await signedIn(desktop);
    await managedHost(desktop);
    await desktop.goto("/");
    await seedProject(desktop, "Phone cold open", directory, {
      url: "ws://127.0.0.1:7430/ws",
      initialPane: "default",
    });
    await chooseProvider(desktop);
    await desktop.getByRole("textbox", { name: "Message Codex" }).fill("question");
    await desktop.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(desktop.locator("[data-pending-input]:visible")).toBeVisible();

    const launch = async (measured: boolean) => {
      const phone = await context.newPage();
      await signedIn(phone);
      await managedHost(phone);
      const order: string[] = [];
      let release: () => void = () => undefined;
      const held = new Promise<void>((done) => (release = done));
      if (SOCKET_DELAY_MS)
        // Replaces the fixture's relay to the second daemon with one that is slow both ways.
        await phone.routeWebSocket("wss://second.example/ws", (client) => {
          const server = new WebSocket("ws://127.0.0.1:7430/ws");
          const opened = new Promise((done) => server.addEventListener("open", done));
          client.onMessage(async (message) => {
            await Promise.all([opened, wait(SOCKET_DELAY_MS)]);
            server.send(message);
          });
          server.addEventListener("message", async (event) => {
            await wait(SOCKET_DELAY_MS);
            client.send(String(event.data));
          });
          server.addEventListener("close", () => client.close());
          client.onClose(() => server.close());
        });
      await phone.route("**/api/v1/**", async (route) => {
        if (route.request().method() !== "OPTIONS") {
          const path = new URL(route.request().url()).pathname;
          order.push(path);
          if (API_DELAY_MS) await wait(API_DELAY_MS);
          // The first account check of a launch is held until the machine has been asked for.
          if (
            measured &&
            !runs &&
            path === "/api/v1/me" &&
            order.indexOf(path) === order.length - 1
          )
            await held;
        }
        await route.fallback();
      });
      if (measured && !runs)
        void phone
          .waitForRequest((request) => request.url().endsWith("/second-machine/token"))
          .then(release, release);
      const started = Date.now();
      await phone.goto("http://localhost:8088/?view=workspaces");
      const ui = phone.frameLocator('iframe[title="Concors project"]');
      await expect(ui.locator('[aria-label="Chat timeline"]:visible')).toContainText("question", {
        timeout: 60_000,
      });
      await expect(ui.locator("[data-agent-composer]:visible")).toBeEnabled();
      const elapsed = Date.now() - started;
      if (runs) await wait(1_000);
      await phone.close();
      return { elapsed, order };
    };

    // First open signs in, picks the machine and opens its chat, as the last use of the app did.
    await launch(false);
    if (!runs) {
      const { order } = await launch(true);
      // Held back, the account check cannot have answered before the machine was reached.
      expect(order).toContain("/api/v1/machines/second-machine/token");

      // Opened with no network, the saved account has nothing to show yet: one message with one
      // Retry, no spinner and no claim that there are no projects.
      const phone = await context.newPage();
      await signedIn(phone);
      await managedHost(phone);
      let online = Promise.resolve(false);
      await phone.route("**/api/v1/**", async (route) =>
        (await online) ? route.fallback() : route.abort("internetdisconnected"),
      );
      await phone.goto("http://localhost:8088/?view=workspaces");
      const ui = phone.frameLocator('iframe[title="Concors project"]');
      await expect(ui.getByRole("heading", { name: "Can't reach your machine" })).toBeVisible({
        timeout: 60_000,
      });
      await expect(ui.locator(".mobile-notice")).toHaveCount(0);
      await expect(ui.getByText("Connecting to")).toHaveCount(0);
      await expect(ui.getByText("No projects yet")).toHaveCount(0);
      // The lists have failed to load by now, which is what used to leave a notice behind.
      await phone.waitForTimeout(10_000);
      await expect(ui.getByRole("heading", { name: "Can't reach your machine" })).toBeVisible();
      // Still offline, Retry says it is trying instead of looking like a dead tap.
      await ui.getByRole("button", { name: "Retry" }).click();
      await expect(ui.getByRole("button", { name: "Retrying…" })).toBeDisabled();
      await expect(ui.getByRole("button", { name: "Retry", exact: true })).toBeEnabled();
      // A background reconnect can remove Retry between Playwright locating the button
      // and tapping it. Hold all recovery responses until the tap has actually landed.
      const network = Promise.withResolvers<boolean>();
      online = network.promise;
      try {
        await ui.getByRole("button", { name: "Retry", exact: true }).click({ timeout: 10_000 });
      } finally {
        network.resolve(true);
      }
      await expect(ui.locator('[aria-label="Chat timeline"]:visible')).toContainText("question", {
        timeout: 60_000,
      });
      await expect(ui.locator(".mobile-notice")).toHaveCount(0, { timeout: 20_000 });
      await phone.close();

      // Access taken away is not a lost network: it says so, with no spinner and no Retry.
      const refused = await context.newPage();
      await signedIn(refused);
      await managedHost(refused);
      let allowed = false;
      await refused.route("**/machines/second-machine/token", (route) =>
        allowed || route.request().method() === "OPTIONS"
          ? route.fallback()
          : route.fulfill({ status: 401, json: { error: "unauthorized" } }),
      );
      await refused.goto("http://localhost:8088/?view=workspaces");
      const stopped = refused.frameLocator('iframe[title="Concors project"]');
      await expect(stopped.getByRole("heading", { name: "Can't open this machine" })).toBeVisible({
        timeout: 60_000,
      });
      await expect(stopped.getByText("Access revoked")).toHaveCount(1);
      await expect(stopped.getByRole("alert")).toHaveCount(1);
      await expect(stopped.locator(".mobile-notice")).toHaveCount(0);
      await expect(stopped.getByText("Connecting to")).toHaveCount(0);
      await expect(stopped.getByRole("button", { name: /Retry/ })).toHaveCount(0);
      // Access given back, opening the same machine from the list reaches it again.
      allowed = true;
      await stopped.getByRole("button", { name: "Manage machines" }).click();
      await stopped.getByRole("button", { name: "Open", exact: true }).click();
      await expect(stopped.locator('[aria-label="Chat timeline"]:visible')).toContainText(
        "question",
        { timeout: 60_000 },
      );
      await refused.close();
      return;
    }
    const timings: number[] = [];
    for (let run = 0; run < runs; run++) timings.push((await launch(true)).elapsed);
    const sorted = [...timings].sort((a, b) => a - b);
    console.warn(`COLD_OPEN_MS ${timings.join(" ")} median ${sorted[Math.floor(runs / 2)]}`);
  } finally {
    await context.close();
    await rm(directory, { recursive: true, force: true });
  }
});
