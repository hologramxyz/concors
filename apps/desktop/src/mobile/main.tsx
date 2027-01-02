import { createRoot } from "react-dom/client";
import { IconProvider } from "@/components/icon-provider";
import { MobileApp } from "./shell";
import { getHostState, hostAction, restartDraftStorage, sendHost } from "./bridge";
import { openExternal } from "./external";
import { markPointerFocus } from "@/lib/pointer-focus";
import { installRandomUUID } from "./platform";
import { setDraftStorage } from "@/agents/draft";
import { hostDraftStorage } from "./drafts";
import "../styles.css";
import "./mobile.css";
installRandomUUID(crypto);
markPointerFocus();
// Before the first chat renders: a draft is read the moment its composer does.
const savedDrafts = hostDraftStorage(getHostState, (key, value) => {
  // The draft stays on screen and in memory; the next keystroke saves it again.
  void hostAction({ kind: "draft", key, value }).catch(() => undefined);
});
// Two hosts keep drafts: the web one across a reload, the native one across a page restart.
setDraftStorage({
  getItem: (key) => savedDrafts.getItem(key) ?? restartDraftStorage.getItem(key),
  setItem(key, value) {
    restartDraftStorage.setItem(key, value);
    savedDrafts.setItem(key, value);
  },
  removeItem(key) {
    restartDraftStorage.removeItem(key);
    savedDrafts.removeItem(key);
  },
});

// Opaque-origin offline renderers cannot use the browser clipboard directly.
Object.defineProperty(navigator, "clipboard", {
  configurable: true,
  value: {
    writeText: async (text: string) => {
      await hostAction({ kind: "clipboard", text });
    },
  },
});
document.addEventListener("click", (event) => {
  if (event.defaultPrevented) return;
  const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
  if (!link) return;
  event.preventDefault();
  void openExternal(link.getAttribute("href") ?? "").catch(() => undefined);
});
const root = document.getElementById("root");
if (!root) throw new Error("Missing mobile UI root");
createRoot(root).render(
  <IconProvider>
    <MobileApp />
  </IconProvider>,
);
sendHost({ type: "ready" });
