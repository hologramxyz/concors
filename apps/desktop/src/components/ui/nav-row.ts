/**
 * The system nav row, shared by every sidebar row (the app sidebar's team rows and Pull requests,
 * Schedules, Webhooks, workspace and chat rows, the Settings sidebar): 36px tall at radius 8, 8px
 * padding and gap, 16px icons and UI text. Rows are never pills.
 */
export const NAV_ROW =
  "flex h-(--ds-sidebar-row-height) min-w-0 items-center gap-ds-2 rounded-(--ds-sidebar-row-radius) px-ds-2 text-[length:var(--text-ui)] [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4";
