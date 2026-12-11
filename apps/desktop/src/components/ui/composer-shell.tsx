import * as React from "react";
import { ArrowUp } from "lucide-react";
import { cn } from "cn";
import { Button } from "./button";

/**
 * The box people type into: a glass surface with a visible 1px edge (the field outline, 3:1; one
 * of the four lines the design system keeps), the input, a row of controls, and the send button
 * in ink with a white arrow (white with an ink arrow in dark). Focus from a click or the app
 * steps the edge up a shade; keyboard focus (Tab) turns the 1px edge full ink (white in dark).
 * The send button is disabled, in neutral grey, until `canSend`.
 */
function ComposerShell({
  children,
  controls,
  canSend = true,
  sendLabel = "Send message",
  onSend,
  className,
  ...props
}: React.ComponentProps<"form"> & {
  controls?: React.ReactNode;
  canSend?: boolean;
  sendLabel?: string;
  onSend?: () => void;
}) {
  return (
    <form
      data-slot="composer-shell"
      onSubmit={(event) => {
        event.preventDefault();
        if (canSend) onSend?.();
      }}
      className={cn(
        "flex flex-col gap-ds-2 rounded-(--ds-composer-radius) bg-(--ds-composer-bg) p-ds-2 text-fg-primary [box-shadow:var(--ds-composer-edge),var(--ds-glass-edge),var(--ds-shadow-floating)] backdrop-blur-(--ds-glass-blur) backdrop-saturate-(--ds-glass-saturate) transition-shadow duration-(--ds-motion-duration-hover) focus-within:[box-shadow:0_0_0_1px_var(--ds-border-field-focus),var(--ds-glass-edge),var(--ds-shadow-floating)] has-[[data-keyboard-focus]]:[box-shadow:0_0_0_1px_var(--ds-focus-ring),var(--ds-glass-edge),var(--ds-shadow-floating)]",
        "[@media(prefers-reduced-transparency:reduce)]:bg-(--ds-composer-bg-solid) [@media(prefers-reduced-transparency:reduce)]:backdrop-blur-none",
        className,
      )}
      {...props}
    >
      {children}
      <div className="flex items-center gap-ds-1">
        <div className="flex min-w-0 flex-1 items-center gap-ds-1">{controls}</div>
        <Button
          type="submit"
          size="icon"
          aria-label={sendLabel}
          disabled={!canSend}
          className="rounded-ds-pill! bg-action text-on-action hover:bg-action-hover active:bg-action-pressed disabled:bg-surface-disabled disabled:text-fg-disabled disabled:opacity-100"
        >
          <ArrowUp />
        </Button>
      </div>
    </form>
  );
}

export { ComposerShell };
