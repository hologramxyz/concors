import type { Page } from "@playwright/test";

import desktop from "../../apps/desktop/package.json" with { type: "json" };

const SETUP_KEY = "concors.setup.v1";
const WHATS_NEW_KEY = "concors.whats-new.v1";

/**
 * Every spec starts on a fresh device, where first-run setup would cover the app it drives.
 * Marks setup as already skipped, unless a spec decided otherwise before this runs.
 *
 * A device past setup counts as an upgraded install, which opens What's new over the app when
 * the running version has highlights. Marks this version's highlights as seen too.
 */
export async function skipSetup(page: Page) {
  await page.addInitScript(
    ({ setupKey, whatsNewKey, version }) => {
      if (window !== window.top) return;
      if (localStorage.getItem(setupKey) === null)
        localStorage.setItem(setupKey, JSON.stringify({ status: "done", outcome: "skipped" }));
      if (localStorage.getItem(whatsNewKey) === null)
        localStorage.setItem(
          whatsNewKey,
          JSON.stringify({ lastLaunchedVersion: version, seenVersion: version }),
        );
    },
    { setupKey: SETUP_KEY, whatsNewKey: WHATS_NEW_KEY, version: desktop.version },
  );
}
