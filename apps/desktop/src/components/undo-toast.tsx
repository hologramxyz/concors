import type { ReactNode } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * The app's toast with Undo: a short line at the top of the window, Undo when there is something
 * to take back, and a close button. A deleted chat and a dismissed Needs you item use it.
 */
export function UndoToast({
  children,
  onUndo,
  onClose,
}: {
  children: ReactNode;
  onUndo?: (() => void) | undefined;
  onClose: () => void;
}) {
  return (
    <div
      role="status"
      className="fixed top-14 left-1/2 z-50 flex max-w-[90vw] -translate-x-1/2 items-center gap-3 rounded-md border bg-popover p-3 text-ui shadow-md duration-200 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-top-2"
    >
      <span className="min-w-0 truncate">{children}</span>
      {onUndo && (
        <Button type="button" variant="ghost" onClick={onUndo}>
          Undo
        </Button>
      )}
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label="Dismiss"
        className="text-muted-foreground"
        onClick={onClose}
      >
        <X />
      </Button>
    </div>
  );
}
