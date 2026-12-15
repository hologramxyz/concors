import * as React from "react";
import { ArrowUp } from "lucide-react";
import { cn } from "cn";
import { Button } from "./button";

/**
 * The box people type into, a soft hero: the raised surface, 24px corners, 12px padding and one
 * faint 1px edge, with no shadow. It shows no focus treatment at all, on a click or from the
 * keyboard: the caret shows focus. Empty it is 80 tall: 12, one 20px line, 8, the 28px tools, 12; the
 * text starts where the first tool's icon does. Tool buttons are 28px, round and unfilled in the secondary text
 * colour; the send button is 28px, round and filled in ink (white in dark), neutral grey and
 * disabled until `canSend`.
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
        "flex flex-col gap-ds-2 rounded-(--ds-composer-radius) bg-(--ds-composer-bg) p-(--ds-composer-padding) text-fg-primary [box-shadow:var(--ds-composer-edge)]",
        // Tool buttons: 28px, round, no fill at rest, secondary text.
        "[&_[data-slot=button][data-variant=ghost]]:rounded-ds-pill [&_[data-slot=button][data-variant=ghost]]:text-fg-secondary",
        className,
      )}
      {...props}
    >
      {children}
      {/* The first tool's 16px icon, not its 28px button, lines up with the text above it. */}
      <div className="-ml-[6px] flex items-center gap-ds-1">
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
