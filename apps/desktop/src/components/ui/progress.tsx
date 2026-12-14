import type { ComponentProps } from "react";
import { cn } from "cn";

const TONE = {
  neutral: "bg-action",
  success: "bg-status-success-mark",
  warning: "bg-status-warning-mark",
  danger: "bg-status-danger-mark",
} as const;

/**
 * A progress bar: a 4px pill track in the control fill, filled to `value` (0 to 100) in ink, or a
 * status mark colour when the amount means something (near a limit: warning; over it: danger).
 */
function Progress({
  value,
  tone = "neutral",
  className,
  ...props
}: ComponentProps<"div"> & { value: number; tone?: keyof typeof TONE }) {
  const clamped = Math.max(0, Math.min(100, value));
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped)}
      data-slot="progress"
      className={cn("h-ds-1 w-full overflow-hidden rounded-ds-pill bg-fill-control", className)}
      {...props}
    >
      <div
        data-slot="progress-fill"
        className={cn("h-full rounded-ds-pill", TONE[tone])}
        style={{ width: `${clamped}%` }}
      />
    </div>
  );
}

export { Progress };
