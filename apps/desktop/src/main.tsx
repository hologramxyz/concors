import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { IconProvider } from "./components/icon-provider";
import { WindowChromeProvider } from "./window/provider";
import { suppressNativeContextMenu } from "./window/context-menu";
import { guardFileDrops } from "./window/file-drops";
import { markPointerFocus } from "./lib/pointer-focus";

import { App } from "./App.tsx";
// Keep xterm's stylesheet before the app's overrides, independent of when the pane loads.
import "@xterm/xterm/css/xterm.css";
import "./styles.css";

const container = document.getElementById("root");
if (container === null) {
  throw new Error("Missing #root element");
}

suppressNativeContextMenu();
guardFileDrops();
markPointerFocus();

createRoot(container).render(
  <StrictMode>
    <WindowChromeProvider>
      <IconProvider>
        <App />
      </IconProvider>
    </WindowChromeProvider>
  </StrictMode>,
);
