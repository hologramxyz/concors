import { invoke, isTauri } from "@tauri-apps/api/core";
import { PLATFORM } from "@/lib/platform";
import type { BrowserCommand, BrowserStatus } from "@/files/browser-session";

export const browserTab: BrowserCommand | null =
  PLATFORM === "macos" && isTauri()
    ? (id, action) => invoke<BrowserStatus>("browser_tab", { id, action })
    : null;
