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
import { PaneHeader, PaneHeaderButton, PaneHeaderIcon } from "@/components/ui/pane-header";
import { contentOpacity, duration, move } from "@/lib/motion";

/**
 * The end of the header row of the pane a panel opens in. The panel's header goes there, so it is at
 * the top of the panel and level with the pane's own. Null on a page (whose header is the window's
 * band) and on a phone, where the panel's top is the top of its own content.
 */
export const SidePanelSlotContext = createContext<HTMLElement | null>(null);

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

/** The line between the pane and the panel: the same line as between split panes. */
const DIVIDER = "border-border-subtle";

/**
 * A panel that opens at the right of a page or a pane (a thread, a sub-agent's details). It starts
 * with a split pane's header (PaneHeader), at the very top of the content area, and a line divides it
 * from what is beside it, from top to foot. Where there is no room for both (styles.css makes it
 * absolute) it covers the pane and has no line. Its content keeps its final width while the panel
 * opens and shuts, so its text never wraps again on the way.
 */
export function SidePanel({
  label,
  header,
  className,
  children,
  ...props
}: Omit<ComponentProps<"aside">, "ref"> & {
  label: string;
  /** Its icon, title and controls: PaneHeaderIcon, SidePanelTitle, SidePanelClose. */
  header: ReactNode;
}) {
  const slot = useContext(SidePanelSlotContext);
  const motion = useContext(PanelMotionContext);
  const panel = useRef<HTMLElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const rowContent = useRef<HTMLDivElement>(null);
  const [beside, setBeside] = useState(true);
  const target = beside ? slot : null;
  useLayoutEffect(() => {
    const element = panel.current;
    if (!element) return;
    const measure = () => {
      setBeside(getComputedStyle(element).position !== "absolute");
      const full = content.current?.getBoundingClientRect().width;
      if (!row.current || !rowContent.current || !full) return;
      row.current.style.width = `${element.getBoundingClientRect().width}px`;
      rowContent.current.style.width = `${full}px`;
    };
    measure();
    const resized = new ResizeObserver(measure);
    resized.observe(element);
    return () => resized.disconnect();
  }, [target]);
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
        {!target && <PaneHeader data-side-panel-header="">{header}</PaneHeader>}
        {children}
      </div>
      {target &&
        createPortal(
          <div
            ref={row}
            role="group"
            aria-label={label}
            data-side-panel-header=""
            // The line goes on to the top.
            className={cn("overflow-clip border-l", DIVIDER)}
          >
            <div ref={rowContent}>
              <PaneHeader>{header}</PaneHeader>
            </div>
          </div>,
          target,
        )}
    </aside>
  );
}

/** The panel's title, as a pane's, and what it is about beside it, all on one line. */
export function SidePanelTitle({
  icon,
  detail,
  children,
}: {
  icon: ReactNode;
  detail?: ReactNode;
  children: ReactNode;
}) {
  return (
    <>
      <PaneHeaderIcon aria-hidden="true">{icon}</PaneHeaderIcon>
      <div className="flex min-w-0 flex-1 items-baseline gap-ds-2 text-ui">
        <h2 className="shrink-0">{children}</h2>
        {detail && (
          <span
            className="min-w-0 truncate text-fg-secondary"
            title={typeof detail === "string" ? detail : undefined}
          >
            {detail}
          </span>
        )}
      </div>
    </>
  );
}

/** Closes the panel, as a pane's Close does. `keys` says the key that does too. */
export function SidePanelClose({
  label,
  keys,
  onClick,
}: {
  label: string;
  keys?: string;
  onClick: () => void;
}) {
  const button = (
    <PaneHeaderButton aria-label={label} onClick={onClick}>
      <X />
    </PaneHeaderButton>
  );
  return keys ? (
    <SidebarTooltip place="title-bar" content="Close" keys={keys}>
      {button}
    </SidebarTooltip>
  ) : (
    button
  );
}
