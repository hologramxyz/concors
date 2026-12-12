import { openBot } from "./support/team-bot";
import { expect, test } from "./signed-in";

test("bot owners can compare providers, filter models and change a model without losing a draft", async ({
  page,
}) => {
  const button = await openBot(page);
  await page.getByPlaceholder("Message @chief").fill("Keep this draft");
  await button("Bot model").click();
  const picker = page.getByRole("dialog", { name: "Choose a model" });
  await expect(picker.getByText("$0.0605")).toBeVisible();
  await picker.getByRole("button", { name: /Moonshot AI/ }).click();
  await expect(picker.getByText("GLM 4.7 Flash")).toHaveCount(0);
  const search = picker.getByRole("searchbox");
  await search.fill("missing");
  await button("Clear filters").click();
  await search.fill("kimi");
  await search.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(button("Bot model")).toContainText("Kimi K2.7 Code");
  await expect(page.getByPlaceholder("Message @chief")).toHaveValue("Keep this draft");
  await button("New bot").click();
  await page.getByPlaceholder("chief").fill("planner");
  await button("Model").click();
  await page.setViewportSize({ width: 360, height: 720 });
  const providers = picker.getByRole("group", { name: "Providers" });
  await expect(providers).toBeVisible();
  expect(await providers.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await expect(picker.getByRole("button", { name: /DeepSeek V4 Flash/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await picker.getByText("GLM 4.7 Flash").click();
  await expect(button("Model")).toContainText("GLM 4.7 Flash");
  await expect(page.getByPlaceholder("chief")).toHaveValue("planner");
});
