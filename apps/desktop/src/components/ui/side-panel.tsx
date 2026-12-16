import {
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cn } from "cn";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { Button } from "@/components/ui/button";
import { contentOpacity, duration, move } from "@/lib/motion";

/** Where a panel's header is drawn: the window's band, the row of the pane beside it, or itself. */
export type SidePanelPlace = "band" | "pane" | "panel";

export interface SidePanelSlot {
  element: HTMLElement | null;
  place: Exclude<SidePanelPlace, "panel">;
}

/**
 * The end of the header row a panel opens under. A row with an end to share puts a SidePanelSlot
 * element there, so the panel's header sits level with the one beside it. Null in a dialog or on a
 * phone, where the panel carries its own.
 */
export const SidePanelSlotContext = createContext<SidePanelSlot | null>(null);

interface PanelMotion {
  open: boolean;
  /** How much of the panel shows, 0 to 1, so a reversal or a swapped panel carries on from it. */
  shown: RefObject<number>;
  onClosed: () => void;
}
const PanelMotionContext = createContext<PanelMotion | null>(null);

/**
 * Where a SidePanel comes and goes: pass it, or nothing while it is shut. It slides open and shut
 * with the pane beside it giving and taking back the room (docs/design-system/motion.md), and stays
 * until it has shut. One already open when this arrives, or swapped for another, does not move.
 */
export function SidePanelPresence({ children }: { children: ReactNode }) {
  const open = !!children;
  const [kept, setKept] = useState(children);
  if (open && kept !== children) setKept(children);
  const shown = useRef(open ? 1 : 0);
  const motion = useMemo<PanelMotion>(
    () => ({ open, shown, onClosed: () => setKept(null) }),
    [open],
  );
  return <PanelMotionContext value={motion}>{open ? children : kept}</PanelMotionContext>;
}

/** The line between the pane and the panel: the split line's, to look at only, not to drag. */
const DIVIDER = "border-border-subtle";

/**
 * A panel that opens at the right of a pane (a sub-agent's details, a thread). Beside the pane its
 * header shares the pane's own header row; over it, where there is no room for both (styles.css
 * makes it absolute), the header is the panel's first row and there is no line. Its content keeps its final width while
 * the panel opens and shuts, so its text never wraps again on the way.
 */
