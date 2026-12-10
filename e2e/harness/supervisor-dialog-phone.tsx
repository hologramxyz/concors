/**
 * Test-only page: the Supervisor's customize dialog in the phone's layout, for
 * e2e/supervisor-customize-phone.spec.ts. The phone shell has no way to open the dialog, so this
 * renders it as the shell would (CompactLayoutContext, the phone stylesheet, an iPhone's safe
 * areas). Never bundled.
 */
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { CompactLayoutContext } from "@/components/compact-layout";
import { TooltipProvider } from "@/components/ui/tooltip";
import { BotDialog } from "@/supervisor/bot-dialog";
import "@concors/supervisor-character/styles.css";
import "@/styles.css";
import "@/mobile/mobile.css";

declare global {
  interface Window {
    customizeSubmitted?: { name: string; body: string };
  }
}

const root = document.documentElement;
root.classList.toggle("dark", matchMedia("(prefers-color-scheme: dark)").matches);
// An iPhone 13's safe areas in portrait, which the native host would pass to the shell.
root.style.setProperty("--mobile-safe-top", "47px");
root.style.setProperty("--mobile-safe-bottom", "34px");
document.body.style.background = "var(--background)";

function Harness() {
  const [open, setOpen] = useState(true);
  return (
    <CompactLayoutContext value={true}>
      <TooltipProvider>
        <main className="p-5 text-foreground">
          <button type="button" onClick={() => setOpen(true)}>
            Customize
          </button>
        </main>
        {open && (
          <BotDialog
            title="Customize Supervisor"
            submit="Save"
            name="Supervisor"
            onSubmit={async (name, appearance) => {
              window.customizeSubmitted = { name, body: appearance.body };
            }}
            onClose={() => setOpen(false)}
          />
        )}
      </TooltipProvider>
    </CompactLayoutContext>
  );
}

const container = document.getElementById("root");
if (!container) throw new Error("Missing #root element");
createRoot(container).render(<Harness />);
