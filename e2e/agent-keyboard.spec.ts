import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { Page } from "@playwright/test";
import { test, expect, signedIn } from "./signed-in.ts";
import { seedProject } from "./support/projects.ts";
import { chooseProvider } from "./support/agents.ts";
import { mockDictation } from "./support/dictation.ts";
import { tab } from "./support/tabs.ts";
import { reportNonMac } from "./support/platform.ts";

async function workspace(page: Page) {
  const directory = await mkdtemp(join(tmpdir(), "concors-agent-keyboard-"));
  await signedIn(page);
  await mockDictation(page);
  await page.goto("/");
  await seedProject(page, "Agent keyboard", directory);
  await page.getByRole("button", { name: "New tab options", exact: true }).click();
  await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
  await chooseProvider(page);
  const composer = page.getByRole("textbox", { name: "Message Codex", exact: true });
  await expect(composer).toBeFocused();
  return { composer, dispose: () => rm(directory, { recursive: true, force: true }) };
}

test.beforeEach(({ context }) => reportNonMac(context));

test("reverse native tab switching preserves permission mode and focuses the destination input", async ({
  page,
}) => {
  const { composer, dispose } = await workspace(page);
  try {
    const permissions = page.getByRole("button", { name: "Permission mode", exact: true });
    // Shift+Tab changes the mode only once the chat's controls are ready; before, it is ignored.
    await expect(permissions).toBeEnabled();
    await expect(permissions).toHaveAttribute("data-value", "default");
    // The browser leaves Ctrl+Shift+Tab to its host; it must never change agent permissions.
    await composer.press("Control+Shift+Tab");
    await expect(permissions).toHaveAttribute("data-value", "default");
    await composer.press("Shift+Tab");
    await expect(permissions).toHaveAttribute("data-value", "auto-review");
    await expect(composer).toBeFocused();
    await composer.press("Shift+Tab");
    await expect(permissions).toHaveAttribute("data-value", "full-access");
    await composer.press("Shift+Tab");
    await expect(permissions).toHaveAttribute("data-value", "default");
    await composer.press("Shift+Tab");
    await expect(permissions).toHaveAttribute("data-value", "auto-review");
    await expect(composer).toBeEnabled();
    await composer.fill("Keep my draft");
    // Select only the shortcut dispatcher's native branch; this page keeps its browser runtime.
    await page.evaluate(() => Object.assign(window, { isTauri: true }));
    await composer.press("Control+Shift+Tab");
    await expect(tab(page, 0)).toHaveAttribute("aria-pressed", "true");
    await expect(
      page.locator(".concors-terminal textarea").filter({ visible: true }),
    ).toBeFocused();
    await page.keyboard.press("Control+Tab");
    await expect(composer).toBeFocused();
    await expect(composer).toHaveValue("Keep my draft");
    await expect(permissions).toHaveAttribute("data-value", "auto-review");
    await page.keyboard.press("Control+Tab");
    await expect(
      page.locator(".concors-terminal textarea").filter({ visible: true }),
    ).toBeFocused();
    await page.keyboard.press("Control+Shift+Tab");
    await expect(composer).toBeFocused();
    await expect(permissions).toHaveAttribute("data-value", "auto-review");
  } finally {
    await dispose();
  }
});

