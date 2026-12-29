import { test, expect } from "./signed-in.ts";
import { openMockTeam, openRoom } from "./support/mock-team.ts";

test("channel settings stay inside a short window with their buttons in view", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  await openMockTeam(page, { design: [], scout: [] });
  await openRoom(page, "design");
  await page.getByRole("button", { name: "Members", exact: true }).click();
  const dialog = page.locator("[data-team-channel-settings]");
  await expect(dialog.getByRole("button", { name: "Close" }).first()).toBeInViewport({ ratio: 1 });
  await dialog.getByRole("tab", { name: "About" }).click();
  const save = dialog.getByRole("button", { name: "Save changes" });
  await expect(save).toBeInViewport({ ratio: 1 });
  const muted = dialog.getByRole("button", { name: /^Muted/ });
  await expect(muted).not.toBeInViewport({ ratio: 1 });
  await muted.scrollIntoViewIfNeeded();
  await expect(muted).toBeInViewport({ ratio: 1 });
  await expect(save).toBeInViewport({ ratio: 1 });
});
