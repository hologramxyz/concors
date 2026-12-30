import { createContext, useContext } from "react";

/**
 * Set where a bot's settings are a pane of the dialog around them (Manage bots), not their own
 * panel. What would open a dialog over the settings takes the pane instead (BotSettingsSubView).
 */
export interface BotSettingsPane {
  /** Where a sub-view goes: over the settings, which stay as they were under it. */
  host: HTMLElement | null;
  /** Says how to leave the sub-view that is open, for the dialog's Escape. */
  onSubView: (leave: (() => void) | null) => void;
}

export const BotSettingsInPane = createContext<BotSettingsPane | null>(null);

/**
 * The variant of an action in a bot's settings that is their primary one. In Manage bots that is
 * New bot, so there it is secondary.
 */
export function useBotSettingsPrimary() {
  return useContext(BotSettingsInPane) ? "secondary" : "default";
}