test("composer tooltips share Plan mode styling and show the available shortcuts", async ({
  page,
}) => {
  const { composer, dispose } = await workspace(page);
  try {
    const tooltip = page.getByRole("tooltip");
    const hover = async (name: string, text: RegExp, shortcut?: string) => {
      await page.mouse.move(0, 0, { steps: 5 });
      await expect(tooltip).toHaveCount(0);
      const button = page.getByRole("button", { name, exact: true });
      // The disabled send control delegates pointer and keyboard focus to its tooltip anchor.
      if (name === "Send message" || name === "Queue message") {
        await expect(button).toBeDisabled();
        await page.getByRole("note", { name, exact: true }).hover();
      } else await button.hover();
      await expect(tooltip).toContainText(text);
      await expect(button).not.toHaveAttribute("title");
      if (shortcut) await expect(tooltip.locator("kbd")).toHaveText(shortcut);
      else await expect(tooltip.locator("kbd")).toHaveCount(0);
      return tooltip.evaluate((element) => {
        const style = getComputedStyle(element);
        return [style.backgroundColor, style.color, style.borderRadius, style.fontSize];
      });
    };
    const planStyle = await hover("Plan mode", /^Plan mode: explore and plan/);
    for (const [name, text, shortcut] of [
      ["Attach files", /^Attach files/, undefined],
      ["Agent and model", /^Agent and model: /, undefined],
      ["Thinking effort", /^Thinking effort: /, undefined],
      ["Permission mode", /^Permission mode: Default permissions/, "Shift+Tab"],
      ["Speed", /^Speed: /, undefined],
      ["Start dictation", /^Dictate a message/, "Ctrl+D"],
      ["Send message", /^Send message/, "Enter"],
    ] as const) {
      expect(await hover(name, text, shortcut)).toEqual(planStyle);
    }
    await hover("Permission mode", /^Permission mode: Default permissions/, "Shift+Tab");
    await page.screenshot({ path: test.info().outputPath("composer-permission-tooltip.png") });
    await composer.fill("hold tooltip turn");
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    // The provisional send can already show Stop while the toolbar is sliding
    // and the pending turn is being replaced. Hover the settled controls.
    await expect(page.getByRole("button", { name: "Interrupt agent", exact: true })).toBeEnabled();
    await expect(page.getByRole("log")).toContainText("Hello from");
    expect(await hover("Interrupt agent", /^Stop agent/, "Esc")).toEqual(planStyle);
    expect(await hover("Queue message", /^Queue message/, "Enter")).toEqual(planStyle);
    await composer.press("Control+d");
    await expect(page.getByRole("group", { name: "Dictation" })).toBeFocused();
    await hover("Cancel dictation", /^Cancel dictation/, "Esc");
    await hover("Edit dictated message", /^Edit dictated message/);
    await hover("Queue dictated message", /^Queue message/, "Enter");
    await page.keyboard.press("Escape");
    await expect(composer).toBeFocused();
    await page.evaluate(() => {
      const key = "concors.shortcuts.v1";
      localStorage.setItem(key, JSON.stringify({ "start-dictation": [] }));
      window.dispatchEvent(new StorageEvent("storage", { key }));
    });
    await page.mouse.move(0, 0, { steps: 5 });
    await page.getByRole("button", { name: "Start dictation", exact: true }).hover();
    await expect(page.getByRole("tooltip")).toContainText("Dictate a message");
    await expect(page.getByRole("tooltip").locator("kbd")).toHaveCount(0);
  } finally {
    await dispose();
  }
});

