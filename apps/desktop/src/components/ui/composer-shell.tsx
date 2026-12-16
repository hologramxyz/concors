import * as React from "react";
import { ArrowUp } from "lucide-react";
import { cn } from "cn";
import { Button } from "./button";

/**
 * The box people type into, a soft hero: the raised surface, 24px corners and one faint 1px edge,
 * with no shadow. It shows no focus treatment at all, on a click or from the keyboard: the caret
 * shows focus. Its inner gaps are 16 to the ink, read off a screenshot's pixels
 * (composer-gaps.ts): the capitals' top, the first letter and the first tool's glyph, and the lowest
 * row of the tools' glyphs. The send button's circle is centred on them, 10 from the right and the
 * bottom. Empty it is 99 tall: its text area has
 * ds-composer-text, two lines and a little. Tool buttons are 28px, round and unfilled in the secondary text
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
        "flex flex-col rounded-(--ds-composer-radius) bg-(--ds-composer-bg) ds-composer-pad text-fg-primary [box-shadow:var(--ds-composer-edge)] [--composer-edge:0px]",
        // Tool buttons: 28px, round, no fill at rest, secondary text.
        "[&_[data-slot=button][data-variant=ghost]]:rounded-ds-pill [&_[data-slot=button][data-variant=ghost]]:text-fg-secondary",
        className,
      )}
      {...props}
    >
      {children}
      <div className="ds-composer-tools flex items-center gap-ds-1">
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
