import type { ComponentProps } from "react";
import { cn } from "cn";

/**
 * A table: one of the four kept lines (1px, the subtle border) between rows, 12px meta headers in
 * the secondary colour, 14px cells, 8 by 12 padding, numbers right-aligned in tabular figures.
 */
function Table({ className, ...props }: ComponentProps<"table">) {
  return (
    <div data-slot="table" className="w-full overflow-x-auto">
      <table className={cn("w-full border-collapse text-left text-ui", className)} {...props} />
    </div>
  );
}

function TableHead({ className, ...props }: ComponentProps<"th">) {
  return (
    <th
      className={cn(
        "border-b border-border-subtle px-ds-3 py-ds-2 text-xs font-medium text-fg-secondary",
        className,
      )}
      {...props}
    />
  );
}

function TableCell({
  className,
  numeric = false,
  ...props
}: ComponentProps<"td"> & { numeric?: boolean }) {
  return (
    <td
      className={cn(
        "border-b border-border-subtle px-ds-3 py-ds-2 text-fg-primary",
        numeric && "text-right tabular-nums",
        className,
      )}
      {...props}
    />
  );
}

export { Table, TableCell, TableHead };
