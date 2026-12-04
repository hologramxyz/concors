import type { Locator, Page } from "@playwright/test";
import { test, expect, signedIn } from "./signed-in.ts";
import { chooseProvider } from "./support/agents.ts";
import { delegationPrompt, seedSupervisorWorkspaces } from "./support/supervisor-fixture.ts";

test("the Supervisor's avatar blinks, glances while it works, and keeps still with Reduce Motion", async ({
  page,
}) => {
  test.setTimeout(60000);
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  const eyes = page.locator("[data-bot-header] [data-bot-eyes]");
  // Idle, it only blinks: once within three to six seconds, a 150ms close and open.
  await expect(eyes).not.toHaveAttribute("data-glance");
  await expect(eyes.locator("[data-blink]")).toHaveCount(1, { timeout: 8000 });
  await expect(eyes.locator("[data-blink] rect").first()).toHaveCSS("animation-name", "bot-blink");
  await expect(eyes.locator("[data-blink] rect").first()).toHaveCSS("animation-duration", "0.15s");
  // The avatars in the sidebar never move.
  await expect(
    page.getByRole("navigation", { name: "Primary" }).locator("[data-blink]"),
  ).toHaveCount(0);
  // While it works, its eyes also glance from side to side.
  await chooseProvider(page);
  const bot = page.getByTestId("supervisor-page");
  await bot.getByRole("textbox", { name: "Message Codex", exact: true }).fill("Please hold");
  await bot.getByRole("button", { name: "Send message", exact: true }).click();
  await expect(eyes).toHaveAttribute("data-glance", "");
  await expect(eyes).toHaveCSS("animation-name", "bot-glance");
  // With Reduce Motion on, nothing moves.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(eyes).not.toHaveAttribute("data-glance");
  await expect(eyes.locator("[data-blink]")).toHaveCount(0);
  await page.waitForTimeout(6500);
  await expect(eyes.locator("[data-blink]")).toHaveCount(0);
  await bot.getByRole("button", { name: "Interrupt agent", exact: true }).click();
});

