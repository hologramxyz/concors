import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Its room under a page's own header, and from the window's edges. */
const GAP = 8;

/**
 * The app's toast with Undo: a short line at the top of the window, Undo when there is something
 * to take back, and a close button. A deleted chat and a dismissed Needs you item use it. Where a
 * page floats its own header at the top (the Supervisor's avatar, name and pill, marked
 * `data-toast-clear`), the toast sits just below it, centred on it, never over it.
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
  const [spot, setSpot] = useState<{ top: number; left: number }>();
  useLayoutEffect(() => {
    const toast = root.current;
    if (!toast) return;
    const place = () => {
      const header = [...document.querySelectorAll("[data-toast-clear]")]
        .map((element) => element.getBoundingClientRect())
        .find((rect) => rect.width > 0);
      if (!header) return setSpot(undefined);
      // On the header's own axis, kept whole inside the window at its narrowest.
      const half = toast.offsetWidth / 2;
      const centre = header.left + header.width / 2;
      const left = Math.min(Math.max(centre, half + GAP), window.innerWidth - half - GAP);
      setSpot({ top: header.bottom + GAP, left });
    };
    place();
    // Again whenever the window or the header's column changes, as when the sidebar opens.
    const observer = new ResizeObserver(place);
    for (const element of document.querySelectorAll("[data-toast-clear]"))
      observer.observe(element.parentElement ?? element);
    window.addEventListener("resize", place);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", place);
    };
  }, []);
  return (
    <div
      ref={root}
      role="status"
      style={spot}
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
