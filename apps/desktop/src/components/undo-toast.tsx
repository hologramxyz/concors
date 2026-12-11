import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";

/** The toast's usual top (`top-14`), and its room under a header it would cover. */
const TOP = 56;
const GAP = 8;

/**
 * The app's toast with Undo: a short line at the top of the window, Undo when there is something
 * to take back, and a close button. A deleted chat and a dismissed Needs you item use it. Where a
 * page floats its own header at the top (the Supervisor's name and avatar, marked
 * `data-toast-clear`), the toast drops just below it rather than cover it.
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
  const root = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState<number>();
  useLayoutEffect(() => {
    const toast = root.current;
    if (!toast) return;
    // Against its usual place, wherever it sits now, so it moves back once nothing is in the way.
    const place = () => {
      const { left, right, height } = toast.getBoundingClientRect();
      const covered = [...document.querySelectorAll("[data-toast-clear]")]
        .map((element) => element.getBoundingClientRect())
        .filter(
          (rect) =>
            rect.width > 0 &&
            rect.left < right &&
            rect.right > left &&
            rect.top < TOP + height &&
            rect.bottom > TOP,
        );
      setTop(covered.length ? Math.max(...covered.map((rect) => rect.bottom)) + GAP : undefined);
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
    // Placed once it shows, and again with the window.
  }, []);
  return (
    <div
      ref={root}
      role="status"
      style={top !== undefined ? { top } : undefined}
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
