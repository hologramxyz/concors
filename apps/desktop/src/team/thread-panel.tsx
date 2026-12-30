import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { SidePanel } from "@/components/ui/side-panel";
import { layout } from "@/design-system/tokens";

const STORAGE_KEY = "concors.team.thread-width";
const DEFAULT = parseInt(layout.thread) / 100;
const MIN = parseInt(layout["thread-min"]);
const MAX = parseInt(layout.reading);
const MAX_SHARE = parseInt(layout["thread-max"]) / 100;

/** The width the person chose, or null for the default share of the content area. */
function savedWidth() {
  try {
    const width = Number(localStorage.getItem(STORAGE_KEY));
    if (Number.isInteger(width) && width >= MIN && width <= MAX) return width;
  } catch {
    // The panel still resizes without persistent settings.
  }
  return null;
}

export function ThreadPanel({ header, children }: { header: ReactNode; children: ReactNode }) {
  const handle = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; width: number } | null>(null);
  const [preferred, setPreferred] = useState(savedWidth);
  const [available, setAvailable] = useState(() => window.innerWidth);

  useLayoutEffect(() => {
    const container = handle.current?.closest("[data-team-conversation]");
    if (!container) return;
    const measure = () => setAvailable(container.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  // Constrain the rendered size only. Widening the window restores the user's choice.
  const beside = available >= MIN * 2;
  const max = beside ? Math.min(MAX, Math.floor(available * MAX_SHARE)) : MAX;
  const width = Math.max(MIN, Math.min(max, preferred ?? Math.round(available * DEFAULT)));
  const resize = (value: number) => setPreferred(Math.max(MIN, Math.min(max, Math.round(value))));
  const save = (value: number | null) => {
    setPreferred(value);
    try {
      if (value === null) localStorage.removeItem(STORAGE_KEY);
      else localStorage.setItem(STORAGE_KEY, String(value));
    } catch {
      // Keep the choice for this panel.
    }
  };

  return (
    <SidePanel
      label="Thread"
      data-team-thread-panel=""
      header={header}
      style={
        {
          "--thread-size": preferred === null ? "var(--ds-layout-thread)" : preferred + "px",
        } as CSSProperties
      }
      className={
        beside
          ? "relative w-[clamp(var(--ds-layout-thread-min),var(--thread-size),min(var(--ds-layout-thread-max),var(--ds-layout-reading)))] shrink-0 bg-surface"
          : // Over the channel the bot rail is in its foot, beside the reply: `--thread-foot-end` is
            // the room for it, and the foot is as tall as it, so it is never over the messages.
            "absolute inset-y-0 right-0 z-20 w-full border-l-0 bg-surface shadow-(--ds-shadow-floating) [--thread-foot-end:var(--bot-dock-gutter)] [--thread-foot:calc(var(--bot-rail-clearance,0px)-var(--ds-space-4))]"
      }
    >
      <div
        ref={handle}
        hidden={!beside}
        role="separator"
        aria-label="Resize thread"
        aria-orientation="vertical"
        aria-valuemin={MIN}
        aria-valuemax={max}
        aria-valuenow={width}
        aria-valuetext={width + " pixels"}
        tabIndex={0}
        title="Drag to resize. Double-click to reset."
        className="absolute inset-y-0 -left-1 z-20 w-2 cursor-col-resize touch-none outline-none after:absolute after:inset-y-0 after:left-1/2 after:w-px hover:after:bg-border-hover focus-visible:after:bg-focus active:after:bg-focus"
        onPointerDown={(event) => {
          if (!event.isPrimary || event.button !== 0) return;
          event.preventDefault();
          drag.current = { x: event.clientX, width };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          if (drag.current && event.currentTarget.hasPointerCapture(event.pointerId))
            resize(drag.current.width + drag.current.x - event.clientX);
        }}
        onLostPointerCapture={() => {
          if (drag.current) save(preferred);
          drag.current = null;
        }}
        onDoubleClick={() => save(null)}
        onKeyDown={(event) => {
          const next = {
            ArrowLeft: Math.min(width + 16, max),
            ArrowRight: Math.max(width - 16, MIN),
            Home: MIN,
            End: max,
          }[event.key];
          if (next === undefined) return;
          event.preventDefault();
          save(next);
        }}
      />
      {children}
    </SidePanel>
  );
}
