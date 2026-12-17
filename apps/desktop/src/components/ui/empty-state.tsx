import * as React from "react";
import { cn } from "cn";

/**
 * What an empty page or panel shows, in its middle: a 32 icon in a 56 tile of the raised surface
 * (radius 16), the title at 20 on one line, at most one sentence of 14 under it that fits one line
 * (about 60 characters; none when the title says it all), then one primary button (filled) and
 * at most one more beside it (ghost), both `xl`
 * (40 tall). 8 apart, and 16 above the actions. It fills a flex column, which
 * centres it; a panel that is not one gives it a height.
 */
function EmptyState({
  icon,
  title,
  titleAs: Title = "h3",
  description,
  action,
  secondary,
  raised = false,
  className,
  ...props
}: Omit<React.ComponentProps<"div">, "title" | "children"> & {
  icon: React.ReactNode;
  title: string;
  titleAs?: "h1" | "h2" | "h3";
  /** One short sentence, with no more than about 60 characters. */
  description?: React.ReactNode;
  /** The page's one primary button: filled, `size="xl"`. */
  action?: React.ReactNode;
  /** One more action beside it: `variant="ghost" size="xl"`. */
  secondary?: React.ReactNode;
  /** In a dialog, a menu or a card, which are the raised surface already: the tile is a fill. */
  raised?: boolean;
}) {
  return (
    <div
      data-slot="empty-state"
      className={cn(
        "flex min-w-0 flex-1 flex-col items-center justify-center gap-ds-2 px-ds-4 py-ds-8 text-center",
        className,
      )}
      {...props}
    >
      <span
        data-empty-tile=""
        aria-hidden="true"
        className={cn(
          "flex size-[56px] shrink-0 items-center justify-center rounded-ds-lg text-fg-secondary [&_svg]:size-ds-icon-empty",
          raised ? "bg-fill-control" : "bg-surface-raised",
        )}
      >
        {icon}
      </span>
      <Title className="max-w-full truncate text-[length:var(--ds-font-size-20)] leading-(--ds-font-leading-20) font-medium text-fg-primary">
        {title}
      </Title>
      {description && (
        <p className="max-w-full text-[length:var(--ds-font-size-14)] leading-(--ds-font-leading-14) text-balance text-fg-secondary">
          {description}
        </p>
      )}
      {(action || secondary) && (
        <div className="mt-ds-2 flex max-w-full flex-wrap items-center justify-center gap-ds-2">
          {action}
          {secondary}
        </div>
      )}
    </div>
  );
}

export { EmptyState };
