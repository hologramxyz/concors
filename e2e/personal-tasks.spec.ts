import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Locator } from "@playwright/test";
import { test, expect, signedIn } from "./signed-in";
import { managedHost } from "./support/managed-host";
import { seedProject } from "./support/projects";
import { chooseProvider } from "./support/agents";

test("answer a personal task and follow up in the same session without a team", async ({
  page,
}, info) => {
  test.setTimeout(60000);
  const directory = await mkdtemp(join(tmpdir(), "concors-personal-"));
  const requests: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/v1/team/")) requests.push(r.url());
  });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  try {
    await signedIn(page);
    await managedHost(page);
    await page.goto("/");
    await seedProject(page, "Personal studio", directory);
    await button("New tab options").click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    await page.getByRole("textbox", { name: "Message Codex" }).fill("question");
    await button("Send message").click();
    await expect(page.getByRole("radio", { name: "Blue Use blue" })).toBeVisible();
    // A second agent is busy on the same machine. It has its own card even while
    // the first one needs an answer, and opening it returns to the original pane.
    await button("New tab options").click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    await page.getByRole("textbox", { name: "Message Codex" }).fill("hold this stream");
    await button("Send message").click();
    await expect(page.getByRole("log")).toContainText("Hello from");
    await button("Tasks").click();
    const working = page.getByRole("region", { name: "Working", exact: true });
    const busy = working.getByRole("button").filter({ hasText: "hold this stream" });
    await expect(busy).toHaveCount(1);
    await expect(working).toContainText("Working for");
    await expect(working).toContainText("This computer");
    const waiting = page.getByRole("region", { name: "Needs you", exact: true });
    await expect(waiting).toContainText("Which color?");
    await page.screenshot({ path: info.outputPath("personal-board.png") });
    await busy.click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.locator("[data-team-page]")).toHaveCount(0);
    await expect(page.getByRole("log")).toContainText("hold this stream");
    await button("Tasks").click();
    await button("List").click();
    await waiting.getByRole("button").filter({ hasText: "Personal studio" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("radio", { name: "Blue Use blue" })).toBeVisible();
    await page.screenshot({ path: info.outputPath("answer.png") });
    await dialog.getByRole("radio", { name: "Blue Use blue" }).click();
    await button("Confirm").click();
    await expect(dialog).toHaveCount(0);
    const ready = page.getByRole("region", { name: "Ready for review", exact: true });
    await ready.getByRole("button").filter({ hasText: "Personal studio" }).click();
    await expect(dialog).toHaveCount(0);
    await page.getByRole("textbox", { name: "Message Codex" }).fill("hello again");
    await button("Send message").click();
    await expect(page.getByRole("log")).toContainText("Hello from Codex");
    await button("Tasks").click();
    const done = page.getByRole("region", { name: "Done", exact: true });
    await expect(done).toContainText("Hello from Codex");
    await expect(waiting.locator("[data-session-card]")).toHaveCount(0);
    await button("New personal channel").click();
    await page.getByLabel("Channel name").fill("launch");
    await dialog.getByRole("checkbox", { name: /question Personal studio/ }).check();
    await button("Create channel").click();
    await expect(page.getByText("Only you", { exact: true })).toBeVisible();
    await page.reload();
    await button("launch").click();
    const latest = page
      .getByRole("button")
      .filter({ hasText: "Open chat to reply" })
      .filter({ hasText: "Personal studio" });
    await expect(latest).toContainText("Hello from Codex");
    await page.screenshot({ path: info.outputPath("channel.png") });
    await latest.click();
    await expect(page.getByRole("log")).toContainText("hello again");
    await page.getByRole("textbox", { name: "Message Codex" }).fill("check the release");
    await button("Send message").click();
    await expect(page.getByRole("log")).toContainText("check the release");
    await button("Edit personal channel").click();
    await button("Remove channel").click();
    await button("Remove").click();
    await expect(button("launch")).toHaveCount(0);
    await expect(done).toContainText("Personal studio");
    await busy.click();
    await button("Interrupt agent").click();
    await button("Tasks").click();
    await waiting.getByRole("button").filter({ hasText: "Personal studio" }).click();
    await expect(dialog).toContainText("Work stopped.");
    await dialog.getByRole("link").click();
    await expect(page.getByRole("log")).toContainText("hold this stream");
    await expect(button("Switch machine")).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Second machine", exact: true })).toBeVisible();
    await button("Tasks").click();
    await expect(done).toContainText("Personal studio");
    expect(requests).toEqual([]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("filter sessions, step through requests and review an unread result once", async ({
  page,
}) => {
  test.setTimeout(90000);
  const first = await mkdtemp(join(tmpdir(), "concors-session-"));
  const second = await mkdtemp(join(tmpdir(), "concors-session-"));
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const tasks = page.locator("[data-team-page]");
  const waiting = tasks.getByRole("region", { name: "Needs you", exact: true });
  const review = tasks.getByRole("region", { name: "Ready for review", exact: true });
  const done = tasks.getByRole("region", { name: "Done", exact: true });
  try {
    await signedIn(page);
    await page.goto("/");
    for (const [name, dir, text] of [
      ["Website", first, "question"],
      ["Desktop", second, "Please approve the test command"],
    ] as const) {
      await seedProject(page, name, dir, { initialPane: "default" });
      await chooseProvider(page);
      await page.getByRole("textbox", { name: "Message Codex" }).fill(text);
      await button("Send message").click();
      await expect(page.locator("[data-pending-input]:visible")).toBeVisible();
    }
    await button("Tasks").click();
    await expect(waiting.locator("[data-session-card]")).toHaveCount(2);
    await waiting.getByRole("button").filter({ hasText: "Desktop" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("1 of 2");
    await expect(dialog).toContainText("pnpm test");
    await button("More actions").click();
    await page.getByRole("menuitem", { name: "Show command" }).click();
    await expect(dialog.locator("[data-overview-review-details]")).toContainText("pnpm test");
    await button("Next item").click();
    await expect(dialog).toContainText("2 of 2");
    await expect(dialog).toContainText("Which color?");
    await expect(button("More actions")).toHaveCount(0);
    await button("Previous item").click();
    await expect(dialog).toContainText("1 of 2");
    await button("Close review").click();
    await button("Projects shown: All projects").click();
    await page.getByRole("menuitemradio", { name: "Website" }).click();
    await expect(waiting).not.toContainText("Desktop");
    await button("List").click();
    await page.reload();
    await button("Tasks").click();
    await expect(button("List")).toHaveAttribute("aria-pressed", "true");
    await expect(button("Projects shown: Website")).toBeVisible();
    await waiting.getByRole("button", { name: "Blue", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(review).toContainText("Website");
    await button("Projects shown: Website").click();
    await page.getByRole("menuitemradio", { name: "All projects" }).click();
    await button("Board").click();
    await expect(review).toContainText("Website");
    await waiting.getByRole("button", { name: "Allow once" }).click();
    await expect(review.locator("[data-session-card]")).toHaveCount(2);
    await expect(dialog).toHaveCount(0);
    await review
      .locator("[data-session-card]")
      .filter({ hasText: "Desktop" })
      .getByRole("button", { name: "Open chat" })
      .click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("log")).toContainText("All checks passed.");
    await button("Tasks").click();
    await expect(done).toContainText("Desktop");
    await expect(review).toContainText("Website");
    await expect(review).not.toContainText("Desktop");
  } finally {
    await rm(first, { recursive: true, force: true });
    await rm(second, { recursive: true, force: true });
  }
});

test("confirming a request advances the review in place and closes it after the last answer", async ({
  page,
}) => {
  const dir = await mkdtemp(join(tmpdir(), "concors-review-"));
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Review", dir);
    for (const text of ["Please approve the test command EXPLAIN-PICK", "question"]) {
      await button("New tab options").click();
      await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
      await chooseProvider(page);
      await page.getByRole("textbox", { name: "Message Codex" }).fill(text);
      await button("Send message").click();
      await expect(page.locator("[data-pending-input]:visible")).toBeVisible();
    }
    await button("Tasks").click();
    // The column says the card needs the person, so only the popup wears the pill.
    const card = page.locator("[data-session-card]").filter({ hasText: "Which color?" });
    await expect(card.locator("[data-needs-you-pill]")).toHaveCount(0);
    await card.getByRole("button").filter({ hasText: "Which color?" }).click();
    const dialog = page.getByRole("dialog", { name: "Review Needs you item" });
    await expect(dialog.locator("[data-needs-you-pill]")).toHaveText("Needs you");
    await expect(dialog).toContainText("1 of 2");
    await expect(button("Confirm")).toBeDisabled();
    // The project opens the chat, over the title; 24 in from the card's edges, 24 over the answer.
    const place = async (item: Locator) => {
      const box = await item.boundingBox();
      if (!box) throw new Error("Not in the popup");
      return { top: box.y, bottom: box.y + box.height, left: box.x, right: box.x + box.width };
    };
    await dialog.evaluate((node) => Promise.all(node.getAnimations().map((a) => a.finished)));
    const popup = await place(dialog.locator("[data-needs-you-popup]"));
    const link = await place(dialog.getByRole("link", { name: "Review", exact: true }));
    const title = await place(dialog.getByRole("heading", { name: "Which color?" }));
    const rows = dialog.getByRole("radio");
    const confirm = await place(button("Confirm"));
    expect(Math.round(title.top - link.bottom)).toBe(8);
    expect(Math.round(link.left - popup.left)).toBe(24);
    expect(Math.round((await place(rows.nth(1))).top - (await place(rows.nth(0))).bottom)).toBe(8);
    expect(Math.round(confirm.top - (await place(rows.last())).bottom)).toBe(24);
    expect(Math.round(popup.right - confirm.right)).toBe(24);
    expect(Math.round(popup.bottom - confirm.bottom)).toBe(24);
    await page.keyboard.press("b");
    const other = dialog.getByRole("textbox", { name: "Other answer: Which color?" });
    const custom = dialog.getByRole("radio", { name: "Something else" });
    await expect(custom).toBeFocused();
    await expect(other).toHaveValue("");
    await other.focus();
    await other.pressSequentially("ab");
    await expect(other).toHaveValue("ab");
    await custom.press("ArrowUp");
    await expect(dialog.getByRole("radio", { name: "Blue Use blue", checked: true })).toBeFocused();
    // Geometry must settle immediately even when a key arrives during the opening zoom.
    await expect(dialog).toHaveCSS("transition-property", "none");
    await dialog.evaluate(async (node) => {
      await Promise.all(node.getAnimations().map((animation) => animation.finished));
    });
    const top = (await button("Close review").boundingBox())?.y;
    await page.keyboard.press("Enter");
    await expect(dialog).toContainText("1 of 1");
    await expect(dialog).toContainText("It wants to check the desktop build");
    // The suggested answer is marked on its button, with no line of its own.
    await expect(dialog.getByRole("button", { name: "Allow once Recommended" })).toBeEnabled();
    await expect(dialog).not.toContainText("My pick");
    await expect(dialog).not.toContainText("pnpm test");
    await button("More actions").click();
    await page.getByRole("menuitem", { name: "Show command" }).click();
    await expect(dialog).toContainText("pnpm test");
    await expect.poll(async () => (await button("Close review").boundingBox())?.y).toBe(top);
    await dialog.getByRole("button", { name: "Allow once" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(
      page.getByRole("region", { name: "Ready for review" }).locator("[data-session-card]"),
    ).toHaveCount(2);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("a suggested answer waits for Tab and a recommendation still needs confirmation", async ({
  page,
}, info) => {
  test.setTimeout(60000);
  const dir = await mkdtemp(join(tmpdir(), "concors-task-hint-"));
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const dialog = page.getByRole("dialog", { name: "Review Needs you item" });
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Studio", dir);
    for (const text of ["question EXPLAIN-CHOICE", "primitive-open-question"]) {
      await button("New tab options").click();
      await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
      await chooseProvider(page);
      await page.getByRole("textbox", { name: "Message Codex" }).fill(text);
      await button("Send message").click();
      await expect(page.locator("[data-pending-input]:visible")).toBeVisible();
    }
    await button("Tasks").click();
    await button("List").click();
    await page
      .locator("[data-session-card] button")
      .filter({ hasText: "What should the release be called?" })
      .click();
    await expect(dialog).toContainText("1 of 2");
    const field = dialog.getByRole("textbox", { name: "What should the release be called?" });
    await expect(field).toHaveAttribute("placeholder", "Winter update");
    await expect(field).toHaveValue("");
    await expect(button("Confirm")).toBeDisabled();
    await page.screenshot({ path: info.outputPath("suggestion.png") });
    await field.press("Tab");
    await expect(field).toHaveValue("Winter update");
    await field.fill("December");
    await button("Confirm").click();
    await expect(dialog).toContainText("1 of 1");
    await expect(
      dialog.getByRole("radio", { name: /Blue Recommended/, checked: true }),
    ).toBeVisible();
    await expect(dialog).not.toContainText("My pick");
    await page.setViewportSize({ width: 940, height: 310 });
    await expect(button("Confirm")).toBeInViewport();
    await button("Confirm").click();
    await expect(dialog).toHaveCount(0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("a long command can be declined in the review but has no board shortcut", async ({ page }) => {
  const dir = await mkdtemp(join(tmpdir(), "concors-review-command-"));
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Studio", dir);
    await button("New tab options").click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    await page
      .getByRole("textbox", { name: "Message Codex" })
      .fill("Please approve the long command");
    await button("Send message").click();
    await expect(page.locator("[data-pending-input]:visible")).toBeVisible();
    await button("Tasks").click();
    const card = page.locator("[data-session-card]");
    await expect(card).toHaveCount(1);
    await expect(card.getByRole("button", { name: "Allow once" })).toHaveCount(0);
    await card.getByRole("button").filter({ hasText: "Studio" }).click();
    const dialog = page.getByRole("dialog", { name: "Review Needs you item" });
    await expect(dialog).toContainText("echo TIMEOUT");
    await expect(dialog).toContainText("Runs in");
    await expect(dialog.getByRole("button", { name: "Allow once" })).toBeEnabled();
    await dialog.getByRole("button", { name: "Decline" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(
      page.getByRole("region", { name: "Needs you" }).locator("[data-session-card]"),
    ).toHaveCount(0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("the next step of a card that needs the person is in the attention colour", async ({
  page,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-session-"));
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Website", directory, { initialPane: "default" });
    await chooseProvider(page);
    await page.getByRole("textbox", { name: "Message Codex" }).fill("Please fail this");
    await button("Send message").click();
    await button("Tasks").click();
    const waiting = page.getByRole("region", { name: "Needs you", exact: true });
    const step = waiting.getByRole("button", { name: "Check error", exact: true });
    const colours = (element: Locator) =>
      element.evaluate((node) => {
        const { backgroundColor, color } = getComputedStyle(node);
        return [backgroundColor, color];
      });
    for (const view of ["Board", "List"]) {
      await button(view).click();
      // The default Supervisor's yellow, with ink on it.
      await page.mouse.move(0, 0);
      await expect.poll(() => colours(step)).toEqual(["rgb(254, 206, 0)", "rgb(18, 18, 18)"]);
      await expect(waiting.locator("[data-needs-you-pill]")).toHaveCount(0);
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
