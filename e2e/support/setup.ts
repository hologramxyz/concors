import type { Page } from "@playwright/test";

const SETUP_KEY = "concors.setup.v1";
const WHATS_NEW_KEY = "concors.whats-new.v1";

/**
 * Every spec starts on a fresh device, where first-run setup would cover the app it drives.
 * Marks setup as already skipped, unless a spec decided otherwise before this runs. A device past
 * setup is shown the release's What's new walkthrough, which would cover the app just the same, so
 * it is marked as already read, for this and any later version.
 */
export async function skipSetup(page: Page) {
  await page.addInitScript(
    ([setup, whatsNew]) => {
      if (window !== window.top) return;
      if (localStorage.getItem(setup) === null)
        localStorage.setItem(setup, JSON.stringify({ status: "done", outcome: "skipped" }));
      if (localStorage.getItem(whatsNew) === null)
        localStorage.setItem(
          whatsNew,
          JSON.stringify({ lastLaunchedVersion: "0.0.0", seenVersion: "9999.0.0" }),
        );
    },
    [SETUP_KEY, WHATS_NEW_KEY] as const,
  );
}
