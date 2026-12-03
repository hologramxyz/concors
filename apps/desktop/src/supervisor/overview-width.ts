/** A side panel's widths: where its saved width is kept, what it starts at, and its limits. */
export interface PanelWidths {
  key: string;
  initial: number;
  min: number;
  max: number;
}

export const DEFAULT_OVERVIEW_WIDTH = 340;
export const OVERVIEW_WIDTH_KEY = "concors.supervisor.overview-width";
/** Overview beside the Supervisor chat. */
export const OVERVIEW_WIDTHS: PanelWidths = {
  key: OVERVIEW_WIDTH_KEY,
  initial: DEFAULT_OVERVIEW_WIDTH,
  min: 240,
  max: 560,
};
/** The Supervisor chat beside Overview's list: wide enough for its messages and composer. */
export const SUPERVISOR_PANEL_WIDTHS: PanelWidths = {
  key: "concors.overview.supervisor-width",
  initial: 400,
  min: 320,
  max: 560,
};

export function overviewBounds(available: number, widths: PanelWidths = OVERVIEW_WIDTHS) {
  const max = Math.min(widths.max, Math.floor(available * 0.6));
  return { min: Math.min(widths.min, max), max };
}

export function clampOverviewWidth(width: number, { min, max }: ReturnType<typeof overviewBounds>) {
  return Math.round(Math.max(min, Math.min(max, width)));
}

export function savedOverviewWidth(value: string | null, widths: PanelWidths = OVERVIEW_WIDTHS) {
  const width = Number(value);
  return Number.isInteger(width) && width >= widths.min && width <= widths.max
    ? width
    : widths.initial;
}
