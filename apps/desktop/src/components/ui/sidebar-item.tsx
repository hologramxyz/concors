import * as React from "react";
import { cn } from "cn";
import { Slot } from "radix-ui";

/**
 * A sidebar row: an icon, a label and an optional trailing count or mark. Selected, it is an ink
 * pill with white text in light and a lighter neutral grey pill with white text in dark, so a
 * yellow count keeps a clear edge (never yellow, which means attention); hovered, a faint pill. 28px tall, 44px under a coarse pointer (the phone layout).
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
        "flex h-(--ds-sidebar-row-height) w-full min-w-0 items-center gap-ds-2 rounded-(--ds-sidebar-row-radius) px-ds-2 text-left text-[length:var(--text-ui)] text-(--ds-sidebar-row-text) transition-colors duration-(--ds-motion-duration-hover) outline-none hover:bg-fill-hover focus-visible:ring-1 focus-visible:ring-focus disabled:opacity-50 pointer-coarse:min-h-(--ds-size-touch) [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        selected && "bg-selected text-on-selected hover:bg-selected",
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
