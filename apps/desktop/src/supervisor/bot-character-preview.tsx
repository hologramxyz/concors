import {
  SupervisorCharacter,
  type CharacterAppearance,
  type MaterialStatus,
} from "@concors/supervisor-character";
import { BotAvatar } from "./bot-avatar";
import { paletteColor } from "./bot-palette";

/**
 * A bot's character, drawn live from its appearance: every change shows at once without
 * restarting its animation. Where WebGL2 is missing it shows the bot avatar in the chosen colour.
 */
export function BotCharacterPreview({
  appearance,
  size,
  onMaterialStatus,
}: {
  appearance: CharacterAppearance;
  size: number;
  /** Whether its current look is drawn: `ready`, or still `loading` / `switching`. */
  onMaterialStatus?: ((status: MaterialStatus) => void) | undefined;
}) {
  return (
    <div data-bot-preview="" className="flex items-center justify-center">
      <SupervisorCharacter
        appearance={appearance}
        state="idle"
        size={size}
        label=""
        onMaterialStatus={onMaterialStatus}
        renderUnavailable={() => (
          <BotAvatar
            shape="supervisor"
            animate
            aria-hidden="true"
            data-bot-preview-fallback=""
            style={{ color: paletteColor(appearance.palette), width: size, height: size }}
          />
        )}
      />
    </div>
  );
}
