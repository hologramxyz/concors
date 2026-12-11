import * as React from "react";
import { cn } from "cn";
import { SectionLabel } from "./section-label";

/**
 * A list row: a leading mark, a title, meta text and trailing actions. Rows are never split by
 * lines; a ListGroup sets groups 24px apart under a SectionLabel. A hovered row shows a faint fill.
 */
function ListRow({
  leading,
  title,
  meta,
  actions,
  className,
  ...props
}: Omit<React.ComponentProps<"div">, "title"> & {
  leading?: React.ReactNode;
  title: React.ReactNode;
  meta?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div
      data-slot="list-row"
      className={cn(
        "flex min-h-9 items-center gap-ds-3 rounded-ds-md px-ds-2 py-ds-1 text-[length:var(--text-ui)] transition-colors duration-(--ds-motion-duration-hover) hover:bg-fill-hover pointer-coarse:min-h-(--ds-size-touch)",
        className,
      )}
      {...props}
    >
      {leading && <span className="flex shrink-0 items-center">{leading}</span>}
      <span className="min-w-0 flex-1 truncate font-medium text-fg-primary">{title}</span>
      {meta && <span className="shrink-0 text-fg-tertiary">{meta}</span>}
      {actions && <span className="flex shrink-0 items-center gap-ds-1">{actions}</span>}
    </div>
  );
}

/** Rows that belong together, under a label; groups sit 24px apart. */
function ListGroup({
  label,
  className,
  children,
  ...props
}: React.ComponentProps<"section"> & { label?: React.ReactNode }) {
  const id = React.useId();
  return (
    <section
      data-slot="list-group"
      aria-labelledby={label ? id : undefined}
      className={cn("flex flex-col gap-ds-1 not-first:mt-ds-6", className)}
      {...props}
    >
      {label && <SectionLabel id={id}>{label}</SectionLabel>}
      {children}
    </section>
  );
}

export { ListGroup, ListRow };
