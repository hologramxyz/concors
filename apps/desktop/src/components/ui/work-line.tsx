import type { ComponentProps, ReactNode } from "react";
import { cn } from "cn";

export type WorkState = "neutral" | "success" | "danger" | "attention";

const STATE: Record<WorkState, string> = {
  neutral: "text-fg-secondary",
  success: "text-status-success",
  danger: "text-status-danger",
  // Waiting for someone's approval needs them: the attention pill (a bot's own colour, team/bot-attention.tsx), the row's height.
  attention:
    "inline-flex h-ds-5 items-center rounded-ds-pill bg-attention px-ds-2 font-medium text-on-attention",
};

/**
 * One line of work a bot asked for, under its message: a 16px icon slot (the icon 14, the same
 * for each kind of work everywhere) aligned with the left edge of the bot's cards, 8 to the text;
 * the label (12/16, secondary) with its subject in the primary colour; then the state, plain 12px
 * text in its status colour, or the attention pill only for Waiting for approval, at the row's 20px
 * height so nothing shifts. Lines sit 4 apart.
 */
export function WorkLine({
  icon,
  label,
  subject,
  meta,
  state,
  tone = "neutral",
  children,
  className,
  ...props
}: Omit<ComponentProps<"div">, "children"> & {
  icon: ReactNode;
  label: string;
  subject?: string;
  /** Where it runs, such as the workspace, in the secondary colour. */
  meta?: ReactNode;
  state: string;
  tone?: WorkState;
  /** Actions after the state, such as Run now or Result. */
  children?: ReactNode;
}) {
  return (
    <div
      data-work-line=""
      className={cn("flex min-h-ds-5 items-start gap-ds-related text-xs leading-[16px]", className)}
      {...props}
    >
      <span
        aria-hidden="true"
        data-work-icon=""
        className="flex h-ds-5 w-ds-icon-md shrink-0 items-center justify-center text-fg-secondary [&_svg]:size-ds-icon-sm"
      >
        {icon}
      </span>
      <div className="flex min-h-ds-5 min-w-0 flex-wrap items-center gap-x-ds-related gap-y-ds-control">
        <span className="min-w-0 text-fg-secondary">
          {label}
          {subject && <span className="text-fg-primary"> {subject}</span>}
        </span>
        {meta && <span className="text-fg-secondary">{meta}</span>}
        <span data-work-state={tone} className={STATE[tone]}>
          {state}
        </span>
        {children}
      </div>
    </div>
  );
}

/** Lines of work under a bot's message, 4 apart. */
export function WorkLines({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-ds-control">{children}</div>;
}
