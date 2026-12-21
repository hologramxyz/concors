import { newBot } from "./support/bot-dock";
import { openBot } from "./support/team-bot";
import { expect, test } from "./signed-in";

test("bot owners can compare providers, filter models and change a model without losing a draft", async ({
  page,
}) => {
  const button = await openBot(page);
  await page.getByPlaceholder("Message @chief").fill("Keep this draft");
  await button("Bot model").click();
  const picker = page.getByRole("dialog", { name: "Choose a model" });
  const logos = picker.getByRole("group", { name: "Providers" }).locator("img");
  await expect(logos).toHaveCount(6);
  const sources = await logos.evaluateAll(async (images) =>
    Promise.all(
      images.map(async (image) => {
        if (!(image instanceof HTMLImageElement)) throw new Error("Missing provider logo");
        await image.decode();
        return image.currentSrc;
      }),
    ),
  );
  expect(new Set(sources).size).toBe(6);
  await expect(picker.getByText("$1.40")).toBeVisible();
  await expect(picker.getByText("Gemini 4 Neon")).toBeInViewport({ ratio: 1 });
  await picker.getByRole("button", { name: /Moonshot AI/ }).click();
  await expect(picker.getByText("GLM 5.4")).toHaveCount(0);
  const moonshot = await picker
    .getByRole("button", { name: /Moonshot AI/ })
    .locator("img")
    .getAttribute("src");
  if (!moonshot) throw new Error("Missing Moonshot logo");
  await expect(picker.getByRole("heading", { name: "Moonshot AI" }).locator("img")).toHaveAttribute(
    "src",
    moonshot,
  );
  const search = picker.getByRole("searchbox");
  await search.fill("missing");
  await button("Clear filters").click();
  await search.fill("kimi");
  await search.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(button("Bot model")).toContainText("Kimi K3.1 Pro");
  await expect(button("Bot model").locator("img")).toHaveAttribute("src", moonshot);
  await expect(page.getByPlaceholder("Message @chief")).toHaveValue("Keep this draft");
  await newBot(page);
  await page.getByLabel("Bot name").fill("planner");
  await button("Model").click();
  await page.setViewportSize({ width: 360, height: 720 });
  const providers = picker.getByRole("group", { name: "Providers" });
  await expect(providers).toBeVisible();
  expect(await providers.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await expect(providers.getByRole("button", { name: /Google/ })).toBeInViewport({ ratio: 1 });
  await expect(picker.getByRole("button", { name: /DeepSeek V4\.1 Flash 1017/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await picker.getByText("GLM 5.4").click();
  await expect(button("Model")).toContainText("GLM 5.4");
  await expect(page.getByLabel("Bot name")).toHaveValue("planner");
});

test("retired bots wait for an explicit replacement and show only available models", async ({
  page,
}) => {
  const button = await openBot(page, true, "openai/gpt-5-mini");
  await expect(button("Bot model")).toContainText("Replace model");
  await button("Bot model").click();
  const picker = page.getByRole("dialog", { name: "Choose a model" });
  await expect(picker.getByRole("status")).toContainText("previous model is unavailable");
  await expect(picker.getByText(/GPT-5 Mini/i)).toHaveCount(0);
  await expect(picker.locator("section button[aria-pressed=true]")).toHaveCount(0);
  await picker.getByText("GPT-6.3 Astra").click();
  await expect(button("Bot model")).toContainText("GPT-6.3 Astra");
});

test("a new bot needs only a name: its role comes from the name and its look from the board", async ({
  page,
}) => {
  await openBot(page);
  const sent: Record<string, unknown>[] = [];
  await page.route("**/api/v1/team/*/commands", async (route) => {
    const body = route.request().postDataJSON() as Record<string, unknown>;
    if (body["kind"] !== "bot") return route.fallback();
    sent.push(body);
    return route.fulfill({ status: 400, json: { message: "Stopped here" } });
  });
  await newBot(page);
  const dialog = page.getByRole("dialog", { name: "New bot" });
  await expect(dialog.getByRole("textbox", { name: "Responsibilities" })).toBeHidden();
  // A role under the name names the bot, and a second bot of that role gets a name of its own.
  await dialog.getByRole("button", { name: "Designer", exact: true }).click();
  await expect(dialog.getByLabel("Bot name")).toHaveValue("designer");
  await expect(dialog.getByRole("button", { name: "Designer" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await dialog.getByLabel("Bot name").fill("Reviewer");
  await dialog.getByRole("radio", { name: "Glass" }).check({ force: true });
  await dialog.getByRole("button", { name: "Create bot" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Stopped here");
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({
    name: "reviewer",
    role: "Code reviewer",
    instructions: expect.stringContaining("Review changes"),
    appearance: expect.objectContaining({ material: expect.any(String) }),
  });
});
