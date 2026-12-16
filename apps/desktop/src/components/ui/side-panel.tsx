import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cn } from "cn";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { Button } from "@/components/ui/button";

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

/**
 * A panel that opens at the right of a pane (a sub-agent's details, a thread). Beside the pane its
 * header shares the pane's own header row; over it, where there is no room for both (styles.css
 * makes it absolute), the header is the panel's first row.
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
  const panel = useRef<HTMLElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const [beside, setBeside] = useState(!!slot);
  const target = beside ? slot?.element : null;
  useLayoutEffect(() => {
    const element = panel.current;
    if (!element || !slot) return;
    const measure = () => {
      setBeside(getComputedStyle(element).position !== "absolute");
      const end = row.current?.parentElement;
      if (!row.current || !end?.parentElement) return;
      // The row can end in something of its own (the window's buttons), which the panel is under.
      const after =
        end.parentElement.getBoundingClientRect().right - end.getBoundingClientRect().right;
      row.current.style.width = `${element.getBoundingClientRect().width - after}px`;
    };
    measure();
    const resized = new ResizeObserver(measure);
    resized.observe(element);
    return () => resized.disconnect();
  }, [slot, target]);
  return (
    <aside ref={panel} aria-label={label} className={cn("flex flex-col", className)} {...props}>
      {!target && (
        <header
          data-side-panel-header=""
          className="flex h-ds-header shrink-0 items-center gap-ds-2 px-ds-4"
        >
          {header("panel")}
        </header>
      )}
      {target &&
        slot &&
        createPortal(
          <div
            ref={row}
            role="group"
            aria-label={label}
            data-side-panel-header=""
            className={cn(
              "flex h-full items-center",
              slot.place === "band" ? "gap-ds-2 pl-ds-4" : "gap-1 px-ds-2",
            )}
          >
            {header(slot.place)}
          </div>,
          target,
        )}
      {children}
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
