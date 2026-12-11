import * as React from "react";
import { cn } from "cn";

export interface SegmentedOption<T extends string> {
  value: T;
  label: React.ReactNode;
  icon?: React.ReactNode;
}

/**
 * A choice between a few equal options (List / Board): a radio group whose thumb, the brand
 * yellow with ink on it, slides between equal halves. Arrow keys move the choice, as in any radio
 * group; the thumb slides on the design system's switch timing and jumps under reduced motion.
 */
function SegmentedControl<T extends string>({
  options,
  value,
  onValueChange,
  className,
  ...props
}: Omit<React.ComponentProps<"div">, "onChange"> & {
  options: SegmentedOption<T>[];
  value: T;
  onValueChange: (value: T) => void;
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
      data-slot="segmented-control"
      className={cn(
        "relative isolate inline-grid auto-cols-fr grid-flow-col rounded-ds-pill bg-(--ds-segmented-track) p-0.5",
        className,
      )}
      onKeyDown={(event) => {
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
        className="absolute inset-y-0.5 left-0.5 -z-10 rounded-ds-pill bg-(--ds-segmented-thumb) transition-transform duration-(--ds-motion-duration-enter) ease-ds-standard motion-reduce:transition-none"
        style={{
          width: `calc((100% - 4px) / ${options.length})`,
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
            onClick={() => onValueChange(option.value)}
            className={cn(
              "inline-flex h-7 items-center justify-center gap-1.5 rounded-ds-pill px-ds-3 text-[length:var(--text-ui)] font-medium transition-colors duration-(--ds-motion-duration-hover) outline-none focus-visible:ring-2 focus-visible:ring-focus pointer-coarse:min-h-(--ds-size-touch) [&_svg:not([class*='size-'])]:size-3.5",
              checked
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
