import * as React from "react";
import { cn } from "cn";

/** What a list or page shows when it has nothing: a title, an optional line and an action. */
function EmptyState({
  title,
  description,
  icon,
  action,
  className,
  ...props
}: Omit<React.ComponentProps<"div">, "title"> & {
  title: React.ReactNode;
  description?: React.ReactNode;
  icon?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div
      data-slot="empty-state"
      className={cn(
        "flex flex-col items-center gap-ds-2 px-ds-6 py-ds-10 text-center text-fg-secondary",
        className,
      )}
      {...props}
    >
      {icon && (
        <div className="text-fg-tertiary [&_svg:not([class*='size-'])]:size-ds-icon-md">{icon}</div>
      )}
      <p className="text-xl font-medium text-fg-primary">{title}</p>
      {description && <p className="max-w-80 text-[length:var(--text-ui)]">{description}</p>}
      {action && <div className="mt-ds-2">{action}</div>}
    </div>
  );
}

export { EmptyState };
