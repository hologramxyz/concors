import { createContext, useContext } from "react";

/**
 * Set where a bot's settings are a pane of the dialog around them (Manage bots), not their own
 * panel. What would open a dialog over the settings takes the pane instead (BotSettingsSubView).
 */
export interface BotSettingsPane {
  /** Where a sub-view goes: over the settings, or the sub-view it was opened from, which stay. */
  host: HTMLElement | null;
  /** Says how to leave a sub-view, for the dialog's Escape, until the returned function is called. */
  onSubView: (leave: () => void) => () => void;
}

export const BotSettingsInPane = createContext<BotSettingsPane | null>(null);

/**
 * The variant of an action in a bot's settings that is their primary one. In Manage bots that is
 * New bot, so there it is secondary.
 */
export function useBotSettingsPrimary() {
  return useContext(BotSettingsInPane) ? "secondary" : "default";
}
