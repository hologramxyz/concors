import { Square } from "lucide-react";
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
 * The one Stop of every composer: the size and shape of the Send button it stands with (28px and
 * round; a phone's composer makes both its touch size), with a filled square. In Send's `place` it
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
      className={
        place === "beside"
          ? "text-fg-secondary"
          : waiting
            ? "disabled:bg-action disabled:text-on-action"
            : undefined
      }
      aria-label={label}
      disabled={disabled}
      onClick={onStop}
    >
      {/* All fill: the quiet colour is translucent, so a stroke over it would show as an edge. */}
      <Square className="fill-current stroke-none" />
    </Button>
  );
  if (!hint) return button;
  return (
    <ControlTooltip text={hint.text} shortcut={hint.shortcut}>
      {button}
    </ControlTooltip>
  );
}
