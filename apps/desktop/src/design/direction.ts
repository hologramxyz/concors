/**
 * EXPLORATION ONLY: branches explore/design-language*, never merged.
 *
 * Picks which design language look the browser build shows, so it can be compared with today's on
 * the real app. `?design=soft` switches to that look and remembers it in this browser; `?design=off` (or `baseline`) goes back to today's look, which is
 * also what shows when nothing was ever picked. The look is one attribute on the root element,
 * `data-design`, that the CSS in this folder reads; nothing else in the app knows about it. A look
 * remembered from an earlier round (a, b, c, glass, midnight, bright, linear, terminal) is ignored, so it falls back
 * to today's.
 *
 * Round 4 added brand palettes on Soft; v5 keeps three: `?palette=signal` (the default), `mono` or
 * `cobalt` sets `data-palette` on the root and is remembered the same way. A palette remembered
 * from round 4 that was dropped (morph, petrol, vermilion, fine) falls back to Signal.
 *
 * A look is a token, type and motion layer: it changes no behaviour, copy or layout logic. Once one
 * is picked this module and the attribute go away, and the winning values move into the real
 * tokens in styles.css.
 */
export const DESIGN_DIRECTIONS = ["soft"] as const;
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

export const DESIGN_PALETTES = ["signal", "mono", "cobalt"] as const;
export type DesignPalette = (typeof DESIGN_PALETTES)[number];

export const DESIGN_PALETTE_KEY = "concors.design-palette.explore";

const isPalette = (value: string | null | undefined): value is DesignPalette =>
  DESIGN_PALETTES.some((palette) => palette === value);

/** The palette to show, and what to remember, the same way as the direction; Signal by default. */
export function pickDesignPalette(
  param: string | null,
  stored: string | null,
): { palette: DesignPalette; remember: DesignPalette | undefined } {
  const asked = param?.trim().toLowerCase();
  if (isPalette(asked)) return { palette: asked, remember: asked };
  return { palette: isPalette(stored) ? stored : "signal", remember: undefined };
}

const read = (key: string) => {
  try {
    return window.localStorage.getItem(key);
  } catch {
    // Storage can be unavailable; the address alone still picks for this load.
    return null;
  }
};
const write = (key: string, value: string | null | undefined) => {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else if (value) window.localStorage.setItem(key, value);
  } catch {
    // As above.
  }
};

/** Sets the root attributes from the address and local storage. */
export function applyDesignDirection() {
  const search = new URLSearchParams(window.location.search);
  const { direction, remember } = pickDesignDirection(
    search.get("design"),
    read(DESIGN_DIRECTION_KEY),
  );
  write(DESIGN_DIRECTION_KEY, remember);
  const picked = pickDesignPalette(search.get("palette"), read(DESIGN_PALETTE_KEY));
  write(DESIGN_PALETTE_KEY, picked.remember);
  const root = document.documentElement;
  if (direction) {
    root.dataset["design"] = direction;
    root.dataset["palette"] = picked.palette;
  } else {
    delete root.dataset["design"];
    delete root.dataset["palette"];
  }
}
