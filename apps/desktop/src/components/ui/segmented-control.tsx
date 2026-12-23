import * as React from "react";
import { cn } from "cn";

export interface SegmentedOption<T extends string> {
  value: T;
  label: React.ReactNode;
  icon?: React.ReactNode;
}

/**
 * A choice between a few equal options (List / Board): a radio group whose thumb, ink with white
 * text (white with ink text in dark), slides between equal segments, inset the same on every side;
 * a taller track (a min-height) stretches the segments, so their labels stay centred. Arrow keys move the choice, as in any radio
 * group; the thumb slides on the design system's switch timing and jumps under reduced motion.
 * Disabled, the thumb turns neutral grey.
 */
function SegmentedControl<T extends string>({
  options,
  value,
  onValueChange,
  disabled = false,
  className,
  ...props
}: Omit<React.ComponentProps<"div">, "onChange"> & {
  options: SegmentedOption<T>[];
  value: T;
  onValueChange: (value: T) => void;
  disabled?: boolean;
}) {
  const index = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  );
  const buttons = React.useRef<(HTMLButtonElement | null)[]>([]);
  const move = (offset: number) => {
    const next = (index + offset + options.length) % options.length;
    const option = options[next];
    if (!option) return;
    onValueChange(option.value);
    buttons.current[next]?.focus();
  };
  return (
    <div
      role="radiogroup"
      aria-disabled={disabled || undefined}
      data-slot="segmented-control"
      className={cn(
        "relative isolate inline-grid auto-cols-fr grid-flow-col rounded-ds-md bg-(--ds-segmented-track) p-0.5",
        className,
      )}
      onKeyDown={(event) => {
        if (disabled) return;
        if (event.key === "ArrowRight" || event.key === "ArrowDown") move(1);
        else if (event.key === "ArrowLeft" || event.key === "ArrowUp") move(-1);
        else return;
        event.preventDefault();
      }}
      {...props}
    >
      <span
        aria-hidden="true"
        data-slot="segmented-control-thumb"
        className={cn(
          "absolute inset-y-0.5 left-0.5 -z-10 rounded-ds-pill transition-transform duration-(--ds-motion-duration-base) ease-ds-move motion-reduce:transition-none",
          disabled ? "bg-(--ds-segmented-thumb-disabled)" : "bg-(--ds-segmented-thumb)",
        )}
        style={{
          // The track's padding (p-0.5) each side, so the thumb has the same inset all round.
          width: `calc((100% - var(--spacing) * 1) / ${options.length})`,
          transform: `translateX(${index * 100}%)`,
        }}
      />
      {options.map((option, position) => {
        const checked = position === index;
        return (
          <button
            key={option.value}
            ref={(node) => {
              buttons.current[position] = node;
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={checked ? 0 : -1}
            disabled={disabled}
            onClick={() => onValueChange(option.value)}
            className={cn(
              "inline-flex min-h-7 items-center justify-center gap-1.5 rounded-ds-pill px-ds-3 text-[length:var(--text-ui)] font-medium transition-colors duration-(--ds-motion-duration-fast) outline-none focus-visible:ring-1 focus-visible:ring-focus pointer-coarse:min-h-(--ds-size-touch) [&_svg:not([class*='size-'])]:size-ds-icon-xs",
              disabled
                ? "cursor-default text-(--ds-segmented-thumb-ink-disabled)"
                : checked
                  ? "text-(--ds-segmented-thumb-ink)"
                  : "text-fg-secondary hover:text-fg-primary",
            )}
          >
            {option.icon}
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

export { SegmentedControl };
