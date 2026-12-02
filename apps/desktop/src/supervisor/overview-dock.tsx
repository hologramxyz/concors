import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { X } from "lucide-react";
import {
  clampOverviewWidth,
  DEFAULT_OVERVIEW_WIDTH,
  overviewBounds,
  OVERVIEW_WIDTH_KEY,
  savedOverviewWidth,
} from "./overview-width";

export function OverviewDock({
  open,
  onClose,
  start,
  children,
}: {
  open: boolean;
  onClose: () => void;
  /** What sits at the start of the panel's top line, across from its close button. */
  start?: ReactNode;
  children: ReactNode;
}) {
  const shell = useRef<HTMLElement>(null);
  const drag = useRef<{ x: number; width: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  // Just after a drag, the edge keeps its hover look until the pointer moves again, wherever it
  // is: it is held at rest until then.
  const [settled, setSettled] = useState(false);
  const [present, setPresent] = useState(open);
  const [available, setAvailable] = useState(1000);
  const [preferred, setPreferred] = useState(() => {
    try {
      return savedOverviewWidth(localStorage.getItem(OVERVIEW_WIDTH_KEY));
    } catch {
      return DEFAULT_OVERVIEW_WIDTH;
    }
  });
  useLayoutEffect(() => {
    const parent = shell.current?.parentElement;
    if (!parent) return;
    const measure = () => setAvailable(parent.clientWidth);
    const observer = new ResizeObserver(measure);
    measure();
    observer.observe(parent);
    return () => observer.disconnect();
  }, []);
  if (open && !present) setPresent(true);
  useEffect(() => {
    if (open || !present) return;
    const timer = setTimeout(() => setPresent(false), 220);
    return () => clearTimeout(timer);
  }, [open, present]);
  const bounds = overviewBounds(available);
  const width = clampOverviewWidth(preferred, bounds);
  const remember = (next: number) => {
    setPreferred(next);
    try {
      localStorage.setItem(OVERVIEW_WIDTH_KEY, String(next));
    } catch {
      // The current panel still resizes when storage is unavailable.
    }
  };
  const resize = (next: number) => {
    if (bounds.min < bounds.max) remember(clampOverviewWidth(next, bounds));
  };
  const stop = () => {
    if (!drag.current) return;
    drag.current = null;
    delete document.documentElement.dataset["paneResizing"];
    setDragging(false);
    setSettled(true);
  };
  // A drag ends however the pointer leaves it: released outside the window, the window losing
  // focus, or the panel going away mid-drag, which must not leave the app unselectable.
  useEffect(() => {
    if (!dragging) return;
    window.addEventListener("pointerup", stop);
    window.addEventListener("blur", stop);
    return () => {
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("blur", stop);
    };
  });
  useEffect(
    () => () => {
      if (drag.current) delete document.documentElement.dataset["paneResizing"];
    },
    [],
  );
  return (
    <aside
      ref={shell}
      aria-label="Overview"
      aria-hidden={!open}
      inert={!open}
      style={{ width: open ? width : 0 }}
      className={`relative flex-none overflow-hidden motion-safe:transition-[width] motion-safe:duration-200 motion-safe:ease-out ${dragging ? "!transition-none" : ""}`}
      onTransitionEnd={(event) => {
        if (event.target === event.currentTarget && event.propertyName === "width" && !open)
          setPresent(false);
      }}
    >
      {(open || present) && (
        <div
          style={{ width }}
          className="absolute inset-y-0 right-0 flex flex-col border-l bg-sidebar text-ui text-sidebar-foreground"
        >
          <div
            role="separator"
            aria-label="Resize Overview"
            aria-orientation="vertical"
            aria-valuemin={bounds.min}
            aria-valuemax={bounds.max}
            aria-valuenow={width}
            aria-valuetext={`${width} pixels`}
            tabIndex={0}
            title="Drag to resize. Double-click to reset."
            className={`absolute inset-y-0 left-0 z-30 w-1.5 cursor-col-resize touch-none focus-visible:bg-primary/30 focus-visible:outline-none ${dragging ? "bg-primary/30" : settled ? "" : "hover:bg-primary/30"}`}
            onPointerDown={(event) => {
              if (event.button !== 0) return;
              // Otherwise the press starts a text selection that sweeps across the chat as the
              // pointer moves, and a double-click selects a word; a selection made before stays.
              event.preventDefault();
              drag.current = { x: event.clientX, width };
              setDragging(true);
              setSettled(false);
              event.currentTarget.focus({ preventScroll: true });
              // The split panes' rule: the resize cursor and no selection anywhere while it runs.
              document.documentElement.dataset["paneResizing"] = "column";
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => {
              if (drag.current) resize(drag.current.width + drag.current.x - event.clientX);
              else if (settled) setSettled(false);
            }}
            onPointerLeave={() => !drag.current && setSettled(false)}
            onPointerUp={(event) => {
              if (event.currentTarget.hasPointerCapture(event.pointerId))
                event.currentTarget.releasePointerCapture(event.pointerId);
              stop();
            }}
            onLostPointerCapture={stop}
            onPointerCancel={stop}
            onDoubleClick={() => remember(DEFAULT_OVERVIEW_WIDTH)}
            onKeyDown={(event) => {
              const next =
                event.key === "ArrowLeft"
                  ? width + 16
                  : event.key === "ArrowRight"
                    ? width - 16
                    : event.key === "Home"
                      ? bounds.min
                      : event.key === "End"
                        ? bounds.max
                        : null;
              if (next === null) return;
              event.preventDefault();
              event.stopPropagation();
              resize(next);
            }}
          />
          <div className="mx-2 mt-2 flex h-7 shrink-0 items-center justify-between px-1 select-none">
            {start ?? <span />}
            <SidebarTooltip place="title-bar" content="Close overview">
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label="Close overview"
                onClick={() => {
                  document.getElementById("supervisor-overview-toggle")?.focus();
                  onClose();
                }}
              >
                <X className="size-4" />
              </Button>
            </SidebarTooltip>
          </div>
          {children}
        </div>
      )}
    </aside>
  );
}
