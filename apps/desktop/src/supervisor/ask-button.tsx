import { cn } from "cn";
import { ControlTooltip } from "@/agents/control-tooltip";
import { Button } from "@/components/ui/button";
import { SupervisorMark } from "./supervisor-look";

/** The Supervisor's still character in asking: the prototype's size for a card's mark. */
const ASK_MARK = 16;

/**
 * Asking the Supervisor about a card or row: its avatar, then "Ask". Its accessible name and
 * tooltip are `label`, "Ask Supervisor".
 */
export function AskButton({
  label,
  disabled,
  onClick,
  onPointerDown,
  className,
  iconOnly = false,
  outline = false,
  words = false,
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
  /** An outline button beside the answers, as tall as they are: a List row's or a Board card's. */
  outline?: boolean;
  /**
   * With `outline`, "Ask" beside the avatar wherever the Overview List it sits in has room for it
   * (768px wide and up), as an answer's button; narrower, the avatar alone, named by its tooltip
   * and label.
   */
  words?: boolean;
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
          className={cn(
            "pointer-events-auto",
            // The answers' own text size; wide enough, as wide as its words, with their padding and gap.
            words &&
              "text-[length:var(--text-ui)] leading-[18px] @[768px]/list:w-auto @[768px]/list:gap-[6px] @[768px]/list:px-[8px]",
            className,
          )}
        >
          <SupervisorMark size={ASK_MARK} />
          {words && (
            <span aria-hidden="true" className="hidden @[768px]/list:inline">
              Ask
            </span>
          )}
        </Button>
      </ControlTooltip>
    );
  const button = (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      onPointerDown={onPointerDown}
      aria-label={label}
      className={cn(
        "mobile-hit-area pointer-events-auto ml-auto flex shrink-0 items-center gap-1 rounded text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
        className,
      )}
    >
      <SupervisorMark size={ASK_MARK} />
      {!iconOnly && (
        <span aria-hidden="true" className="[text-box:trim-both_cap_alphabetic]">
          Ask
        </span>
      )}
    </button>
  );
  return <ControlTooltip text={label}>{button}</ControlTooltip>;
}
