import { expect, test } from "@playwright/test";
import { signedIn } from "../../../e2e/signed-in.ts";
import { managedHost } from "../../../e2e/support/managed-host.ts";

test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

/**
 * A bot's chat is a full page on the phone. The shell once counted any page as covering the
 * content, so the prompt, which hides while covered, never showed there.
 */
test("a personal bot whose sign-in expired asks to sign in again on the phone", async ({
  page,
}) => {
  await signedIn(page, undefined, undefined, { teamPilot: true });
  const host = await managedHost(page);
  // What a machine whose sign-in expired says: the CLI still reports the account as signed in,
  // and the bot's last turn was refused (`signInExpired`).
  const expire = (value: unknown): void => {
    if (Array.isArray(value)) return value.forEach(expire);
    if (!value || typeof value !== "object") return;
    const record = value as Record<string, unknown>;
    if ("personalBot" in record && "provider" in record) record["signInExpired"] = true;
    Object.values(record).forEach(expire);
  };
  host.rewrite((event) => {
    const account = (event["outcome"] as { account?: Record<string, unknown> } | undefined)
      ?.account;
    if (account) Object.assign(account, { status: "connected", label: "fixture@example.test" });
    expire(event);
    return event;
  });
  await page.route("**/api/v1/team/**", (route) => {
    const request = route.request();
    const headers = {
      "access-control-allow-origin": request.headers()["origin"] ?? "http://localhost:8088",
      "access-control-allow-credentials": "true",
      "access-control-allow-methods": "GET, POST, OPTIONS",
      "access-control-allow-headers": "authorization, content-type",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (new URL(request.url()).pathname.endsWith("/team/"))
      return route.fulfill({
        headers,
        json: {
          personalSpaceId: null,
          teams: [],
          invitations: [],
          models: ["fixture"],
          held: 0,
          spent: 0,
          turnReserve: 250000,
          micros: 10000000,
          ledger: [],
        },
      });
    return route.fulfill({ headers, status: 404, json: { message: "Unexpected request" } });
  });
  await page.goto("http://localhost:8088/?view=workspaces");
  const ui = page.frameLocator('iframe[title="Concors project"]');
  const button = (name: string) => ui.getByRole("button", { name, exact: true });
  await ui.getByRole("button", { name: /^Bots(: |$)/ }).click();
  await button("New bot").click();
  const dialog = ui.locator("[data-new-bot]");
  await dialog.getByLabel("Bot settings", { exact: true }).click();
  const runtime = dialog.getByRole("combobox", { name: "Runs on", exact: true });
  if (!(await runtime.textContent())?.includes("Second machine")) {
    await runtime.click();
    await ui.getByRole("option", { name: "Second machine", exact: true }).click();
  }
  await dialog.getByRole("combobox", { name: "Agent", exact: true }).click();
  await ui.getByRole("option", { name: "Codex", exact: true }).click();
  await button("Done").click();
  await button("Custom").click();
  await dialog.getByRole("textbox", { name: "Name", exact: true }).fill("bot");
  await button("Create bot").click();
  await expect(ui.getByPlaceholder("Message @bot")).toBeVisible();

  const prompt = ui.getByRole("region", { name: "Codex account connection" });
  await expect(prompt).toContainText("Sign in to your ChatGPT account again");
  await expect(prompt).toContainText("Your sign-in on this machine expired.");
  await expect(prompt.getByRole("button", { name: "Sign in with ChatGPT" })).toBeEnabled();
  // Under the sidebar or Settings it is not on screen, so it must not ask.
  await button("Open sidebar").click();
  await expect(prompt).toHaveCount(0);
  await button("Return to project").dispatchEvent("click");
  await expect(prompt).toContainText("Sign in to your ChatGPT account again");

  // The test daemon is shared across specs: leave no bot behind.
  await button("Bot settings").click();
  await button("Remove bot").click();
  await button("Remove bot").click();
  await expect(ui.getByPlaceholder("Message @bot")).toHaveCount(0);
});
