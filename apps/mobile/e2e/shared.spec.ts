import { expect, test, type Page } from "@playwright/test";
import { SHARED_WITH_ME_FLAG } from "../src/demo/server";

const SHOTS = process.env["CONCORS_E2E_SHOTS"] ?? "/dev/shm/pw-share-shots/phone";

test.use({ viewport: { width: 375, height: 812 } });

async function sidebar(page: Page, flags = "") {
  await page.goto(`/?view=workspaces${flags}`);
  await page.getByRole("button", { name: "Explore demo" }).click();
  const ui = page.frameLocator('iframe[title="Concors workspace"]');
  await ui.locator("#mobile-sidebar-toggle").click();
  return { ui, nav: ui.getByRole("navigation", { name: "Primary" }) };
}

for (const scheme of ["dark", "light"] as const)
  test(`${scheme}: the phone lists a teammate's machine and its shared chats under Shared with you, and opens it`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    const { ui, nav } = await sidebar(page, `&${SHARED_WITH_ME_FLAG}`);
    const shared = nav.getByRole("region", { name: "Shared with you" });
    const dashk = shared.getByRole("button", { name: "Dashk's machine", exact: true });
    await expect(dashk).toBeVisible();
    // Nothing in the row runs past the sidebar.
    const row = await dashk.boundingBox();
    const bar = await nav.boundingBox();
    expect(row && bar && row.x + row.width <= bar.x + bar.width + 1).toBe(true);
    // The chats shared there on their own, by the names kept with their shares.
    const chat = shared.getByRole("button", { name: "Release notes", exact: true });
    await expect(chat).toBeVisible();
    const chatRow = await chat.boundingBox();
    expect(chatRow && bar && chatRow.x + chatRow.width <= bar.x + bar.width + 1).toBe(true);
    await page.screenshot({ path: `${SHOTS}/shared-with-you-${scheme}.png` });
    // The phone's host accepts the teammate's machine (the demo has no second machine to reach).
    await dashk.click();
    await expect(nav).toBeHidden();
    await expect(ui.getByText(/unavailable in this organization|machine is offline/)).toHaveCount(
      0,
    );
  });

test("nothing shared, nothing shown", async ({ page }) => {
  const { nav } = await sidebar(page);
  await expect(nav.getByRole("button", { name: "Artifacts", exact: true })).toBeVisible();
  await expect(nav.getByRole("region", { name: "Shared with you" })).toHaveCount(0);
});
