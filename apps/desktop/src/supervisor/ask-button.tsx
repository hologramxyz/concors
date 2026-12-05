import { MessageCircle } from "lucide-react";
import { cn } from "cn";
import { ControlTooltip } from "@/agents/control-tooltip";
import { Button } from "@/components/ui/button";

/** "Ask Supervisor" or "Ask <bot>" on a Needs you card or row. */
export function AskButton({
  label,
  disabled,
  onClick,
  onPointerDown,
  className,
  iconOnly = false,
  outline = false,
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
  /** Before the click: an open row takes the words selected in it, before anything clears them. */
  onPointerDown?: (() => void) | undefined;
  /** Where it sits, and when it shows (an Overview row's shows on hover, focus or selection). */
  className?: string | undefined;
  /** Its icon alone, named by its tooltip: a Board card's footer beside the answers. */
  iconOnly?: boolean;
  /** A square outline icon button beside the answers, as tall as they are: a List row's. */
  outline?: boolean;
}) {
  if (outline)
    return (
      <ControlTooltip text={label}>
        <Button
          size="icon-sm"
          variant="outline"
          disabled={disabled}
          onClick={onClick}
          onPointerDown={onPointerDown}
          aria-label={label}
          className={cn("pointer-events-auto", className)}
        >
          <MessageCircle />
        </Button>
      </ControlTooltip>
    );
  const button = (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      onPointerDown={onPointerDown}
      aria-label={iconOnly ? label : undefined}
      className={cn(
        "mobile-hit-area pointer-events-auto ml-auto flex shrink-0 items-center gap-1 rounded text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
        className,
      )}
    >
      <MessageCircle className="size-3.5" />
      {!iconOnly && <span className="[text-box:trim-both_cap_alphabetic]">{label}</span>}
    </button>
  );
  return iconOnly ? <ControlTooltip text={label}>{button}</ControlTooltip> : button;
}