test("the dictation tooltip reflects a customized keyboard shortcut", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "concors.shortcuts.v1",
      JSON.stringify({
        "start-dictation": [{ keys: [{ key: "d", modifiers: ["Control", "Alt"] }] }],
      }),
    );
  });
  const { composer, dispose } = await workspace(page);
  try {
    await page.getByRole("button", { name: "Start dictation", exact: true }).hover();
    await expect(page.getByRole("tooltip").locator("kbd")).toHaveText("Ctrl+Alt+D");
    await composer.press("Control+Alt+d");
    await expect(page.getByRole("group", { name: "Dictation" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(composer).toBeFocused();
  } finally {
    await dispose();
  }
});

test("Ctrl+D dictates in the focused agent pane, preserves drafts, and remains terminal EOF", async ({
  page,
}) => {
  const { composer, dispose } = await workspace(page);
  try {
    await composer.fill("Left draft");
    await page.keyboard.press("Control+Shift+p");
    await page.keyboard.press("Enter");
    await chooseProvider(page);
    const panes = page.getByRole("region", { name: "Agent pane", exact: true });
    const inputs = panes.getByRole("textbox", { name: "Message Codex", exact: true });
    await expect(inputs).toHaveCount(2);
    await inputs.last().fill("Right draft");
    await page.keyboard.press("Control+Shift+ArrowLeft");
    await expect(inputs.first()).toBeFocused();
    await page.keyboard.press("Control+d");
    const recording = panes.first().getByRole("group", { name: "Dictation", exact: true });
    await expect(recording).toBeFocused();
    await expect(panes.last().getByRole("group", { name: "Dictation" })).toHaveCount(0);
    await page.keyboard.press("Control+d");
    await page.evaluate(() => window.testDictation.result("Dictated words", true));
    await page.keyboard.press("Escape");
    await expect(inputs.first()).toBeFocused();
    await expect(inputs.first()).toHaveValue("Left draft");
    await expect(inputs.last()).toHaveValue("Right draft");
    await expect.poll(() => page.evaluate(() => window.testDictation.capture.tracks)).toBe(0);
    await page.keyboard.press("Control+Shift+ArrowRight");
    await page.keyboard.press("Control+d");
    await expect(panes.last().getByRole("group", { name: "Dictation" })).toBeFocused();
    await page.evaluate(() => window.testDictation.result("more words", true));
    await page.getByRole("button", { name: "Edit dictated message", exact: true }).click();
    await page.evaluate(() => window.testDictation.end());
    await expect(inputs.last()).toBeFocused();
    await expect(inputs.last()).toHaveValue("Right draft more words");
    await expect(page.getByRole("log").getByText("Right draft more words")).toHaveCount(0);
    await tab(page, 0).click();
    const terminal = page.locator(".concors-terminal textarea").filter({ visible: true });
    await expect(terminal).toBeFocused();
    await page.keyboard.press("Control+d");
    await expect(page.getByRole("button", { name: "Start new session" })).toBeVisible();
  } finally {
    await dispose();
  }
});

test("Escape stops the turn when the chat draws again while the press is handled", async ({
  page,
}) => {
  // Added before the app's own key listeners, so the chat draws between this one and its own: one
  // press of a button here stands in for whatever else changes the chat at that moment.
  await page.addInitScript(() => {
    window.addEventListener(
      "keydown",
      (event) => {
        if (event.key !== "Escape") return;
        document
          .querySelector<HTMLElement>('[data-redraw-on-escape] [aria-label="Changes"]')
          ?.click();
      },
      true,
    );
  });
  const { composer, dispose } = await workspace(page);
  try {
    await composer.fill("hold this turn");
    await composer.press("Enter");
    const pane = page.getByRole("region", { name: "Agent pane", exact: true });
    const stop = pane.getByRole("button", { name: "Interrupt agent" });
    await expect(stop).toBeEnabled();
    await composer.fill("Unsent draft");
    await pane.evaluate((element) => element.setAttribute("data-redraw-on-escape", ""));
    await page.keyboard.press("Escape");
    await expect(pane.getByRole("button", { name: "Changes", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(stop).toHaveCount(0);
    await expect(composer).toHaveValue("Unsent draft");
  } finally {
    await dispose();
  }
});

test("Escape stops a single chat's agent from its header in the toolbar", async ({ page }) => {
  const { composer, dispose } = await workspace(page);
  try {
    await composer.fill("hold this turn");
    await composer.press("Enter");
    const stop = page.getByRole("button", { name: "Interrupt agent" });
    await expect(stop).toBeEnabled();
    await composer.fill("Unsent draft");
    // The project's only tab: its chat's header moves up into the toolbar.
    await page.getByRole("button", { name: "Close Terminal tab", exact: true }).click();
    const pane = page.getByRole("region", { name: "Agent pane", exact: true });
    const id = await pane.getAttribute("data-pane-id");
    const header = page.locator(`[data-pane-header="${id}"]`);
    await expect(header).toHaveCount(1);
    await expect(pane.locator("[data-pane-header]")).toHaveCount(0);
    // Escape in the name field leaves the rename and the turn.
    await header.getByRole("button", { name: "Pane actions", exact: true }).click();
    await page.getByRole("menuitem", { name: "Rename pane", exact: true }).click();
    const name = page.getByRole("textbox", { name: "Pane name", exact: true });
    await expect(name).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(name).toHaveCount(0);
    await expect(stop).toBeEnabled();
    await header.focus();
    await page.keyboard.press("Escape");
    await expect(stop).toHaveCount(0);
    await expect(composer).toHaveValue("Unsent draft");
  } finally {
    await dispose();
  }
});

test("Escape right after opening Changes from its button closes Changes, not the turn", async ({
  page,
}) => {
  const { composer, dispose } = await workspace(page);
  try {
    await composer.fill("hold this turn");
    await composer.press("Enter");
    const stop = page.getByRole("button", { name: "Interrupt agent" });
    await expect(stop).toBeEnabled();
    const toggle = page.getByRole("button", { name: "Changes", exact: true });
    const panel = page.getByRole("complementary", { name: "Changes" });
    await toggle.click();
    await expect(panel).toBeVisible();
    await expect(toggle).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    await expect(stop).toBeEnabled();
    // With Changes closed, the same key stops the turn.
    await expect(toggle).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(stop).toHaveCount(0);

    // The same in a split pane, where the button sits in the pane's own header.
    await composer.fill("hold another turn");
    await composer.press("Enter");
    await expect(stop).toBeEnabled();
    await page.keyboard.press("Control+Shift+p");
    await page.keyboard.press("Enter");
    await chooseProvider(page);
    const panes = page.getByRole("region", { name: "Agent pane", exact: true });
    await expect(panes).toHaveCount(2);
    const first = panes.first();
    await first.getByRole("button", { name: "Changes", exact: true }).click();
    await expect(first.getByRole("complementary", { name: "Changes" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(first.getByRole("complementary", { name: "Changes" })).toHaveCount(0);
    const running = first.getByRole("button", { name: "Interrupt agent" });
    await expect(running).toBeEnabled();
    // And with no turn running.
    await page.keyboard.press("Escape");
    await expect(running).toHaveCount(0);
    await first.getByRole("button", { name: "Changes", exact: true }).click();
    await expect(first.getByRole("complementary", { name: "Changes" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(first.getByRole("complementary", { name: "Changes" })).toHaveCount(0);
  } finally {
    await dispose();
  }
});

test("Escape stops only the focused running agent, including from its header or during dictation", async ({
  page,
}) => {
  const { composer, dispose } = await workspace(page);
  try {
    await composer.fill("hold left turn");
    await composer.press("Enter");
    const panes = page.getByRole("region", { name: "Agent pane", exact: true });
    await expect(panes.first().getByRole("button", { name: "Interrupt agent" })).toBeEnabled();
    await composer.fill("Unsent left draft");
    await page.keyboard.press("Control+Shift+p");
    await page.keyboard.press("Escape");
    await expect(composer).toBeFocused();
    await expect(panes.first().getByRole("button", { name: "Interrupt agent" })).toBeEnabled();
    await page.keyboard.press("Control+Shift+p");
    await page.keyboard.press("Enter");
    await chooseProvider(page);
    const inputs = panes.getByRole("textbox", { name: "Message Codex", exact: true });
    await expect(inputs).toHaveCount(2);
    await inputs.last().fill("hold right turn");
    await inputs.last().press("Enter");
    await expect(panes.last().getByRole("button", { name: "Interrupt agent" })).toBeEnabled();
    await inputs.last().fill("Unsent right draft");
    await page.keyboard.press("Control+d");
    await expect(panes.last().getByRole("group", { name: "Dictation" })).toBeFocused();
    await page.evaluate(() => window.testDictation.result("Do not send this", true));
    await page.keyboard.press("Escape");
    await expect(panes.last().getByRole("button", { name: "Interrupt agent" })).toHaveCount(0);
    await expect(inputs.last()).toHaveValue("Unsent right draft");
    await expect(panes.first().getByRole("button", { name: "Interrupt agent" })).toBeEnabled();
    await panes.first().locator("header").first().focus();
    await page.keyboard.press("Escape");
    await expect(panes.first().getByRole("button", { name: "Interrupt agent" })).toHaveCount(0);
    await expect(inputs.first()).toHaveValue("Unsent left draft");
    await expect(page.getByRole("log").getByText("Do not send this", { exact: true })).toHaveCount(
      0,
    );
  } finally {
    await dispose();
  }
});

test("Up and Down bring back the prompts sent in the chat without losing what was typed", async ({
  page,
}) => {
  const { composer, dispose } = await workspace(page);
  try {
    // With nothing sent yet, the keys leave the empty box alone.
    await composer.press("ArrowUp");
    await expect(composer).toHaveValue("");
    for (const prompt of ["first prompt", "second\nprompt"]) {
      await composer.fill(prompt);
      await composer.press("Enter");
      await expect(composer).toHaveValue("");
      await expect(page.getByRole("log")).toContainText(prompt.split("\n")[0] ?? prompt);
      // Delivered, not only on its way, with its turn over: neither waits in the queue. The status
      // line of a chat's first turn comes once the composer has settled, so its absence alone says
      // nothing yet.
      await expect(page.locator("[data-user-message]").filter({ hasText: prompt })).toHaveCount(1);
      await expect(
        page.getByRole("button", { name: "Copy message", exact: true }).last(),
      ).toBeVisible();
      await expect(page.getByRole("button", { name: "Interrupt agent" })).toHaveCount(0);
      await expect(page.locator("[data-chat-footer] [data-live-line]")).toHaveCount(0);
    }

    await composer.press("ArrowUp");
    await expect(composer).toHaveValue("second\nprompt");
    // A recalled prompt of two lines: Up first climbs to its first line, then goes further back.
    await composer.press("ArrowUp");
    await expect(composer).toHaveValue("second\nprompt");
    await composer.press("ArrowUp");
    await expect(composer).toHaveValue("first prompt");
    await composer.press("ArrowUp");
    await expect(composer).toHaveValue("first prompt");
    await composer.press("ArrowDown");
    await expect(composer).toHaveValue("second\nprompt");
    await composer.press("ArrowDown");
    await expect(composer).toHaveValue("");

    // Half a message stays: the first Up only moves the caret to its start, and Down restores it.
    await composer.fill("half typed");
    await composer.press("ArrowUp");
    await expect(composer).toHaveValue("half typed");
    await composer.press("ArrowUp");
    await expect(composer).toHaveValue("second\nprompt");
    await composer.press("ArrowDown");
    await expect(composer).toHaveValue("half typed");

    // A recalled prompt can be edited and sent like any other.
    await composer.fill("");
    await composer.press("ArrowUp");
    await composer.press("ArrowUp");
    await composer.press("ArrowUp");
    await expect(composer).toHaveValue("first prompt");
    await composer.press("End");
    await composer.pressSequentially(" again");
    await composer.press("Enter");
    await expect(page.getByRole("log")).toContainText("first prompt again");
  } finally {
    await dispose();
  }
});
