import { cn } from "cn";
import { ControlTooltip } from "@/agents/control-tooltip";
import { Button } from "@/components/ui/button";
import { SupervisorMark } from "./supervisor-look";

/** The Supervisor's still character in asking: the prototype's size for a card's mark. */
const ASK_MARK = 16;

/**
 * Asking the Supervisor about a card or row: its avatar, then "Ask". Its accessible name and
 * tooltip are `label`: "Ask" and the Supervisor's saved name. On Overview's List rows and Board cards it is a ghost
 * button, so it never reads as one more answer: no edge and no fill at rest, in the muted text
 * colour; hovered or focused from the keyboard, the ghost button's fill and the full text colour.
 */
export function AskButton({
  label,
  disabled,
  onClick,
  onPointerDown,
  className,
  iconOnly = false,
  ghost,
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
  /**
   * A ghost button: on a List row, after the answers and as tall as they are; on a Board card, at
   * its top right, no taller than the line it sits on.
   */
  ghost?: "row" | "card" | undefined;
  /**
   * On a List row, "Ask" beside the avatar wherever the Overview List it sits in has room for it
   * (768px wide and up); narrower, the avatar alone, named by its tooltip and label.
   */
  words?: boolean;
}) {
  if (ghost)
    return (
      <ControlTooltip text={label}>
        <Button
          size={ghost === "row" ? "icon-sm" : "xs"}
          variant="ghost"
          disabled={disabled}
          onClick={onClick}
          onPointerDown={onPointerDown}
          aria-label={label}
          className={cn(
            "pointer-events-auto text-muted-foreground focus-visible:bg-muted focus-visible:text-foreground dark:focus-visible:bg-muted/50",
            // The answers' own text size; wide enough, as wide as its words, with their padding and gap.
            ghost === "row" &&
              words &&
              "text-[length:var(--text-ui)] leading-[18px] @[768px]/list:w-auto @[768px]/list:gap-[6px] @[768px]/list:px-[8px]",
            // The card's small text, on a line no taller than the workspace's.
            ghost === "card" &&
              "h-5 min-h-0 shrink-0 gap-1 px-1.5 py-0 text-xs leading-5 font-normal",
            className,
          )}
        >
          <SupervisorMark size={ASK_MARK} />
          {(ghost === "card" || words) && (
            <span
              aria-hidden="true"
              className={cn(ghost === "row" && "hidden @[768px]/list:inline")}
            >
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
