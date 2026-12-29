import type { Page } from "@playwright/test";
import { createLocalBot } from "./support/bot-dock";
import { expect, signedIn, test } from "./signed-in";

/** The test daemon is shared across specs: leave no bot behind. */
async function removeBot(page: Page) {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("Bot settings").click();
  await button("Remove bot").click();
  await button("Remove bot").click();
  await expect(page.getByPlaceholder("Message @bot", { exact: true })).toHaveCount(0);
}

/**
 * Has the daemon say what a machine whose sign-in expired says: the CLI still reports the account
 * as signed in, and the bot's last turn was refused (`signInExpired`).
 */
async function expiredSignIn(page: Page) {
  await page.routeWebSocket("ws://127.0.0.1:7429/ws", (socket) => {
    const server = socket.connectToServer();
    socket.onMessage((raw) => server.send(raw));
    const expire = (value: unknown): void => {
      if (Array.isArray(value)) return value.forEach(expire);
      if (!value || typeof value !== "object") return;
      const record = value as Record<string, unknown>;
      if ("personalBot" in record && "provider" in record) record["signInExpired"] = true;
      Object.values(record).forEach(expire);
    };
    server.onMessage((raw) => {
      const event = JSON.parse(String(raw)) as Record<string, unknown> & {
        outcome?: { account?: { status: string; label?: string } };
      };
      if (event.outcome?.account) {
        event.outcome.account.status = "connected";
        event.outcome.account.label = "fixture-account@example.test";
      }
      expire(event);
      socket.send(JSON.stringify(event));
    });
  });
}

test("a personal bot's chat asks to connect its account on the machine", async ({ page }) => {
  test.setTimeout(60_000);
  await signedIn(page);
  await page.goto("/");
  await createLocalBot(page, "Custom");
  await expect(page.getByPlaceholder("Message @bot")).toBeInViewport();
  // As a project chat on the same machine asks, for the account the bot's CLI runs under.
  const prompt = page.getByRole("region", { name: "Codex account connection" });
  await expect(prompt).toContainText("Connect your ChatGPT account");
  await expect(prompt).toContainText("Use your account on this machine.");
  await expect(prompt.getByRole("button", { name: "Sign in with ChatGPT" })).toBeVisible();
  await removeBot(page);
});

test("a personal bot whose sign-in expired asks to sign in again, and stays dismissed", async ({
  page,
}, testInfo) => {
  test.setTimeout(60_000);
  await expiredSignIn(page);
  await signedIn(page);
  await page.goto("/");
  await createLocalBot(page, "Custom");
  await expect(page.getByPlaceholder("Message @bot")).toBeInViewport();
  const prompt = page.getByRole("region", { name: "Codex account connection" });
  await expect(prompt).toContainText("Sign in to your ChatGPT account again");
  await expect(prompt).toContainText("Your sign-in on this machine expired.");
  await expect(prompt.getByRole("button", { name: "Sign in with ChatGPT" })).toBeEnabled();
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.waitForTimeout(400);
    await prompt.screenshot({ path: testInfo.outputPath("expired-" + scheme + ".png") });
  }
  // The account still reads as connected; that alone must not bring a dismissed prompt back.
  await prompt.getByRole("button", { name: "Dismiss account connection" }).click();
  await expect(prompt).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.waitForTimeout(1000);
  await expect(prompt).toHaveCount(0);
  await removeBot(page);
});
