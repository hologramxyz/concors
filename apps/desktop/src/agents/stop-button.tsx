import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { ControlTooltip } from "./control-tooltip";

export interface StopAction {
  /** Its accessible name. */
  label: string;
  /** What its tooltip says, with the shortcut that does the same; none without it. */
  hint?: { text: string; shortcut?: string | undefined } | undefined;
  /** It is there but cannot stop anything yet, such as a turn the machine has not confirmed. */
  disabled?: boolean | undefined;
  /**
   * Disabled only while the machine answers. In Send's place it keeps its fill then, so Send turns
   * into Stop without the button blinking grey between the two.
   */
  waiting?: boolean | undefined;
  onStop: () => void;
}

/**
 * A square a little over a third of its button: 10 in 28, and 16 in a phone's 44 (mobile.css sets
 * `--stop-square`), both even, so it is centred on whole pixels. Drawn here because the icon set's
 * square fills its box and has sharper corners. Its corners are the smallest radius, but never more
 * than 30% of it (3 of 10): the whole 4, or the rounded corner preference's 8, would make it a dot.
 */
function StopSquare() {
  return (
    <span
      aria-hidden="true"
      data-stop-square=""
      className="block size-[var(--stop-square,10px)] shrink-0 rounded-[min(var(--ds-radius-xs),30%)] bg-current"
    />
  );
}

/**
 * Send and Stop paint the whole of their button: the icon button's 28 (44 on a phone). A Button
 * leaves its clear 1px edge unpainted, which made the discs 26 in one composer and 28 in the other.
 */
export const WHOLE_DISC = "bg-clip-border";

/**
 * The one Stop of every composer: the size and shape of the Send button it stands with (28px and
 * round; a phone's composer makes both its touch size), with a filled square (StopSquare). In Send's `place` it
 * is the primary action and has Send's fill; `beside` Send it is as quiet as the composer's other
 * tools, so Send stays the main action.
 */
export function StopButton({
  place,
  label,
  hint,
  disabled,
  waiting,
  onStop,
}: StopAction & { place: "send" | "beside" }) {
  const button = (
    <Button
      type="button"
      size="icon"
      variant={place === "send" ? "default" : "ghost"}
      className={cn(
        WHOLE_DISC,
        place === "beside"
          ? "text-fg-secondary"
          : waiting && "disabled:bg-action disabled:text-on-action",
      )}
      aria-label={label}
      disabled={disabled}
      onClick={onStop}
    >
      <StopSquare />
    </Button>
  );
  if (!hint) return button;
  return (
    <ControlTooltip text={hint.text} shortcut={hint.shortcut}>
      {button}
    </ControlTooltip>
  );
}
