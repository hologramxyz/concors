export const DEFAULT_OVERVIEW_WIDTH = 340;
export const OVERVIEW_WIDTH_KEY = "concors.supervisor.overview-width";
const MIN_WIDTH = 240;
const MAX_WIDTH = 560;

export function overviewBounds(available: number) {
  const max = Math.min(MAX_WIDTH, Math.floor(available * 0.6));
  return { min: Math.min(MIN_WIDTH, max), max };
}

export function clampOverviewWidth(width: number, { min, max }: ReturnType<typeof overviewBounds>) {
  return Math.round(Math.max(min, Math.min(max, width)));
}

export function savedOverviewWidth(value: string | null) {
  const width = Number(value);
  return Number.isInteger(width) && width >= MIN_WIDTH && width <= MAX_WIDTH
    ? width
    : DEFAULT_OVERVIEW_WIDTH;
}
