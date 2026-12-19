import type { ComponentProps } from "react";
import { cn } from "cn";

const TONE = {
  neutral: "bg-action",
  success: "bg-status-success-mark",
  warning: "bg-status-warning-mark",
  danger: "bg-status-danger-mark",
  // An amount that is stale or unknown: the tertiary text colour, or nothing at all.
  muted: "bg-fg-tertiary",
  none: "bg-transparent",
} as const;

/**
 * A progress bar: a 4px pill track in the control fill, filled to `value` (0 to 100) in ink, or a
 * status mark colour when the amount means something (near a limit: warning; over it: danger).
 * `size="md"` is the 8px bar of a resource meter. A bar inside a row that already says the amount
 * is `decorative`: spans, hidden from screen readers.
 */
function Progress({
  value,
  tone = "neutral",
  size = "sm",
  decorative = false,
  fillProps,
  className,
  ...props
}: ComponentProps<"div"> & {
  value: number;
  tone?: keyof typeof TONE;
  size?: "sm" | "md";
  decorative?: boolean;
  /** Data attributes for the fill, such as a tone a test reads. */
  fillProps?: Record<`data-${string}`, string>;
}) {
  const clamped = Math.max(0, Math.min(100, value));
  const track = cn(
    "block w-full overflow-hidden rounded-ds-pill bg-fill-control",
    size === "md" ? "h-ds-2" : "h-ds-1",
    className,
  );
  const fill = cn("block h-full rounded-ds-pill", TONE[tone]);
  if (decorative)
    return (
      <span aria-hidden="true" data-slot="progress" className={track}>
        <span data-slot="progress-fill" className={fill} style={{ width: `${clamped}%` }} />
      </span>
    );
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped)}
      data-slot="progress"
      className={track}
      {...props}
    >
      <div
        data-slot="progress-fill"
        {...fillProps}
        className={fill}
        style={{ width: `${clamped}%` }}
      />
    </div>
  );
}

export { Progress };
