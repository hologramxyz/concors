import type { Page } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect, signedIn } from "./signed-in.ts";
import { seedProject } from "./support/projects.ts";
import { mockChatHistory } from "./support/chat-history.ts";
import { chooseProvider, openStepRuns } from "./support/agents.ts";

async function checkReadingPosition(page: Page, expandedActivity: boolean) {
  const directory = await mkdtemp(join(tmpdir(), "concors-chat-switch-"));
  const notes = "Release notes";
  const design = "Design review";
  const openChat = async (workspace: string) => {
    await page
      .getByRole("list", { name: `${workspace} tabs`, exact: true })
      .locator("button[data-agent-id]")
      .click();
  };
  const newChat = async () => {
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    await expect(timeline.getByText("History 0 message 639", { exact: true })).toBeInViewport();
  };
  const timeline = page.getByRole("log", { name: "Chat timeline" });
  const latest = page.getByRole("button", { name: "Latest", exact: true });
  const distanceFromBottom = () =>
    timeline.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight);

  try {
    await page.clock.install();
    const history = await mockChatHistory(page, undefined, (item) =>
      expandedActivity && item.position >= 580 && item.position <= 630
        ? {
            ...item,
            turnId: "activity-turn",
            kind: "tool",
            title: "Run command",
            text: `echo step ${item.position}`,
            presentation: { type: "shell", command: `echo step ${item.position}` },
          }
        : item,
    );
    await signedIn(page);
    await page.goto("/");
    const first = await mkdtemp(join(directory, "first-"));
    const second = await mkdtemp(join(directory, "second-"));
    await seedProject(page, notes, first);
    await newChat();
    await timeline.hover();
    if (expandedActivity) {
      // A sign-in prompt can put the activity just above the viewport. Scroll as a reader
      // would so following stops before Playwright tries to click the activity.
      await page.mouse.wheel(0, -230);
      await expect(latest).toBeVisible();
      const activity = timeline.getByRole("button", {
        name: /^(?:Ran|Read|Created|Edited|Searched|Used) /,
      });
      await expect(activity).toBeInViewport();
      await activity.click();
      await openStepRuns(timeline);
      const row = timeline.locator('[data-message-id="history-0-607"]');
      await expect(row).toBeVisible();
      await expect
        .poll(() =>
          row.evaluate((el) => (el.closest("[data-collapse-panel]") as HTMLElement).style.height),
        )
        .toBe("");
      const timelineBounds = await timeline.boundingBox();
      const rowBounds = await row.boundingBox();
      if (!timelineBounds || !rowBounds)
        throw new Error("Expected visible timeline and activity row");
      const top = timelineBounds.y;
      const offset = rowBounds.y - top;
      await timeline.hover();
      await page.mouse.wheel(0, offset + 4);
      await expect
        .poll(async () => ((await row.boundingBox())?.y ?? Infinity) - top)
        .toBeLessThanOrEqual(1);
    } else {
      await page.mouse.wheel(0, -1200);
    }
    await expect(latest).toBeVisible();
    const reading = await timeline.evaluate((viewport) => {
      const top = viewport.getBoundingClientRect().top;
      const row = Array.from(viewport.querySelectorAll("[data-message-id]")).find(
        (item) => item.getBoundingClientRect().bottom > top,
      );
      if (!row) throw new Error("Reading position missing");
      return {
        id: row.getAttribute("data-message-id"),
        offset: row.getBoundingClientRect().top - top,
      };
    });
    if (expandedActivity) expect(reading.id).toBe("history-0-607");
    const firstPane = await timeline.evaluate((el) =>
      el.closest("[data-pane-id]")?.getAttribute("data-pane-id"),
    );
    if (!firstPane) throw new Error("Chat pane missing");
    const firstTimelineSelector = `[data-pane-id="${firstPane}"] [role="log"]`;
    const firstTimeline = page.locator(firstTimelineSelector);
    const reopenAtReadingPosition = async () => {
      const [offsets] = await Promise.all([
        page.evaluate(
          ({ selector, id }) =>
            new Promise<(number | null)[]>((resolve) => {
              const samples: (number | null)[] = [];
              const sample = () => {
                const viewport = document.querySelector(selector);
                if (viewport?.clientHeight) {
                  const row = viewport.querySelector(`[data-message-id="${id}"]`);
                  samples.push(
                    row
                      ? row.getBoundingClientRect().top - viewport.getBoundingClientRect().top
                      : null,
                  );
                }
                if (samples.length < 4) requestAnimationFrame(sample);
                else resolve(samples);
              };
              requestAnimationFrame(sample);
            }),
          { selector: firstTimelineSelector, id: reading.id },
        ),
        openChat(notes),
      ]);
      for (const offset of offsets) {
        if (offset === null) throw new Error("The saved message was missing in a visible frame");
        expect(Math.abs(offset - reading.offset)).toBeLessThanOrEqual(2);
      }
      await expect(latest).toBeVisible();
    };

    await seedProject(page, design, second);
    await newChat();
    await reopenAtReadingPosition();
    await openChat(design);
    await expect.poll(distanceFromBottom).toBeLessThanOrEqual(2);

    // Once the inactive workspace has expired, its chat remounts from cached history.
    await history.advanceTime(11 * 60 * 1000);
    await expect(firstTimeline).toHaveCount(0);
    await reopenAtReadingPosition();
    await openChat(design);
    await expect.poll(distanceFromBottom).toBeLessThanOrEqual(2);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

test("switching workspaces restores the reading position on a message", async ({ page }) => {
  await checkReadingPosition(page, false);
});

test("switching workspaces restores the reading position inside an expanded activity", async ({
  page,
}) => {
  await checkReadingPosition(page, true);
});
