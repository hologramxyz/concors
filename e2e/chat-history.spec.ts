import { createLocalBot } from "./support/bot-dock.ts";
import type { Page } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect, signedIn } from "./signed-in.ts";
import { seedProject } from "./support/projects.ts";
import { mockChatHistory } from "./support/chat-history.ts";
import { BEFORE_ZONE, columnOf, expectNoHardLine } from "./support/edge-pixels.ts";
import { chooseProvider } from "./support/agents.ts";
import { openSettingsPage } from "./support/settings-pages.ts";

async function openChat(page: Page, directory: string) {
  await signedIn(page);
  await page.goto("/");
  await seedProject(page, "Infinite history", directory);
  await page.getByRole("button", { name: "New tab options", exact: true }).click();
  await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
  await chooseProvider(page);
  return page.getByRole("log", { name: "Chat timeline" });
}

for (const width of [1360, 390]) {
  test(`chat automatically pages both ways with stable anchors at ${width}px`, async ({ page }) => {
    test.setTimeout(60_000);
    const directory = await mkdtemp(join(tmpdir(), "concors-history-browser-"));
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const history = await mockChatHistory(page);
    try {
      const timeline = await openChat(page, directory);
      await expect(timeline.getByText("History 0 message 639", { exact: true })).toBeVisible();
      if (width === 390) {
        await page.setViewportSize({ width, height: 844 });
        await page.getByRole("button", { name: "Collapse sidebar", exact: true }).click();
        // The chat wraps again until the sidebar has given it all its room.
        await expect
          .poll(() => page.locator(".sidebar-shell").evaluate((shell) => shell.clientWidth))
          .toBe(0);
      }
      await expect(page.getByRole("button", { name: /Load (earlier|newer) messages/ })).toHaveCount(
        0,
      );
      const scrollToEdge = (edge: "top" | "bottom") =>
        timeline.evaluate((viewport, edge) => {
          // Only user input may leave the bottom; a bare scrollTop write reads as layout churn.
          viewport.dispatchEvent(new WheelEvent("wheel", { deltaY: edge === "top" ? -1 : 1 }));
          viewport.scrollTop = edge === "top" ? 1 : viewport.scrollHeight;
          const top = viewport.getBoundingClientRect().top;
          const item = [...viewport.querySelectorAll<HTMLElement>("[data-message-id]")].find(
            (item) => item.getBoundingClientRect().bottom > top,
          );
          if (!item?.dataset.messageId) throw new Error("No visible message to anchor");
          return { id: item.dataset.messageId, offset: item.getBoundingClientRect().top - top };
        }, edge);
      const assertAnchor = async (anchor: { id: string; offset: number }) => {
        await expect
          .poll(() =>
            timeline.evaluate((viewport, anchor) => {
              const item = [...viewport.querySelectorAll<HTMLElement>("[data-message-id]")].find(
                (item) => item.dataset.messageId === anchor.id,
              );
              return item
                ? Math.abs(
                    item.getBoundingClientRect().top -
                      viewport.getBoundingClientRect().top -
                      anchor.offset,
                  )
                : Infinity;
            }, anchor),
          )
          .toBeLessThan(2);
      };
      for (let step = 0; step < 4; step++) {
        if (step === 2) {
          // With a full window, a late prepend used to drop the last 80 messages,
          // even if we had already scrolled all the way back to the bottom.
          const reads = history.requests.length;
          const resume = history.pauseNext("earlier");
          await timeline.evaluate((el) => {
            el.dispatchEvent(new WheelEvent("wheel", { deltaY: -1000 }));
            el.scrollTop = el.clientHeight * 0.8;
          });
          const pending = timeline.getByText("Loading earlier messages…");
          await expect(pending).toBeVisible();
          await expect.poll(() => history.requests.length).toBe(reads + 1);
          await scrollToEdge("bottom");
          await expect(page.getByRole("button", { name: "Latest", exact: true })).toHaveCount(0);
          resume();
          await expect(pending).toHaveCount(0);
          await expect(
            timeline.getByText("History 0 message 639", { exact: true }),
          ).toBeInViewport();
          expect(history.requests).toHaveLength(reads + 1);
        }
        const release = history.pauseNext("earlier");
        const before = history.requests.length;
        const anchor = await scrollToEdge("top");
        await expect.poll(() => history.requests.length).toBe(before + 1);
        await timeline.evaluate((viewport) => viewport.dispatchEvent(new Event("scroll")));
        expect(history.requests).toHaveLength(before + 1);
        release();
        await expect(timeline.locator("[data-message-position]").first()).toHaveAttribute(
          "data-message-position",
          String(480 - step * 80),
        );
        await assertAnchor(anchor);
        expect(await timeline.locator("[data-message-id]").count()).toBeLessThanOrEqual(240);
      }
      history.append();
      await expect(timeline.getByText("History 0 message 640", { exact: true })).toHaveCount(0);
      const navigation = page.locator('nav[aria-label="Your messages"]');
      await expect(navigation.locator("button")).toHaveCount(641);
      // Retrace the two trimmed pages immediately. Only the new live row needs a read.
      const reads = history.requests.length;
      for (const last of [559, 639]) {
        const anchor = await scrollToEdge("bottom");
        await expect(timeline.locator("[data-message-position]").last()).toHaveAttribute(
          "data-message-position",
          String(last),
        );
        await assertAnchor(anchor);
        expect(history.requests).toHaveLength(reads);
      }
      history.failNext("newer");
      await scrollToEdge("bottom");
      await expect.poll(() => history.requests.at(-1)?.after).toBe(639);
      await expect(timeline.getByRole("alert")).toContainText("History temporarily unavailable");
      const failedCount = history.requests.length;
      await timeline.evaluate((viewport) => viewport.dispatchEvent(new Event("scroll")));
      expect(history.requests).toHaveLength(failedCount);
      await timeline.getByRole("button", { name: "Retry loading messages" }).click();
      await expect(timeline.getByRole("alert")).toHaveCount(0);
      await scrollToEdge("bottom");
      await expect(timeline.getByText("History 0 message 640", { exact: true })).toBeVisible();
      await scrollToEdge("top");
      await expect(timeline.getByText("History 0 message 640", { exact: true })).toHaveCount(0);
      await page.getByRole("button", { name: "Latest", exact: true }).click();
      await expect(timeline.locator("[data-message-id]")).toHaveCount(80);
      await expect(timeline.getByText("History 0 message 640", { exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "Latest", exact: true })).toHaveCount(0);
      // The merged navigator jumps across trimmed windows, on desktop and narrow panes.
      for (const position of [100, 640]) {
        if (width >= 640) {
          await expect(page.getByRole("button", { name: "Browse your messages" })).toBeHidden();
          await navigation.locator(`button[aria-label^="Message ${position + 1} of"]`).focus();
          await page.keyboard.press("Enter");
        } else {
          await page.getByRole("button", { name: "Browse your messages", exact: true }).click();
          await page
            .getByRole("dialog", { name: "Your messages", exact: true })
            .getByRole("button", {
              name: `${position + 1} History 0 message ${position}`,
              exact: true,
            })
            .click();
        }
        await expect(
          timeline.getByText(`History 0 message ${position}`, { exact: true }),
        ).toBeInViewport();
        expect(await timeline.locator("[data-message-id]").count()).toBeLessThanOrEqual(240);
        await expect(
          navigation.locator(`button[aria-label^="Message ${position + 1} of"]`),
        ).toHaveAttribute("aria-current", "location");
      }
      const release = history.pauseNext("earlier");
      await scrollToEdge("top");
      await expect(timeline.getByRole("status")).toContainText("Loading earlier messages");
      history.truncate();
      await expect(timeline.getByText("History 1 message 119", { exact: true })).toBeVisible();
      release();
      await expect(timeline.getByText(/History 0 message/)).toHaveCount(0);
      await page.screenshot({ path: test.info().outputPath(`infinite-history-${width}.png`) });
      expect(errors).toEqual([]);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
}

test("a reopened chat asks again for what it missed, and its retry fills it in", async ({
  page,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-history-lost-"));
  const history = await mockChatHistory(page);
  try {
    const timeline = await openChat(page, directory);
    await expect(timeline.getByText("History 0 message 639", { exact: true })).toBeVisible();
    await page.clock.install();
    const reopen = async () => {
      await openSettingsPage(page, "Appearance");
      history.appendUnseen(3);
      await page.getByRole("button", { name: "Back to app", exact: true }).click();
    };

    // One lost answer: the app asks again by itself, and nothing is said.
    history.lose("newer");
    const asked = history.requests.length;
    await reopen();
    await expect.poll(history.lostCount).toBe(1);
    history.lose(undefined);
    await history.advanceTime(16_000);
    await expect(timeline.getByText("History 0 message 642", { exact: true })).toBeVisible();
    expect(history.requests).toHaveLength(asked + 2);
    await expect(timeline.getByRole("alert")).toHaveCount(0);

    // No answer at all: it says so without doubting a message nobody sent.
    history.lose("newer");
    await reopen();
    await expect.poll(history.lostCount).toBe(2);
    await history.advanceTime(16_000);
    await expect.poll(history.lostCount).toBe(3);
    await history.advanceTime(21_000);
    const alert = timeline.getByRole("alert");
    await expect(alert).toContainText("The machine didn’t answer.");
    await expect(alert).not.toContainText("may not have gone through");
    // A live reply lands past the messages still missing.
    history.append();
    history.lose(undefined);
    await alert.getByRole("button", { name: "Retry loading messages" }).click();
    await expect(alert).toHaveCount(0);
    // The messages from before stay loaded above the ones filled in.
    await expect(timeline.getByText("History 0 message 562", { exact: true })).toBeAttached();
    for (const position of [643, 644, 645, 646])
      await expect(
        timeline.getByText(`History 0 message ${position}`, { exact: true }),
      ).toBeVisible();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("folded activity that fits on one screen pages on scroll input without a click", async ({
  page,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-folded-history-"));
  try {
    const history = await mockChatHistory(page, undefined, (item) =>
      item.position === 639
        ? item
        : {
            ...item,
            turnId: "activity-turn",
            kind: "tool",
            title: "Run command",
            text: `echo step ${item.position}`,
            presentation: { type: "shell", command: `echo step ${item.position}` },
          },
    );
    const timeline = await openChat(page, directory);
    const tail = timeline.getByText("History 0 message 639", { exact: true });
    await expect.poll(() => history.requests.length).toBe(3);
    await expect(
      timeline.getByRole("button", { name: /Load (earlier|newer) messages/ }),
    ).toHaveCount(0);
    await expect(tail).toBeInViewport();
    expect(history.requests).toHaveLength(3);
    await timeline.hover();
    await page.mouse.wheel(0, -120);
    await expect(tail).toHaveCount(0);
    expect(history.requests).toHaveLength(4);
    await timeline.press("PageDown");
    await expect(tail).toBeInViewport();
    expect(history.requests).toHaveLength(4);
    // Touch can also cross a boundary where there is no scrollable space.
    await timeline.evaluate((el) => {
      const touch = (clientY: number) => new Touch({ identifier: 1, target: el, clientY });
      el.dispatchEvent(new TouchEvent("touchstart", { bubbles: true, touches: [touch(100)] }));
      el.dispatchEvent(new TouchEvent("touchmove", { bubbles: true, touches: [touch(180)] }));
      el.dispatchEvent(new TouchEvent("touchend", { bubbles: true }));
    });
    await expect(tail).toHaveCount(0);
    expect(history.requests).toHaveLength(4);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("a message dissolves under the chat's top edge, with no line where the fade starts", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const directory = await mkdtemp(join(tmpdir(), "concors-history-fade-"));
  // Messages taller than the fade, so one covers all of it.
  await mockChatHistory(page, undefined, (item) => ({
    ...item,
    text: `${item.text}\n\n\n\n` + "Last line",
  }));
  try {
    const timeline = await openChat(page, directory);
    await expect(timeline.getByText("History 0 message 639")).toBeVisible();
    // The bubble's fill alone, in the text's colour: the hardest thing a chat could scroll away.
    await page.addStyleTag({
      content:
        ".mobile-user-bubble { background: var(--ds-text-primary) !important } " +
        ".mobile-user-bubble * { -webkit-text-fill-color: transparent !important }",
    });
    const message = timeline.locator('[data-message-id="history-0-620"] .mobile-user-bubble');
    const blur = page.locator('[data-edge-fade="large"] > [data-edge-blur="start"]').first();
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await timeline.evaluate((node) => {
      node.dispatchEvent(new WheelEvent("wheel", { deltaY: -1 }));
      node.scrollTop -= 400;
    });
    await expect(blur).toBeVisible();
    const zone = await blur.boundingBox();
    if (!zone) throw new Error("Expected the fade on screen");
    expect(zone.height).toBe(48);
    const start = zone.y + zone.height;
    for (const colorScheme of ["light", "dark"] as const)
      for (const reducedMotion of ["no-preference", "reduce"] as const) {
        await page.emulateMedia({ colorScheme, reducedMotion });
        const place = async () => {
          const bubble = await message.boundingBox();
          if (!bubble) throw new Error("Expected the message on screen");
          return bubble;
        };
        // Its foot 18 below where the fade starts, the rest of it through the zone.
        const by = (bubble: { y: number; height: number }) =>
          bubble.y + bubble.height - (start + BEFORE_ZONE + 2);
        await timeline.evaluate(
          (node, by) => {
            node.dispatchEvent(new WheelEvent("wheel", { deltaY: by }));
            node.scrollTop += by;
          },
          by(await place()),
        );
        await page.mouse.move(5, 5);
        await page.waitForTimeout(300);
        const bubble = await place();
        expect(Math.abs(by(bubble))).toBeLessThanOrEqual(1);
        const x = bubble.x + bubble.width / 2;
        const steps = await columnOf(page, x, start + BEFORE_ZONE, zone.y, {
          x: bubble.x - 40,
          y: start + BEFORE_ZONE,
        });
        expectNoHardLine(steps, start - bubble.y, `${colorScheme}, ${reducedMotion}`);
      }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
for (const singleRun of [false, true]) {
  test(`one upward wheel gesture stops after one page of ${singleRun ? "merged" : "short"} activity`, async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const directory = await mkdtemp(join(tmpdir(), "concors-folded-scroll-"));
    try {
      // The page starts midway through a turn. Prepending earlier calls changes the
      // first activity's ID, and may add very little (or no) height to the timeline.
      const history = await mockChatHistory(page, undefined, (item) =>
        item.position >= 617 || (!singleRun && item.position % 25 === 0)
          ? item
          : {
              ...item,
              turnId: singleRun ? "long-turn" : `turn-${Math.floor(item.position / 25)}`,
              kind: "tool",
              title: "Run command",
              presentation: { type: "shell", command: `echo step ${item.position}` },
            },
      );
      const timeline = await openChat(page, directory);
      await expect(timeline.getByText("History 0 message 639", { exact: true })).toBeInViewport();
      const release = history.pauseNext("earlier");
      await timeline.hover();
      await page.mouse.wheel(0, -2000);
      await expect(timeline.getByText("Loading earlier messages…")).toBeVisible();
      await expect.poll(() => timeline.evaluate((el) => el.scrollTop)).toBe(0);
      const message = timeline.locator(`[data-message-position="${singleRun ? 617 : 575}"]`);
      const top = () => message.evaluate((el) => el.getBoundingClientRect().top);
      await expect(message).toBeInViewport();
      const before = await top();
      release();
      await expect(timeline.locator('[data-message-position="480"]')).toBeAttached();
      // Let scroll events from restoring the anchor and the resize observer run.
      await timeline.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
      );
      expect(history.requests).toHaveLength(2);
      await expect(message).toBeInViewport();
      expect(Math.abs((await top()) - before)).toBeLessThan(2);
      // A second gesture works even if the prepend folded into a single header.
      await timeline.hover();
      await page.mouse.wheel(0, -2000);
      await expect(timeline.locator('[data-message-position="400"]')).toBeAttached();
      expect(history.requests).toHaveLength(3);
      if (singleRun) {
        // Even with some scroll range, the full window's only messages are in
        // the page a third prepend would evict. A small reversal must keep them.
        await timeline.hover();
        await page.mouse.wheel(0, 80);
        await expect.poll(() => timeline.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
        await page.mouse.wheel(0, -160);
        await expect.poll(() => timeline.evaluate((el) => el.scrollTop)).toBe(0);
        await expect(
          timeline.getByRole("button", { name: /Load (earlier|newer) messages/ }),
        ).toHaveCount(0);
        expect(history.requests).toHaveLength(3);
        await expect(message).toBeInViewport();
      }
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
}

test("a machine bot pages back and forward without following the wrong end", async ({ page }) => {
  test.setTimeout(60000);
  await mockChatHistory(page);
  await signedIn(page);
  await page.goto("/");
  await createLocalBot(page, "Custom");
  const log = page.getByRole("log", { name: "Conversation" });
  const row = (n: number) => log.locator(`[data-team-message="history-0-${n}"]`);
  await expect(row(639)).toBeInViewport();
  for (const start of [560, 480, 400]) {
    await log.evaluate((el) => {
      el.scrollTop = 0;
    });
    await expect(row(start - 80)).toBeAttached();
    await expect(row(start)).toBeInViewport();
  }
  await expect(row(639)).toHaveCount(0);
  await log.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await expect(row(639)).toBeAttached();
  await expect(row(559)).toBeInViewport();
  await expect(row(639)).not.toBeInViewport();
  await log.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await expect(row(639)).toBeInViewport();
});

test("a prompt sent while the chat's opening read is unanswered shows its turn", async ({
  page,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-history-opening-"));
  // The machine answers a read from before the turn, and on a busy one that answer reaches the app
  // after the turn's first rows.
  await page.routeWebSocket("ws://127.0.0.1:7429/ws", (socket) => {
    const server = socket.connectToServer();
    const reads = new Set<string>();
    const late: (string | Buffer)[] = [];
    let turn = false;
    socket.onMessage((raw) => {
      const request = JSON.parse(String(raw));
      if (request.type === "agent.request" && request.operation.kind === "read" && !turn)
        reads.add(request.requestId);
      server.send(raw);
    });
    server.onMessage((raw) => {
      const event = JSON.parse(String(raw));
      if (event.type === "agent.result" && reads.has(event.requestId) && !turn) {
        late.push(raw);
        return;
      }
      socket.send(raw);
      if (event.type !== "agent.item" || turn) return;
      turn = true;
      for (const answer of late.splice(0)) socket.send(answer);
    });
  });
  try {
    const timeline = await openChat(page, directory);
    const composer = page.getByRole("textbox", { name: "Message Codex", exact: true });
    await expect(composer).toBeEnabled();
    await composer.fill("hello before the history answers");
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(timeline.getByText("hello before the history answers")).toBeVisible();
    await expect(page.getByRole("button", { name: "Copy message", exact: true })).toHaveCount(1);
    await expect(page.locator("[data-chat-latest]")).toHaveCount(0);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
