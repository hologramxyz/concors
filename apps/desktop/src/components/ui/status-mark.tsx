import * as React from "react";
import { cn } from "cn";

export type Status = "working" | "needs-you" | "ready" | "done" | "failed";

/** Each status's colour. Marks are status colours, never fills of a row or card. */
const COLOR: Record<Status, string> = {
  working: "bg-status-neutral",
  // Attention: the amber on light (3:1), the yellow on dark.
  "needs-you": "bg-attention-mark",
  ready: "bg-status-info-mark",
  done: "bg-status-success-mark",
  failed: "bg-status-danger-mark",
};

/**
 * A small dot (or square) for a status: working, needs you, ready, done, failed. Working breathes
 * on the design system's clock and holds still under reduced motion. `label` names the status for
 * assistive tech; leave it out only where the text beside the mark already says it.
 */
function StatusMark({
  status,
  shape = "dot",
  label,
  className,
  ...props
}: React.ComponentProps<"span"> & { status: Status; shape?: "dot" | "square"; label?: string }) {
  return (
    <span
      data-slot="status-mark"
      data-status={status}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={cn(
        "inline-block size-1.5 shrink-0",
        shape === "dot" ? "rounded-ds-pill" : "rounded-none",
        COLOR[status],
        status === "working" && "animate-pulse motion-reduce:animate-none",
        className,
      )}
      {...props}
    />
  );
}

export { StatusMark };
