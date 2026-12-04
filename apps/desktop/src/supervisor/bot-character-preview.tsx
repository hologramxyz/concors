import { cn } from "cn";
import { BotAvatar } from "./bot-avatar";
import { botColorValue, type BotAppearance } from "./bot-appearance-options";

/**
 * A bot's character as the dialog's choices make it. Until the character components arrive it
 * draws the Supervisor's avatar in the chosen colour, so only the colour shows; body, material and
 * face are carried on the element for the components that will draw them.
 */
export function BotCharacterPreview({
  body,
  color,
  material,
  face,
  className,
}: BotAppearance & { className?: string }) {
  return (
    <div
      data-bot-preview=""
      data-body={body}
      data-color={color}
      data-material={material}
      data-face={face}
      className={cn("flex items-center justify-center", className)}
      style={{ color: botColorValue(color) }}
    >
      <BotAvatar shape="supervisor" animate className="size-full" aria-hidden="true" />
    </div>
  );
}
