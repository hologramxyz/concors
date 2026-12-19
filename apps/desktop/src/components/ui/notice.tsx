import type { ComponentProps, ReactNode } from "react";
import { CircleAlert, Info, TriangleAlert } from "lucide-react";
import { cn } from "cn";

const TONE = {
  neutral: { box: "bg-fill-control text-fg-primary", icon: <Info className="text-fg-secondary" /> },
  info: { box: "bg-status-info-bg text-status-info", icon: <Info /> },
  warning: { box: "bg-status-warning-bg text-status-warning", icon: <TriangleAlert /> },
  danger: { box: "bg-status-danger-bg text-status-danger", icon: <CircleAlert /> },
  // Something needs the person: the yellow with ink, the attention notice.
  attention: { box: "bg-attention text-on-attention", icon: <CircleAlert /> },
} as const;

/**
 * An inline notice inside a page or a card: the status tint with its status text (4.5:1 on its
 * tint), or the yellow with ink when something needs the person. A 14px icon, 8 to the text, the
 * 12px radius, padding 8 by 12, and an optional action at the end. `icon` replaces the tone's icon
 * (a spinner while something is under way); `null` leaves it out.
 */
function Notice({
  tone = "neutral",
  icon,
  action,
  className,
  children,
  ...props
}: ComponentProps<"div"> & {
  tone?: keyof typeof TONE;
  icon?: ReactNode;
  action?: ReactNode;
}) {
  const mark = icon === undefined ? TONE[tone].icon : icon;
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      data-slot="notice"
      data-tone={tone}
      className={cn(
        "flex items-start gap-ds-related rounded-ds-md px-ds-3 py-ds-2 text-ui",
        TONE[tone].box,
        className,
      )}
      {...props}
    >
      {mark !== null && (
        <span className="flex h-ds-5 shrink-0 items-center [&_svg]:size-ds-icon-sm">{mark}</span>
      )}
      <div className="min-w-0 flex-1">{children}</div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export { Notice };
