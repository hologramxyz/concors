/**
 * Padding of the rows inside a SettingsCard, for content that is not a plain Row: every row on every
 * Settings page starts, ends and breathes the same.
 */
export const settingsInset = "px-ds-4 py-ds-3";

/** A row with its label on the left and its control on the right, centred on one line. */
export const settingsRow = `flex items-center gap-ds-3 ${settingsInset}`;