export function SidePanel({
  label,
  header,
  className,
  children,
  ...props
}: Omit<ComponentProps<"aside">, "ref"> & {
  label: string;
  header: (place: SidePanelPlace) => ReactNode;
}) {
  const slot = useContext(SidePanelSlotContext);
  const motion = useContext(PanelMotionContext);
  const panel = useRef<HTMLElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const rowContent = useRef<HTMLDivElement>(null);
  const [beside, setBeside] = useState(!!slot);
  const target = beside ? slot?.element : null;
  useLayoutEffect(() => {
    const element = panel.current;
    if (!element || !slot) return;
    const measure = () => {
      setBeside(getComputedStyle(element).position !== "absolute");
      const end = row.current?.parentElement;
      const full = content.current?.getBoundingClientRect().width;
      if (!row.current || !rowContent.current || !end?.parentElement || !full) return;
      // The row can end in something of its own (the window's buttons), which the panel is under.
      const after =
        end.parentElement.getBoundingClientRect().right - end.getBoundingClientRect().right;
      const width = element.getBoundingClientRect().width;
      row.current.style.width = `${Math.max(0, width - after)}px`;
      rowContent.current.style.width = `${full - after}px`;
      // The gap the row adds before it opens with it.
      const gap = Number.parseFloat(getComputedStyle(end.parentElement).columnGap) || 0;
      row.current.style.marginLeft = `${gap * (Math.min(1, width / full) - 1)}px`;
    };
    measure();
    const resized = new ResizeObserver(measure);
    resized.observe(element);
    return () => resized.disconnect();
  }, [slot, target]);
  useLayoutEffect(() => {
    const element = panel.current;
    const inner = content.current;
    if (!element || !inner || !motion) return;
    const { open, shown, onClosed } = motion;
    element.inert = !open;
    if (row.current) row.current.inert = !open;
    const to = open ? 1 : 0;
    const from = shown.current;
    if (from === to) return;
    const visible = Number(inner.style.opacity || from);
    const still = () => {
      for (const name of ["width", "flex", "left", "overflow"]) element.style.removeProperty(name);
      for (const part of [inner, rowContent.current])
        for (const name of ["width", "opacity"])
          if (part === inner || name === "opacity") part?.style.removeProperty(name);
    };
    still();
    const full = element.getBoundingClientRect().width;
    // It hangs from the right, and its content keeps the width it opens to.
    element.style.flex = "0 0 auto";
    element.style.left = "auto";
    element.style.overflow = "clip";
    inner.style.width = `${full}px`;
    return move(
      duration("slow", !open),
      (progress, time) => {
        shown.current = from + (to - from) * progress;
        element.style.width = `${full * shown.current}px`;
        const opacity = String(contentOpacity(open, time, visible));
        inner.style.opacity = opacity;
        if (rowContent.current) rowContent.current.style.opacity = opacity;
      },
      () => (open ? still() : onClosed()),
    );
  }, [motion]);
  return (
    <aside
      ref={panel}
      aria-label={label}
      className={cn("flex flex-col border-l", beside ? DIVIDER : "border-transparent", className)}
      {...props}
    >
      <div ref={content} className="flex min-h-0 flex-1 flex-col">
        {!target && (
          <header
            data-side-panel-header=""
            className="flex h-ds-header shrink-0 items-center gap-ds-2 px-ds-4"
          >
            {header("panel")}
          </header>
        )}
        {children}
      </div>
      {target &&
        slot &&
        createPortal(
          <div
            ref={row}
            role="group"
            aria-label={label}
            data-side-panel-header=""
            // In the pane's own row the line goes on to the top; the band is above the pane.
            className={cn(
              "h-full overflow-clip border-l",
              slot.place === "pane" ? DIVIDER : "border-transparent",
            )}
          >
            <div
              ref={rowContent}
              className={cn(
                "flex h-full items-center",
                slot.place === "band" ? "gap-ds-2 pl-ds-4" : "gap-1 px-ds-2",
              )}
            >
              {header(slot.place)}
            </div>
          </div>,
          target,
        )}
    </aside>
  );
}

/** The panel's title, and what it is about beside it, on the baseline of the title next to it. */
export function SidePanelTitle({
  place,
  detail,
  children,
}: {
  place: SidePanelPlace;
  detail?: string | undefined;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-1 items-baseline gap-ds-2">
      <h2 className={cn("shrink-0", place === "band" ? "ds-page-title" : "text-ui font-medium")}>
        {children}
      </h2>
      {detail && (
        <span className="min-w-0 truncate text-ui text-fg-secondary" title={detail}>
          {detail}
        </span>
      )}
    </div>
  );
}

/** Closes the panel, sized as the actions of the row it is in. `keys` says the key that does too. */
export function SidePanelClose({
  place,
  label,
  keys,
  onClick,
}: {
  place: SidePanelPlace;
  label: string;
  keys?: string;
  onClick: () => void;
}) {
  const button =
    place === "pane" ? (
      <button
        type="button"
        aria-label={label}
        onClick={onClick}
        className="rounded p-1 hover:bg-muted"
      >
        <X className="size-ds-icon-sm" />
      </button>
    ) : (
      <Button variant="ghost" size="icon-sm" aria-label={label} onClick={onClick}>
        <X />
      </Button>
    );
  return keys ? (
    <SidebarTooltip place="title-bar" content="Close" keys={keys}>
      {button}
    </SidebarTooltip>
  ) : (
    button
  );
}
