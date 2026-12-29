import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Locator } from "@playwright/test";
import { expect, signedIn, test } from "./signed-in.ts";
import { chooseProvider } from "./support/agents.ts";
import { seedProject } from "./support/projects.ts";

/** Where a control is in its composer, which itself settles at the foot of the chat. */
const placed = (control: Locator) =>
  control.evaluate((button) => {
    const form = button.closest("form")?.getBoundingClientRect();
    const box = button.getBoundingClientRect();
    return {
      right: Math.round((form?.right ?? 0) - box.right),
      bottom: Math.round((form?.bottom ?? 0) - box.bottom),
      width: Math.round(box.width),
      height: Math.round(box.height),
    };
  });

test("Send turns into Stop in its own place while the agent works with nothing to send", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const directory = await mkdtemp(join(tmpdir(), "concors-send-stop-"));
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Send and stop", directory);
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    const composer = page.getByRole("textbox", { name: "Message Codex" });
    const stop = page.getByRole("button", { name: "Interrupt agent", exact: true });
    const submit = page.locator('form button[type="submit"]');
    const mic = page.getByRole("button", { name: "Start dictation", exact: true });
    await expect(composer).toBeEnabled();
    // The first message moves a new chat's composer to the foot of the page; measure after that.
    await composer.fill("hello");
    await composer.press("Enter");
    await expect(page.getByRole("log")).toContainText("Hello from Codex");
    await expect(stop).toHaveCount(0);
    await composer.fill("Refactor the parser, hold");
    await expect(submit).toBeEnabled();
    const place = await placed(submit);
    const beside = await placed(mic);

    // A double press sends once and stops nothing.
    await submit.dblclick();
    await expect(stop).toBeEnabled();
    await expect(submit).toHaveCount(0);
    expect(await placed(stop)).toEqual(place);
    expect(await placed(mic)).toEqual(beside);

    // Enter with nothing typed leaves the turn running, and the keyboard is still in the pane.
    await expect(composer).toBeFocused();
    await composer.press("Enter");
    await expect(stop).toBeEnabled();

    // A draft brings Send back to its place, with Stop beside it.
    await composer.fill("Keep the public API");
    await expect(submit).toBeEnabled();
    await expect.poll(() => placed(submit)).toEqual(place);
    await expect
      .poll(async () => (await placed(stop)).right)
      .toBeGreaterThanOrEqual(place.right + place.width);
    await composer.fill("");
    await expect(submit).toHaveCount(0);
    await expect.poll(() => placed(stop)).toEqual(place);

    // Escape still stops, and Stop gives its place back to Send.
    await page.keyboard.press("Escape");
    await expect(stop).toHaveCount(0);
    await expect(submit).toBeDisabled();
    expect(await placed(submit)).toEqual(place);
    expect(await placed(mic)).toEqual(beside);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
