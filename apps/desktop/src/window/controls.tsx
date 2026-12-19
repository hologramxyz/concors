import { Copy, Minus, Square, X } from "lucide-react";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useWindowChrome } from "./context";

export function WindowControls() {
  const { enabled, maximized, actions } = useWindowChrome();
  if (!enabled || !actions) return null;
  return (
    // Its own provider: the sign-in and loading screens draw these outside the app's.
    <TooltipProvider>
      <div
        role="group"
        aria-label="Window controls"
        data-tauri-drag-region="false"
        className="ml-1 flex shrink-0 items-center border-l border-border pl-1 text-muted-foreground"
      >
        {[
          { label: "Minimize window", Icon: Minus, action: actions.minimize },
          {
            label: maximized ? "Restore window" : "Maximize window",
            Icon: maximized ? Copy : Square,
            action: actions.toggleMaximize,
          },
          { label: "Close window", Icon: X, action: actions.close },
        ].map(({ label, Icon, action }) => (
          <SidebarTooltip key={label} place="title-bar" content={label}>
            <button
              type="button"
              aria-label={label}
              onClick={() => void action().catch(console.error)}
              className={`flex h-7 w-8 items-center justify-center rounded-sm outline-none focus-visible:ring-1 focus-visible:ring-ring ${label === "Close window" ? "hover:bg-status-danger-mark hover:text-white" : "hover:bg-muted hover:text-foreground"}`}
            >
              <Icon className="size-3.5" aria-hidden="true" />
            </button>
          </SidebarTooltip>
        ))}
      </div>
    </TooltipProvider>
  );
}

/** The sign-in screen has no tabs to host controls, or to drag the window by on macOS. */
export function StandaloneWindowBar() {
  const { enabled, inset } = useWindowChrome();
  if (inset) return <div data-tauri-drag-region className="fixed inset-x-0 top-0 z-40 h-13" />;
  if (!enabled) return null;
  return (
    <div
      data-tauri-drag-region
      className="fixed inset-x-2 top-2 z-40 flex h-9 items-center justify-end select-none"
    >
      <WindowControls />
    </div>
  );
}
