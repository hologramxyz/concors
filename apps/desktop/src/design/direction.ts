/**
 * EXPLORATION ONLY: branches explore/design-language*, never merged.
 *
 * Picks which design language look the browser build shows, so the three candidates can be
 * compared on the real app. `?design=linear`, `terminal` or `soft` switches to that look and
 * remembers it in this browser; `?design=off` (or `baseline`) goes back to today's look, which is
 * also what shows when nothing was ever picked. The look is one attribute on the root element,
 * `data-design`, that the CSS in this folder reads; nothing else in the app knows about it. A look
 * remembered from an earlier round (a, b, c, glass, midnight, bright) is ignored, so it falls back
 * to today's.
 *
 * A look is a token, type and motion layer: it changes no behaviour, copy or layout logic. Once one
 * is picked this module and the attribute go away, and the winning values move into the real
 * tokens in styles.css.
 */
export const DESIGN_DIRECTIONS = ["linear", "terminal", "soft"] as const;
export type DesignDirection = (typeof DESIGN_DIRECTIONS)[number];

export const DESIGN_DIRECTION_KEY = "concors.design-direction.explore";

const isDirection = (value: string | null | undefined): value is DesignDirection =>
  DESIGN_DIRECTIONS.some((direction) => direction === value);

/**
 * The direction to show, and what to remember, from the address's `design` parameter and what
 * was remembered before. `remember` is `undefined` when the stored value should stay as it is, and
 * `null` when it should be forgotten.
 */
export function pickDesignDirection(
  param: string | null,
  stored: string | null,
): { direction: DesignDirection | null; remember: DesignDirection | null | undefined } {
  const asked = param?.trim().toLowerCase();
  if (isDirection(asked)) return { direction: asked, remember: asked };
  if (asked === "off" || asked === "baseline" || asked === "none")
    return { direction: null, remember: null };
  return { direction: isDirection(stored) ? stored : null, remember: undefined };
}

/** Sets the root attribute from the address and local storage. */
export function applyDesignDirection() {
  let stored: string | null = null;
  try {
    stored = window.localStorage.getItem(DESIGN_DIRECTION_KEY);
  } catch {
    // Storage can be unavailable; the address alone still picks for this load.
  }
  const { direction, remember } = pickDesignDirection(
    new URLSearchParams(window.location.search).get("design"),
    stored,
  );
  try {
    if (remember === null) window.localStorage.removeItem(DESIGN_DIRECTION_KEY);
    else if (remember) window.localStorage.setItem(DESIGN_DIRECTION_KEY, remember);
  } catch {
    // As above.
  }
  if (direction) document.documentElement.dataset["design"] = direction;
  else delete document.documentElement.dataset["design"];
}
