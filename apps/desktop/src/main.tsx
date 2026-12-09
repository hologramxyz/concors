import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { WindowChromeProvider } from "./window/provider";
import { suppressNativeContextMenu } from "./window/context-menu";
import { guardFileDrops } from "./window/file-drops";
import { markPointerFocus } from "./lib/pointer-focus";
// EXPLORATION ONLY (explore/design-language): ?design=a|b|c picks a design language direction.
import { applyDesignDirection } from "./design/direction";

import { App } from "./App.tsx";
import "@concors/supervisor-character/styles.css";
import "./styles.css";

const container = document.getElementById("root");
if (container === null) {
  throw new Error("Missing #root element");
}

applyDesignDirection();
suppressNativeContextMenu();
guardFileDrops();
markPointerFocus();

createRoot(container).render(
  <StrictMode>
    <WindowChromeProvider>
      <App />
    </WindowChromeProvider>
  </StrictMode>,
);
