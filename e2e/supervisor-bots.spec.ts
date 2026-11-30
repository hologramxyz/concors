import { test, expect, signedIn } from "./signed-in.ts";
import { chooseProvider } from "./support/agents.ts";

test("a bot is created from the sidebar and keeps a chat of its own beside the Supervisor", async ({
  page,
}) => {
  test.setTimeout(60000);
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  await expect(page.getByTestId("supervisor-page")).toBeVisible();
  const name = `Reviewer ${String(Date.now()).slice(-5)}`;
  await page.getByRole("button", { name: "New bot", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "New bot" });
  const create = dialog.getByRole("button", { name: "Create", exact: true });
  // Both fields are needed.
  await dialog.getByRole("textbox", { name: "Name", exact: true }).fill(name);
  await expect(create).toBeDisabled();
  await dialog
    .getByRole("textbox", { name: "Role", exact: true })
    .fill("reviews changes and reports problems");
  await create.click();
  await expect(dialog).toHaveCount(0);

  // The new bot opens: its name titles the page, and its empty chat states its role once.
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  const row = page.getByRole("button", { name, exact: true });
  await expect(row).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("button", { name: "Supervisor", exact: true })).not.toHaveAttribute(
    "aria-current",
  );
  // Its row has two lines: before anything is said, the second is its role.
  await expect(row.locator("[data-bot-detail]")).toHaveText("reviews changes and reports problems");
  await expect(page.getByRole("heading", { name: "Bots", exact: true })).toBeVisible();
  const bot = page.getByTestId("supervisor-page");
  await expect(bot.getByText("reviews changes and reports problems", { exact: true })).toHaveCount(
    1,
  );

  // Its chat is a Supervisor chat of its own.
  await chooseProvider(page);
  await bot.getByRole("textbox", { name: "Message Codex", exact: true }).fill("Bot first message");
  await bot.getByRole("button", { name: "Send message", exact: true }).click();
  await expect(bot.getByRole("log")).toContainText("Bot first message");
  // Once it has said something, the second line is its last message.
  await expect(row.locator("[data-bot-detail]")).not.toHaveText(
    "reviews changes and reports problems",
  );

  // The original Supervisor is still there, with neither the bot's role nor its conversation.
  await page.getByRole("button", { name: "Supervisor", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Supervisor" })).toBeVisible();
  await expect(page.getByTestId("supervisor-page")).not.toContainText("Bot first message");
  await expect(page.getByText("reviews changes and reports problems")).toHaveCount(0);

  // Coming back, and after a reload, the bot's conversation is where it was left.
  await row.click();
  await expect(page.getByRole("log")).toContainText("Bot first message");
  await page.reload();
  await page.getByRole("button", { name, exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await expect(page.getByRole("log")).toContainText("Bot first message");
  await expect(page.getByRole("alert")).toHaveCount(0);
});