test("the Supervisor's header says what needs you and opens the review on the oldest", async ({
  page,
}) => {
  test.setTimeout(60000);
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  const start = page.getByTestId("supervisor-page");
  await expect(start).toBeVisible();
  await chooseProvider(start);
  const header = page.locator("[data-bot-header]");
  await expect(header.locator("[data-bot-name]")).toHaveText("Supervisor");
  // It counts the whole team, so what other tests left waiting counts too.
  const line = header.locator("[data-bot-needs-you]");
  const shown = async () =>
    (await line.count()) ? Number((await line.textContent())?.split(" ")[0]) : 0;
  const before = await shown();
  // No header bar and no line: the chat runs to the top of the page, the avatar at its top with
  // a small gap, and the bar's controls float over it.
  const bar = page.locator("header[data-floating-title-bar]");
  await expect(bar).toHaveCount(1);
  await expect(bar).toHaveCSS("border-bottom-color", "rgba(0, 0, 0, 0)");
  const [barBox, pageBox, avatarBox] = [
    await bar.boundingBox(),
    await start.boundingBox(),
    await header.locator("svg[data-bot-mark]").boundingBox(),
  ];
  expect(barBox && pageBox && Math.abs(pageBox.y - barBox.y)).toBeLessThan(1);
  expect(pageBox && avatarBox && avatarBox.y - pageBox.y).toBeLessThanOrEqual(10);
  // A short fade over the chat's column only: the page's colour at the very top, gone 56px down,
  // ending about the avatar's foot and above the name card's lower half. The name card keeps its
  // own surface and shadow.
  const fade = header.locator("[data-bot-header-column]");
  await expect(fade).toHaveCSS("background-image", /linear-gradient/);
  const [fadeBox, nameCard, messages] = [
    await fade.boundingBox(),
    await header.locator("[data-bot-name]").locator("..").boundingBox(),
    await start.getByRole("log").locator("> div").first().boundingBox(),
  ];
  expect(fadeBox && pageBox && Math.abs(fadeBox.y - pageBox.y)).toBeLessThan(1);
  expect(fadeBox && Math.abs(fadeBox.height - 56)).toBeLessThan(1);
  expect(
    fadeBox && avatarBox && Math.abs(fadeBox.y + fadeBox.height - (avatarBox.y + avatarBox.height)),
  ).toBeLessThanOrEqual(10);
  expect(fadeBox && nameCard && fadeBox.y + fadeBox.height < nameCard.y + nameCard.height / 2).toBe(
    true,
  );
  expect(fadeBox && messages && Math.abs(fadeBox.x - messages.x)).toBeLessThan(1);
  expect(fadeBox && messages && Math.abs(fadeBox.width - messages.width)).toBeLessThan(1);
  expect(fadeBox && pageBox && fadeBox.width).toBeLessThan(pageBox?.width ?? 0);
  await expect(header).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(header.locator("[data-bot-name]").locator("..")).not.toHaveCSS("box-shadow", "none");
  await expect(header.locator("[data-bot-name]").locator("..")).toHaveClass(/bg-popover/);
  // It floats over the chat, so text behind it is blurred, as behind a tooltip.
  await expect(header.locator("[data-bot-name]").locator("..")).toHaveCSS(
    "backdrop-filter",
    /blur\(/,
  );
  // The Supervisor's own approval, on its own turn, is its count's.
  await start
    .getByRole("textbox", { name: "Message Codex", exact: true })
    .fill("Please approve the haiku write");
  await start.getByRole("button", { name: "Send message", exact: true }).click();
  await expect.poll(shown, { timeout: 20000 }).toBe(before + 1);
  const total = before + 1;
  // The same number the Kanban's Needs you column holds, the one number on that page: the
  // switch carries none, and the header there is the Supervisor's avatar and name only.
  await expect(page.locator("[data-supervisor-switch] .rounded-full")).toHaveCount(0);
  const switchAt = await page.locator("[data-supervisor-switch]").boundingBox();
  await page.getByRole("tab", { name: "Kanban" }).click();
  // The Kanban keeps its header bar and its line; the switch stands where it stood.
  await expect(page.locator("header[data-floating-title-bar]")).toHaveCount(0);
  expect(await page.locator("[data-supervisor-switch]").boundingBox()).toEqual(switchAt);
  await expect(page.locator('[data-board-column="Needs you"] [data-board-card]')).toHaveCount(
    total,
  );
  await expect(page.locator("[data-board-needs-count]")).toHaveText(String(total));
  await expect(page.getByRole("tab", { name: "Kanban" })).toHaveAccessibleName("Kanban");
  await expect(page.locator("[data-bot-title] [data-bot-name]")).toHaveText("Supervisor");
  await expect(page.locator("[data-bot-title] [data-bot-needs-you]")).toHaveCount(0);
  await page.getByRole("tab", { name: "Chat" }).click();
  // Under its name, centred under the large avatar.
  const [avatar, text] = [
    await header.locator("svg[data-bot-mark]").boundingBox(),
    await line.boundingBox(),
  ];
  expect(
    avatar && text && Math.abs(avatar.x + avatar.width / 2 - (text.x + text.width / 2)),
  ).toBeLessThan(1);
  expect(avatar && text && text.y > avatar.y + avatar.height).toBe(true);
  // It opens the review on the chat page, on the oldest item, and steps through every item to
  // the newest: the Supervisor's own approval.
  await line.click();
  const card = page.getByRole("dialog", { name: "Review Needs you item" });
  await expect(card.getByRole("status")).toHaveText(`Needs you 1 of ${total}`);
  await expect(page.locator("[data-board]")).toHaveCount(0);
  const next = card.getByRole("button", { name: "Next item" });
  for (let i = 2; i <= total; i++) {
    await next.click();
    await expect(card.getByRole("status")).toHaveText(`Needs you ${i} of ${total}`);
  }
  await expect(next).toBeDisabled();
  // Its short title, no "Approve:" and no path. Its own item, so no chat line; in the box, the
  // file, the full path only in the tooltip.
  await expect(card.getByRole("heading")).toHaveText("Write haiku.txt");
  await expect(card.locator("[data-overview-review-owner]")).toHaveCount(0);
  await expect(card.getByRole("link")).toHaveCount(0);
  const file = card.locator("[data-overview-review-details] p[title]");
  // Its own folder's name is only its ID: the file reads from inside it.
  await expect(file).toHaveText("haiku.txt");
  await expect(file).toHaveAttribute("title", /^\/.*\/haiku\.txt$/);
  expect(await card.evaluate((el) => el.innerText)).not.toMatch(/\/(Users|tmp|var|private)\//);
  // The order: title, the request, then the answers.
  const tops = await card.evaluate((el) =>
    ["h3", "[data-overview-review-details]", "[data-overview-review-actions]"].map(
      (selector) => el.querySelector(selector)?.getBoundingClientRect().top ?? -1,
    ),
  );
  expect([...tops].sort((a, b) => a - b)).toEqual(tops);
  await card.getByRole("button", { name: "Allow once" }).click();
  await expect(card).toHaveCount(0);
  await expect.poll(shown).toBe(before);
});

test("chats the person started stay off the board until the Supervisor sends them work", async ({
  page,
}) => {
  test.setTimeout(90000);
  const cleanup = await seedSupervisorWorkspaces("ws://127.0.0.1:7429/ws", {
    delegate: false,
    work: true,
  });
  const sub = `Level QA ${String(Date.now()).slice(-5)}`;
  try {
    await signedIn(page, undefined, undefined, { supervisorLanding: true });
    await page.goto("/");
    const start = page.getByTestId("supervisor-page");
    await expect(start).toBeVisible();
    await chooseProvider(start);
    const sidebar = page.getByRole("navigation", { name: "Primary" });
    const qa = sidebar.locator(`[data-agent-id="${cleanup.tests}"]`);
    // Game QA waits on an approval, but only the person has used it: still its dot, and on no
    // board and in no count.
    await expect(qa).toBeVisible();
    await expect(qa.getByRole("img", { name: /^Agent status/ })).toBeVisible();
    const supervisorRow = sidebar.getByRole("button", { name: "Supervisor", exact: true });
    // Its page is selected, so its header, not its row, counts.
    const line = page.locator("[data-bot-header] [data-bot-needs-you]");
    const before = (await line.count()) ? Number((await line.textContent())?.split(" ")[0]) : 0;
    const views = page.getByRole("tablist", { name: "Supervisor view" });
    await views.getByRole("tab", { name: /^Kanban/ }).click();
    const board = page.locator("[data-board]");
    await expect(board).toBeVisible();
    for (const chat of ["Game QA", "HUD polish", "Release editor"])
      await expect(board.locator("[data-board-card]", { hasText: chat })).toHaveCount(0);

    // Once the Supervisor sends them work, they are the Supervisor's, on the board under it.
    await views.getByRole("tab", { name: "Chat" }).click();
    const composer = start.getByRole("textbox", { name: "Message Codex", exact: true });
    await composer.fill(delegationPrompt);
    await start.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(line).toHaveText(new RegExp(`^${before + 1} needs? you$`), { timeout: 20000 });
    await expect(supervisorRow.getByLabel(/need you/)).toHaveCount(0);
    await views.getByRole("tab", { name: /^Kanban/ }).click();
    const card = board.locator("[data-board-card]", { hasText: "Game QA" });
    await expect(card).toHaveCount(1);

    // A sub chat the Supervisor starts is the Supervisor's from the start.
    await views.getByRole("tab", { name: "Chat" }).click();
    await composer.fill(`Start a sub chat named ${sub}`);
    await start.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(start.getByRole("log")).toContainText(`I started ${sub}.`, { timeout: 20000 });
    await views.getByRole("tab", { name: /^Kanban/ }).click();
    const subCard = board.locator("[data-board-card]", { hasText: sub });
    await expect(subCard).toHaveCount(1, { timeout: 20000 });
    await views.getByRole("tab", { name: "Chat" }).click();
  } finally {
    await cleanup();
  }
});

test("a question card on the board answers from the Needs you review", async ({ page }) => {
  test.setTimeout(60000);
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  const start = page.getByTestId("supervisor-page");
  await expect(start).toBeVisible();
  await chooseProvider(start);
  // The Supervisor's own question, on its own turn.
  await start
    .getByRole("textbox", { name: "Message Codex", exact: true })
    .fill("Please ask me a question");
  await start.getByRole("button", { name: "Send message", exact: true }).click();
  await expect(page.locator("[data-bot-header] [data-bot-needs-you]")).toBeVisible({
    timeout: 20000,
  });
  // In its own chat, its question block names it, not its agent.
  await expect(page.locator("[data-pending-input] h3")).toHaveText("Supervisor needs your input");
  await page.getByRole("tab", { name: /^Kanban/ }).click();
  const card = page
    .locator('[data-board-column="Needs you"] [data-board-card]')
    .filter({ hasText: "Which color?" });
  await expect(card).toHaveCount(1);
  // Answer, the size of an approval's Allow once, then asking the Supervisor at the right edge.
  const answer = card.getByRole("button", { name: "Answer", exact: true });
  await expect(answer).toHaveAttribute("data-size", "xs");
  await expect(answer).toHaveAttribute("data-variant", "default");
  const ask = card.getByRole("button", { name: "Ask Supervisor", exact: true });
  const [cardBox, answerBox, askBox] = [
    await card.boundingBox(),
    await answer.boundingBox(),
    await ask.boundingBox(),
  ];
  expect(answerBox && askBox && askBox.x > answerBox.x + answerBox.width).toBe(true);
  expect(cardBox && askBox && cardBox.x + cardBox.width - (askBox.x + askBox.width)).toBeLessThan(
    16,
  );
  // Asking about it names the bot's own conversation in the message, by the bot's avatar.
  await ask.click();
  const composer = start.getByRole("textbox", { name: "Message Codex", exact: true });
  await expect(composer).toHaveValue(/^@\S/);
  await expect(start.locator("[data-mention-marks] svg[data-bot-mark]")).toBeVisible();
  // On an opaque cover, so the "@" under it never shows through the avatar.
  const cover = start.locator("[data-mention-marks] svg[data-bot-mark]").locator("../..");
  expect(
    await cover.evaluate((el) => {
      const [, , , alpha = "1"] = getComputedStyle(el).backgroundColor.match(/[\d.]+/g) ?? [];
      return Number(alpha);
    }),
  ).toBe(1);
  await composer.fill("");
  await page.getByRole("tab", { name: /^Kanban/ }).click();
  await answer.click();
  const dialog = page.getByRole("dialog", { name: "Review Needs you item" });
  await expect(dialog.getByRole("heading")).toHaveText("Which color?");
  await dialog.getByRole("radio").first().click();
  await dialog.getByRole("button", { name: "Submit answer" }).click();
  await expect(card).toHaveCount(0);
  // The dialog moves on to anything else that waits (other specs share the daemon).
  if (await dialog.count()) await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  // The answer reaches the chat.
  await page.getByRole("tab", { name: /^Chat/ }).click();
  await expect(start.getByRole("log")).toContainText("Blue");
});

test("Chat and Kanban switch with the Supervisor's avatar gliding between centre and header", async ({
  page,
}) => {
  test.setTimeout(60000);
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  const start = page.getByTestId("supervisor-page");
  await expect(start).toBeVisible();
  await chooseProvider(start);
  const views = page.getByRole("tablist", { name: "Supervisor view" });
  await expect(views.getByRole("tab")).toHaveText(["Chat", /^Kanban/]);
  await expect(page.locator("[data-bot-header] svg[data-bot-mark]")).toBeVisible();
  // Clicks a view and records the gliding avatar on every frame for 400ms.
  const glide = (view: string) =>
    page.evaluate(async (view) => {
      const tab = [...document.querySelectorAll<HTMLElement>('[role="tab"]')].find((t) =>
        t.textContent?.startsWith(view),
      );
      tab?.click();
      const frames: ({ width: number; top: number; eyes: boolean } | null)[] = [];
      const begun = performance.now();
      while (performance.now() - begun < 400) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        const avatar = document.querySelector("[data-kanban-glide]");
        const box = avatar?.getBoundingClientRect();
        frames.push(
          box
            ? {
                width: box.width,
                top: box.top,
                eyes: !!avatar?.querySelector("[data-bot-eyes] rect"),
              }
            : null,
        );
      }
      return frames;
    }, view);
  interface Frame {
    width: number;
    top: number;
    eyes: boolean;
  }
  const flight = (frames: (Frame | null)[]) => frames.filter((frame): frame is Frame => !!frame);
  const ends = (frames: Frame[]) => {
    const [first, last] = [frames[0], frames.at(-1)];
    if (!first || !last) throw new Error("The avatar did not glide");
    return { first, last };
  };
  // To Kanban: from the large centred avatar (40px) at the top of the chat into the header beside
  // its name (20px), where it comes to rest.
  const up = flight(await glide("Kanban"));
  expect(up.length).toBeGreaterThan(3);
  const climb = ends(up);
  expect(climb.first.width).toBeGreaterThan(30);
  expect(climb.last.width).toBeLessThan(26);
  const resting = await page.locator("[data-bot-title] svg[data-bot-mark]").boundingBox();
  expect(resting && Math.abs(climb.last.top - resting.y)).toBeLessThan(2);
  // Smoothly: it only ever shrinks on the way.
  expect(up.every((frame, i) => i === 0 || frame.width <= (up[i - 1]?.width ?? 0) + 0.5)).toBe(
    true,
  );
  // Its eyes are there all the way, the blinking kind.
  expect(up.every((frame) => frame.eyes)).toBe(true);
  // Then it is gone, and the header's own avatar, which blinks too, is showing.
  await expect(page.locator("[data-kanban-glide]")).toHaveCount(0);
  await expect(page.locator("[data-board]")).toBeVisible();
  await expect(page.locator("[data-glide-leaving]")).toHaveCount(0);
  const header = page.locator("[data-bot-title] svg[data-bot-mark]");
  await expect(header).toHaveCSS("visibility", "visible");
  await expect(header.locator("[data-bot-eyes] [data-blink]")).toHaveCount(1, { timeout: 8000 });
  // Back to Chat: the same way down.
  const down = flight(await glide("Chat"));
  expect(down.length).toBeGreaterThan(3);
  const fall = ends(down);
  expect(fall.first.width).toBeLessThan(26);
  expect(fall.last.width).toBeGreaterThan(30);
  await expect(page.locator("[data-kanban-glide]")).toHaveCount(0);
  await expect(page.locator("[data-board]")).toHaveCount(0);
  await expect(page.locator("[data-bot-header] svg[data-bot-mark]")).toHaveCSS(
    "visibility",
    "visible",
  );
  // With Reduce Motion on, the switch is instant: nothing glides or fades.
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(flight(await glide("Kanban"))).toHaveLength(0);
  await expect(page.locator("[data-glide-leaving]")).toHaveCount(0);
  await expect(page.locator("[data-board]")).toBeVisible();
  expect(flight(await glide("Chat"))).toHaveLength(0);
  await expect(page.locator("[data-board]")).toHaveCount(0);
});

test("needs you is yellow everywhere, with readable counts, and red only for failures", async ({
  page,
}) => {
  test.setTimeout(60000);
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  const start = page.getByTestId("supervisor-page");
  await expect(start).toBeVisible();
  await chooseProvider(start);
  await start
    .getByRole("textbox", { name: "Message Codex", exact: true })
    .fill("Please approve the haiku write");
  await start.getByRole("button", { name: "Send message", exact: true }).click();
  const line = page.locator("[data-bot-header] [data-bot-needs-you]");
  await expect(line).toHaveText("1 needs you", { timeout: 20000 });
  // The header's line: normal text after a yellow dot.
  await expect(line).toHaveClass(/text-foreground/);
  await expect(line.locator("> span")).toHaveClass(/bg-warning/);
  // The Supervisor's sidebar row is selected, so it shows no dot; the header has it.
  const row = page.getByRole("button", { name: "Supervisor", exact: true });
  await expect(row.locator("[data-row-state]")).toHaveCount(0);
  // The Kanban's Needs you column's count: yellow, with dark text that reads in both themes.
  await page.getByRole("tab", { name: /^Kanban/ }).click();
  const badges = [page.locator("[data-board-needs-count]")];
  const contrast = (badge: (typeof badges)[number]) =>
    badge.evaluate((element) => {
      const rgb = (color: string) => {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 1;
        const context = canvas.getContext("2d");
        if (!context) return [0, 0, 0];
        context.fillStyle = color;
        context.fillRect(0, 0, 1, 1);
        return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)];
      };
      const luminance = (color: string) => {
        const [r = 0, g = 0, b = 0] = rgb(color).map((value) => {
          const c = value / 255;
          return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const style = getComputedStyle(element);
      const [a, b] = [luminance(style.color), luminance(style.backgroundColor)].sort(
        (x, y) => y - x,
      );
      return ((a ?? 0) + 0.05) / ((b ?? 0) + 0.05);
    });
  const root = page.locator("html");
  for (const dark of [false, true]) {
    await root.evaluate((html, dark) => html.classList.toggle("dark", dark), dark);
    for (const badge of badges) {
      await expect(badge).toHaveClass(/bg-warning/);
      await expect(badge).toHaveClass(/text-warning-foreground/);
      expect(await contrast(badge)).toBeGreaterThan(4.5);
    }
  }
  // Nothing that waits on the person is red on the Kanban; only a failure is.
  await expect(page.locator("[data-board] .bg-destructive")).toHaveCount(0);
  const card = page
    .locator('[data-board-column="Needs you"] [data-board-card]')
    .filter({ hasText: "Write" });
  await card.getByRole("button", { name: "Allow once" }).first().click();
  await expect(line).toHaveCount(0);
});

test("the Chat and Kanban switch shows its focus ring only for the keyboard", async ({ page }) => {
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  await expect(page.getByTestId("supervisor-page")).toBeVisible();
  const views = page.getByRole("tablist", { name: "Supervisor view" });
  const [chat, kanban] = [
    views.getByRole("tab", { name: "Chat" }),
    views.getByRole("tab", { name: "Kanban" }),
  ];
  // Whether it draws the app's ring: keyboard focus only, and never the browser's outline.
  const ringed = (tab: Locator) =>
    tab.evaluate(
      (el) =>
        el.matches(":focus-visible:not([data-pointer-focus])") &&
        getComputedStyle(el).boxShadow.includes("0px 0px 0px 2px"),
    );
  const outline = (tab: Locator) => tab.evaluate((el) => getComputedStyle(el).outlineStyle);
  await kanban.click();
  await expect(kanban).toHaveAttribute("aria-selected", "true");
  expect(await ringed(kanban)).toBe(false);
  expect(await outline(kanban)).toBe("none");
  // Pressed with no pointer event, as an accessibility press does: still no ring.
  await chat.evaluate((el: HTMLElement) => {
    el.focus();
    el.click();
  });
  await expect(chat).toHaveAttribute("aria-selected", "true");
  expect(await ringed(chat)).toBe(false);
  expect(await outline(chat)).toBe("none");
  // From the keyboard, the ring.
  await page.keyboard.press("Tab");
  await expect(kanban).toBeFocused();
  expect(await ringed(kanban)).toBe(true);
  await page.keyboard.press(" ");
  await expect(kanban).toHaveAttribute("aria-selected", "true");
  expect(await ringed(kanban)).toBe(true);
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Enter");
  await expect(chat).toHaveAttribute("aria-selected", "true");
});

test("a failed step in the Supervisor's chat says what happened in plain words, its output behind the chevron", async ({
  page,
}) => {
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  const start = page.getByTestId("supervisor-page");
  await expect(start).toBeVisible();
  await chooseProvider(start);
  await start
    .getByRole("textbox", { name: "Message Codex", exact: true })
    .fill("primitive-failed-command");
  await start.getByRole("button", { name: "Send message", exact: true }).click();
  const step = page.locator('article[data-tool-status="failed"]');
  await expect(step).toBeVisible({ timeout: 20000 });
  await expect(step.locator("[data-step-failure]")).toHaveText("Something went wrong");
  // Never the raw output on the row: no error text, no JSON.
  await expect(step).not.toContainText("Error: expected");
  await expect(step).not.toContainText("{");
  // The raw detail stays behind the row's chevron.
  await step.getByRole("button").first().click();
  await expect(step).toContainText("Error: expected 'Ran a command' to be 'Ran pnpm test'");
  await expect(step.locator("[data-step-failure]")).toHaveCount(0);
});

test("an empty reply shows neither in the chat nor in the sidebar", async ({ page }) => {
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  const start = page.getByTestId("supervisor-page");
  await expect(start).toBeVisible();
  await chooseProvider(start);
  await start
    .getByRole("textbox", { name: "Message Codex", exact: true })
    .fill("primitive-empty-reply");
  await start.getByRole("button", { name: "Send message", exact: true }).click();
  // The empty reply itself is not shown in the chat, nor its copy button.
  await expect(
    start.getByRole("log").getByText("primitive-empty-reply", { exact: true }),
  ).toBeVisible({
    timeout: 20000,
  });
  await expect(start.getByRole("button", { name: "Send message", exact: true })).toBeVisible({
    timeout: 20000,
  });
  await expect(start.getByRole("log")).not.toContainText(/no response requested/i);
  await expect(page.getByRole("navigation", { name: "Primary" })).not.toContainText(
    /no response requested/i,
  );
});

test("the chat timeline fades out above the composer and ends with its last message whole", async ({
  page,
}) => {
  test.setTimeout(60000);
  await page.setViewportSize({ width: 1280, height: 720 });
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  const start = page.getByTestId("supervisor-page");
  await expect(start).toBeVisible();
  await chooseProvider(start);
  const box = start.getByRole("textbox", { name: "Message Codex", exact: true });
  for (const text of [
    "First",
    "Second",
    "Third",
    "Fourth",
    "Fifth",
    "Sixth",
    "Seventh",
    "Eighth",
  ].map((word) => `${word} note`)) {
    await box.fill(text);
    await start.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(start.getByRole("log").getByText(text, { exact: true })).toBeVisible({
      timeout: 20000,
    });
    await expect(start.getByRole("button", { name: "Send message", exact: true })).toBeVisible({
      timeout: 20000,
    });
  }
  const log = start.getByRole("log", { name: "Chat timeline" });
  const fade = start.locator("[data-chat-bottom-fade]");
  // The page's colour over the timeline's last 24px, down to where the timeline ends.
  await expect(fade).toHaveCSS("background-image", /linear-gradient/);
  const [fadeBox, logBox] = [await fade.boundingBox(), await log.boundingBox()];
  expect(fadeBox && Math.abs(fadeBox.height - 24)).toBeLessThan(1);
  expect(
    fadeBox && logBox && Math.abs(fadeBox.y + fadeBox.height - (logBox.y + logBox.height)),
  ).toBeLessThan(1);
  // At the end, the last message sits whole above the fade.
  await expect(start.locator("[data-chat-latest]")).toHaveCount(0);
  const last = log.locator("[data-message-id]").last();
  await expect
    .poll(async () => {
      const [lastBox, edge] = [await last.boundingBox(), await fade.boundingBox()];
      return lastBox && edge ? lastBox.y + lastBox.height - edge.y : 999;
    })
    .toBeLessThanOrEqual(0.5);
  // Scrolled up, Latest floats over the fade and takes no room from the timeline.
  await log.hover();
  await page.mouse.wheel(0, -600);
  const latest = start.locator("[data-chat-latest]");
  await expect(latest.getByRole("button", { name: "Latest" })).toBeVisible();
  const [latestBox, after, edge] = [
    await latest.getByRole("button").boundingBox(),
    await log.boundingBox(),
    await fade.boundingBox(),
  ];
  expect(after && logBox && Math.abs(after.height - logBox.height)).toBeLessThan(1);
  expect(latestBox && edge && latestBox.y + latestBox.height > edge.y).toBe(true);
  // Text behind it is blurred, as behind the Supervisor's name card.
  await expect(latest.getByRole("button", { name: "Latest" })).toHaveCSS(
    "backdrop-filter",
    /blur\(/,
  );
  expect(latestBox && after && latestBox.y + latestBox.height <= after.y + after.height + 0.5).toBe(
    true,
  );
});

test("a dismissed question reads as dismissed, not as a failure", async ({ page }) => {
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  const start = page.getByTestId("supervisor-page");
  await expect(start).toBeVisible();
  await chooseProvider(start);
  await start
    .getByRole("textbox", { name: "Message Codex", exact: true })
    .fill("primitive-dismissed-question");
  await start.getByRole("button", { name: "Send message", exact: true }).click();
  const row = start
    .getByRole("log")
    .getByRole("article", { name: "Tool call" })
    .filter({ hasText: "Which heading style?" })
    .last();
  await expect(row).toBeVisible({ timeout: 20000 });
  await expect(row.getByText("Dismissed", { exact: true })).toHaveClass(/text-muted-foreground/);
  await expect(row.locator(".text-destructive")).toHaveCount(0);
  await expect(row).not.toContainText("Failed");
  await expect(row.locator("[data-step-failure]")).toHaveCount(0);
});

/** Sends a message in the open chat and waits for its turn to end or stop on a request. */
async function sendIn(page: Page, text: string) {
  const start = page.getByTestId("supervisor-page");
  await start.getByRole("textbox", { name: "Message Codex", exact: true }).fill(text);
  await start.getByRole("button", { name: "Send message", exact: true }).click();
}

/** Asks the Supervisor to start a workspace chat in Star Catcher that waits on an approval. */
async function approvalFrom(page: Page, chat: string) {
  await sendIn(
    page,
    `Start a workspace chat named ${chat} in Star Catcher for: Please approve the haiku write`,
  );
  const log = page.getByTestId("supervisor-page").getByRole("log", { name: "Chat timeline" });
  const approval = log.getByRole("article", { name: `${chat} needs your approval`, exact: true });
  await expect(approval).toBeVisible({ timeout: 20000 });
  return approval;
}

test("an answered request shrinks to one line saying how, wherever it was answered", async ({
  page,
}) => {
  test.setTimeout(150000);
  const cleanup = await seedSupervisorWorkspaces("ws://127.0.0.1:7429/ws", { delegate: false });
  const stamp = String(Date.now()).slice(-5);
  try {
    await signedIn(page, undefined, undefined, { supervisorLanding: true });
    await page.goto("/");
    const start = page.getByTestId("supervisor-page");
    await expect(start).toBeVisible();
    await chooseProvider(start);
    const log = start.getByRole("log", { name: "Chat timeline" });
    const shrunk = async (chat: string, word: string) => {
      const line = log.locator("article[data-answered]").filter({ hasText: chat });
      await expect(async () => {
        for (const toggle of await log
          .getByRole("article", { name: /answered|Earlier results/ })
          .getByRole("button", { expanded: false })
          .all())
          await toggle.click();
        await expect(line).toHaveCount(1, { timeout: 1000 });
      }).toPass({ timeout: 20000 });
      // One muted line: the chat, what it asked, and how it was answered.
      await expect(line).toHaveAttribute("data-answered", word);
      await expect(line).toContainText("haiku.txt");
    };
    // From the row itself.
    const first = `Row ${stamp}`;
    await (
      await approvalFrom(page, first)
    )
      .getByRole("button", { name: "Allow once", exact: true })
      .click();
    await shrunk(first, "Allowed once");
    // From the Needs you dialog, opened from the header.
    const second = `Dialog ${stamp}`;
    await approvalFrom(page, second);
    await page.locator("[data-bot-header] [data-bot-needs-you]").click();
    const dialog = page.getByRole("dialog", { name: "Review Needs you item" });
    const next = dialog.getByRole("button", { name: "Next item" });
    while (!(await dialog.getByRole("link", { name: second }).count()) && (await next.isEnabled()))
      await next.click();
    await dialog.getByRole("button", { name: "Decline", exact: true }).click();
    if (await dialog.count()) await page.keyboard.press("Escape");
    await shrunk(second, "Declined");
    // From the Kanban.
    const third = `Board ${stamp}`;
    await approvalFrom(page, third);
    await page.getByRole("tab", { name: /^Kanban/ }).click();
    await page
      .locator('[data-board-column="Needs you"] [data-board-card]')
      .filter({ hasText: third })
      .getByRole("button", { name: "Allow once" })
      .click();
    await page.getByRole("tab", { name: /^Chat/ }).click();
    await shrunk(third, "Allowed once");
  } finally {
    await cleanup();
  }
});

test("the Supervisor asked for workspace work starts a named chat there, and its approvals come from it", async ({
  page,
}) => {
  test.setTimeout(120000);
  const cleanup = await seedSupervisorWorkspaces("ws://127.0.0.1:7429/ws", { delegate: false });
  const chat = `Write haiku ${String(Date.now()).slice(-4)}`;
  try {
    await signedIn(page, undefined, undefined, { supervisorLanding: true });
    await page.goto("/");
    const start = page.getByTestId("supervisor-page");
    await expect(start).toBeVisible();
    await chooseProvider(start);
    // As its instructions say, the Supervisor starts a chat named after the task in the workspace
    // and passes the request on; the work, and its approval, happen in that chat.
    const approval = await approvalFrom(page, chat);
    const sidebar = page.getByRole("navigation", { name: "Primary" });
    const row = sidebar.locator("[data-agent-id]", { hasText: chat });
    await expect(row).toBeVisible({ timeout: 20000 });
    // Under its workspace: the nearest workspace row above it is Star Catcher's.
    const workspace = await row.evaluate((element) => {
      const rows = [...document.querySelectorAll("[data-workspace-row]")];
      const above = rows.filter(
        (r) => r.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING,
      );
      return above.at(-1)?.querySelector("[data-workspace-id]")?.getAttribute("aria-label");
    });
    expect(workspace).toMatch(/^Star Catcher/);
    // Its row in the Supervisor's chat names the workspace, as any chat's row does.
    await expect(approval).toContainText("Star Catcher");
    await expect(approval).toContainText("haiku.txt");
    await approval.getByRole("button", { name: "Decline", exact: true }).click();
    await expect(approval).toHaveCount(0);
    await expect(
      start.getByRole("log").locator('[data-answered="Declined"]', { hasText: chat }).last(),
    ).toBeVisible();
  } finally {
    await cleanup();
  }
});
