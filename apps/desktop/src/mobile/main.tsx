import { createRoot } from "react-dom/client";
import { IconProvider } from "@/components/icon-provider";
import { MobileApp } from "./shell";
import { hostAction, sendHost } from "./bridge";
import { openExternal } from "./external";
import { markPointerFocus } from "@/lib/pointer-focus";
import { installRandomUUID } from "./platform";
import "../styles.css";
import "./mobile.css";
installRandomUUID(crypto);
markPointerFocus();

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
