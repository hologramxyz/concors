import { expect, test } from "./signed-in";
import { openBot } from "./support/team-bot";

test("bot settings preserve chat drafts and let owners change models, sharing and channels", async ({
  page,
}) => {
  const button = await openBot(page);
  const draft = page.getByPlaceholder("Message @chief");
  await draft.fill("Check the board next");
  let requests = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/rooms/chat/automations")) requests++;
  });
  await expect(button("Details")).toHaveCount(0);
  await button("Bot settings").click();
  const settings = page.getByRole("dialog", { name: "Bot settings" });
  const general = settings.getByRole("tab", { name: "General" });
  await expect(general).toHaveAttribute("aria-selected", "true");
  await expect(settings.getByText("Job")).toBeVisible();
  await expect(settings.getByText("Coordinate QA")).toBeVisible();
  await button("Change bot model").click();
  await page.getByRole("dialog", { name: "Choose a model" }).getByText("GLM 5.4").click();
  await expect(button("Change bot model")).toContainText("GLM 5.4");
  await general.press("ArrowRight");
  const access = settings.getByRole("tabpanel", { name: "Access" });
  await expect(access.getByText("releases", { exact: true })).toBeVisible();
  // Only its owner can message it, while the channel it is in can mention it.
  await expect(access.getByText("Anyone in #releases")).toBeVisible();
  await access.getByRole("combobox", { name: "Direct messages" }).click();
  await page.getByRole("option", { name: "Specific people" }).click();
  await access.getByLabel("Maya", { exact: true }).check();
  await expect(access.getByRole("status")).toHaveText("Saved");
  await expect(access.getByText("1 of 1 teammates")).toBeVisible();
  await button("Add to channel").click();
  await page.getByRole("menuitem", { name: "design" }).click();
  await expect(access.getByText("design")).toBeVisible();
  expect(requests).toBe(0);
  await page.keyboard.press("Escape");
  await expect(draft).toHaveValue("Check the board next");
  await expect(button("Bot model")).toContainText("GLM 5.4");
  await page.setViewportSize({ width: 360, height: 720 });
  await button("Bot settings").click();
  await expect(general).toHaveAttribute("aria-selected", "true");
  await expect(settings.getByRole("tab", { name: "Automations" })).toBeInViewport({ ratio: 1 });
  await settings.getByRole("tab", { name: "Access" }).click();
  await access.getByText("releases").click();
  await expect(settings).toHaveCount(0);
  await expect(page.getByPlaceholder("Message #releases")).toBeVisible();
});
