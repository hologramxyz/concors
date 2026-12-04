/**
 * Test-only page: the bot dialog in the phone's layout, for e2e/supervisor-bot-dialog-phone.spec.ts.
 * The phone shell has no way to open the dialog on this branch, so this renders it as the shell
 * would (CompactLayoutContext, the phone stylesheet, an iPhone's safe areas). Never bundled.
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
    botDialogSubmitted?: { name: string; role: string };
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
            New bot
          </button>
        </main>
        {open && (
          <BotDialog
            title="New bot"
            submit="Create"
            onSubmit={async (name, role) => {
              window.botDialogSubmitted = { name, role };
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
