import {
  DEFAULT_APPEARANCE,
  validateAppearance,
  type CharacterAppearance,
} from "@concors/supervisor-character";

export interface SupervisorLookResult {
  appearance: CharacterAppearance;
  /** Its own saved look; false for the default, which is only saved when the person saves. */
  saved: boolean;
}

/**
 * The Supervisor's look: the one the person saved, checked with the character package (an older one
 * is brought up to date), or, with none saved or one the package cannot draw, the package's default
 * look (`DEFAULT_APPEARANCE`). The default is only stored once the person saves.
 */
export function supervisorLook(stored: unknown): SupervisorLookResult {
  if (stored) {
    const result = validateAppearance(stored);
    if (result.ok) return { appearance: result.appearance, saved: true };
  }
  return { appearance: DEFAULT_APPEARANCE, saved: false };
}
