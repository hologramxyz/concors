// Opt-in, never in the default or CI runs: it times how long a new body takes to draw, which only
// means something on a GPU. The headless shell draws WebGL on the CPU, where even a body it already
// built takes about as long to show again as the pending state waits, so the test failed there by
// chance. Named .gpu.ts so the default config does not pick it up; run it in full Chromium with
// the GPU, against the same daemons and app as the default run:
//   pnpm exec playwright test --config playwright.gpu.config.ts
import type { Locator } from "@playwright/test";
import { test, expect, signedIn } from "./signed-in.ts";

function radio(dialog: Locator, group: string, name: string) {
  return dialog
    .getByRole("radiogroup", { name: group, exact: true })
    .getByRole("radio", { name, exact: true });
}

/** Waits until every character in the dialog has drawn its current look. */
async function drawn(dialog: Locator) {
  const characters = dialog.locator(".supervisor-character");
  await expect(characters).toHaveCount(4);
  await expect
    .poll(
      () =>
        characters.evaluateAll((all) =>
          all.every((el) => el.getAttribute("data-material-status") === "ready"),
        ),
      { timeout: 15000 },
    )
    .toBe(true);
}

test("a body used for the first time dims the board and its tiles until it draws", async ({
  page,
}) => {
  test.setTimeout(90000);
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  await expect(page.getByTestId("supervisor-page")).toBeVisible();
  await page.getByRole("button", { name: "New bot", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "New bot" });
  await drawn(dialog);
  const board = dialog.locator("[data-bot-board] [data-bot-preview]").locator("..");
  // Every moment the board or a tile shows the pending state, recorded in the page.
  const watch = () =>
    page.evaluate(() => {
      const w = window as Window & { pendingSeen?: { board: boolean; tiles: number } };
      const seen = { board: false, tiles: 0 };
      w.pendingSeen = seen;
      const note = () => {
        if (document.querySelector("[data-body-pending]")) seen.board = true;
        seen.tiles = Math.max(seen.tiles, document.querySelectorAll("[data-tile-pending]").length);
      };
      new MutationObserver(note).observe(document.body, {
        subtree: true,
        attributes: true,
        childList: true,
        attributeFilter: ["data-body-pending", "data-tile-pending"],
      });
    });
  const seen = () =>
    page.evaluate(
      () => (window as Window & { pendingSeen?: { board: boolean; tiles: number } }).pendingSeen,
    );
  const settled = async () => {
    await drawn(dialog);
    await expect(dialog.locator("[data-body-pending], [data-tile-pending]")).toHaveCount(0);
    // Back at full opacity once its fade ends.
    await expect.poll(() => board.evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
  };

  // A body this page has not drawn yet: the board keeps its previous character, dimmed, and the
  // material and face tiles with it, until the new body draws.
  await watch();
  await radio(dialog, "Body", "Bear").check({ force: true });
  await settled();
  expect(await seen()).toEqual({ board: true, tiles: 3 + 9 });

  // One it already drew comes at once: no pending state.
  await radio(dialog, "Body", "Supervisor").check({ force: true });
  await settled();
  await watch();
  await radio(dialog, "Body", "Bear").check({ force: true });
  await settled();
  expect(await seen()).toEqual({ board: false, tiles: 0 });
});
