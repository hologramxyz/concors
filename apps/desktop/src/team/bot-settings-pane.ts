import { createContext, useContext, useEffect, useRef } from "react";
import { cn } from "cn";
import { settingsInset } from "@/views/settings-classes";

/**
 * Set where a bot's settings are a pane of the dialog around them (Manage bots), not their own
 * panel. What would open a dialog over the settings takes the pane instead (BotSettingsSubView).
 */
export interface BotSettingsPane {
  /** Where a sub-view goes: over the settings, or the sub-view it was opened from, which stay. */
  host: HTMLElement | null;
  /** Says how to leave what is open, for the dialog's Escape, until the returned function is called. */
  onSubView: (leave: () => void) => () => void;
}

export const BotSettingsInPane = createContext<BotSettingsPane | null>(null);

/** What a block of a connected bot holds, one under the other: in a pane as far apart as fields. */
export const botSettingsStack = cn(
  "grid min-w-0 gap-ds-3 group-data-[pane]/settings:gap-ds-4",
  settingsInset,
);

/** While `open`, the dialog's Escape calls `leave` instead of closing it: the last one opened first. */
export function useLeaveOnEscape(open: boolean, leave: () => void) {
  const onSubView = useContext(BotSettingsInPane)?.onSubView;
  const latest = useRef(leave);
  useEffect(() => {
    latest.current = leave;
  });
  useEffect(() => (open ? onSubView?.(() => latest.current()) : undefined), [open, onSubView]);
}

/**
 * The variant of an action in a bot's settings that is their primary one. In Manage bots that is
 * New bot, so there it is secondary.
 */
export function useBotSettingsPrimary() {
  return useContext(BotSettingsInPane) ? "secondary" : "default";
}
