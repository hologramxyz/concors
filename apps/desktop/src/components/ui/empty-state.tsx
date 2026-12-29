import * as React from "react";
import { cn } from "cn";
import { useEmptyPosition } from "./empty-position";

export type EmptyStateProps = Omit<React.ComponentProps<"div">, "title" | "children"> & {
  compact?: false;
  icon?: React.ReactNode;
  /** A picture in the tile's place, for the few panels that open on one (the first bot). */
  graphic?: React.ReactNode;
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
};

type Compact = Omit<React.ComponentProps<"p">, "title" | "children"> & {
  /** A small space: a sidebar section, a board column, a short list, a menu with no results. */
  compact: true;
  /** A few words with no full stop: "No projects yet". */
  title: string;
  /** A row's inset, a card's, or none at its sides: under a heading, or in a dialog. */
  inset?: keyof typeof insets;
};

const insets = { row: "px-ds-2 py-ds-2", card: "px-ds-4 py-ds-3", flush: "py-ds-2" };

/**
 * Every empty, signed-out and no-results state in the app (empty-state.test.ts finds the others).
 *
 * Full, for a page or a panel, in its middle: a 32 icon in a 56 tile of the raised surface
 * (radius 16), the title at 20 on one line, at most one sentence of 14 under it that fits one line
 * (about 60 characters; none when the title says it all), then one primary button (filled) and
 * at most one more beside it (ghost), both `xl` (40 tall). 8 apart, and 16 above the actions. It
 * puts itself in the middle of its content panel (empty-position.ts), at one height on every page, so
 * a page gives it no spacing. Outside one (a menu's list) it fills a flex column, which centres it.
 *
 * Compact, for a space the full one does not fit: the title alone, one quiet line of 12.
 */
function EmptyState(props: EmptyStateProps | Compact) {
  if (!props.compact) return <FullState {...props} />;
  const { compact: _, title, inset = "row", className, ...rest } = props;
  return (
    <p
      data-slot="empty-state"
      data-compact=""
      className={cn("text-xs text-fg-secondary", insets[inset], className)}
      {...rest}
    >
      {title}
    </p>
  );
}

function FullState({
  icon,
  graphic,
  title,
  titleAs: Title = "h3",
  description,
  action,
  secondary,
  raised = false,
  className,
  compact: _,
  ...props
}: EmptyStateProps) {
  const ref = React.useRef<HTMLDivElement>(null);
  useEmptyPosition(ref);
  return (
    <div
      ref={ref}
      data-slot="empty-state"
      className={cn(
        "flex min-w-0 flex-1 flex-col items-center justify-center gap-ds-2 px-ds-4 py-ds-8 text-center",
        "data-placed:flex-none data-placed:justify-start data-placed:py-0",
        // A whole one: the tile, the title, a sentence, a button and the gaps between them.
        "data-[placed=page]:mb-ds-8 data-[placed=page]:min-h-[calc(56px+var(--ds-font-leading-20)+var(--ds-font-leading-14)+var(--ds-size-control-xl)+4*var(--ds-space-2))]",
        className,
      )}
      {...props}
    >
      {graphic ? (
        <span data-empty-graphic="" aria-hidden="true" className="mb-ds-2 flex shrink-0">
          {graphic}
        </span>
      ) : (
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
      )}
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
