import * as React from "react";
import { cn } from "cn";
import { Slot } from "radix-ui";
import { NAV_ROW } from "./nav-row";

/**
 * A sidebar row: an icon, a label and an optional trailing count or mark. Selected, it is the one
 * selected row of every sidebar (`ds-row-selected`): an ink fill with white text in light, a quiet
 * grey fill one step above hover with full white text in dark (never yellow, which means
 * attention); hovered, a faint fill, and the selected row does not change on hover. 36px tall at
 * radius 8 (rows are never pills), 44px under a coarse pointer (the phone layout).
 */
function SidebarItem({
  icon,
  label,
  trailing,
  selected = false,
  asChild = false,
  className,
  children,
  ...props
}: React.ComponentProps<"button"> & {
  icon?: React.ReactNode;
  label?: React.ReactNode;
  trailing?: React.ReactNode;
  selected?: boolean;
  asChild?: boolean;
}) {
  const Comp = asChild ? Slot.Root : "button";
  return (
    <Comp
      data-slot="sidebar-item"
      data-selected={selected || undefined}
      aria-current={selected ? "page" : undefined}
      className={cn(
        NAV_ROW,
        "w-full text-left text-(--ds-sidebar-row-text) transition-colors duration-(--ds-motion-duration-hover) outline-none focus-visible:ring-1 focus-visible:ring-focus disabled:opacity-50 pointer-coarse:min-h-(--ds-size-touch)",
        selected ? "ds-row-selected" : "hover:bg-sidebar-row-hover",
        className,
      )}
      {...props}
    >
      {asChild ? (
        children
      ) : (
        <>
          {icon}
          <span className="min-w-0 flex-1 truncate">{label ?? children}</span>
          {trailing}
        </>
      )}
    </Comp>
  );
}

export { SidebarItem };
