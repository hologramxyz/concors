import { invoke, isTauri } from "@tauri-apps/api/core";
import { staticDemo } from "@/agents/static-demo";

/** Whether this host can open a page in the person's browser; the phone bundle cannot yet. */
export const canOpenPages = true;

/** Whether an attached page opens in a tab of its project; the phone opens it in its own view. */
export const pageTabs = true;

/**
 * Opens an HTML page in the person's default browser. The desktop app writes it to its cache and
 * has the system open it (`src-tauri/src/pages.rs`); a browser opens it in a new tab. Call it from
 * the click itself: a browser only opens a tab for a click, so the tab opens at once and the page
 * fills it when `page` has been put together.
 */
export async function openPage(name: string, page: Promise<string>): Promise<void> {
  if (isTauri()) {
    const bytes = new TextEncoder().encode(await page);
    await invoke("open_page", bytes, { headers: { "x-file-name": encodeURIComponent(name) } });
    return;
  }
  const tab = window.open("", "_blank");
  if (!tab) {
    page.catch(() => undefined);
    throw new Error("Allow pop-ups for Concors to open the page.");
  }
  tab.opener = null;
  try {
    const url = URL.createObjectURL(new Blob([await page], { type: "text/html" }));
    tab.location.href = url;
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (cause) {
    tab.close();
    throw cause;
  }
}

/** The interactive copy runs only in the external browser's sandbox. */
export function openDemo(name: string, base64: Promise<string>) {
  return openPage(name, base64.then(staticDemo));
}
