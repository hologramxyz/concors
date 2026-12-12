/**
 * Where the Needs you popup opens. On the Supervisor's page, while its Needs you pill shows: just
 * under the avatar, name and pill, on their centre line, growing out of the pill. Everywhere else
 * (Overview, a chat, the sidebar's count): centred in the main content area, across and down, so the
 * sidebar never moves it; in a short window, at the area's top with its body scrolling.
 */

/** The Supervisor's live character floating at the top of its page: the prototype's size. */
export const PAGE_MARK = 40;

/** The main content area, which every page fills. */
const area = () => document.querySelector<HTMLElement>(".workspace-surface");

/** The avatar, name and pill row on the Supervisor's page, while it shows. */
function shownRow() {
  const row = document.querySelector<HTMLElement>("[data-supervisor-header] [data-toast-clear]");
  return row && row.offsetParent !== null ? row : null;
}

/** The Needs you pill on the Supervisor's page, while it shows. */
function shownPill() {
  const pill = document.querySelector<HTMLElement>(
    "[data-supervisor-header] [data-needs-you-label]",
  );
  return pill && pill.offsetParent !== null ? pill : null;
}

/** The spacing token, in pixels: the gap under the row is two steps of it, as a toast's is. */
const step = () =>
  parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--spacing")) *
    parseFloat(getComputedStyle(document.documentElement).fontSize) || 4;

export interface NeedsYouSpot {
  /** The popup's top edge and the centre line it is centred on, in the window. */
  top: number;
  centre: number;
  /** The most it may be tall from there; its body scrolls past it, its answers stay in view. */
  most: number;
  /** The pill's centre, which it grows out of and shrinks back into, when it opens from the pill. */
  pill: { x: number; y: number } | null;
}

/** Where a popup `height` tall opens now (see the module's comment). */
export function needsYouSpot(height: number): NeedsYouSpot {
  const frame = area()?.getBoundingClientRect() ?? {
    top: 0,
    left: 0,
    width: window.innerWidth,
    height: window.innerHeight,
    bottom: window.innerHeight,
  };
  // The room it keeps from the area's edges, as a dialog keeps from the window's.
  const edge = 4 * step();
  const row = shownRow()?.getBoundingClientRect();
  const pill = shownPill()?.getBoundingClientRect();
  if (row && pill) {
    const top = row.bottom + 2 * step();
    return {
      top: Math.round(top),
      centre: Math.round(row.left + row.width / 2),
      most: Math.round(window.innerHeight - top - edge),
      pill: { x: pill.left + pill.width / 2, y: pill.top + pill.height / 2 },
    };
  }
  const top = Math.max(frame.top + edge, frame.top + (frame.height - height) / 2);
  return {
    top: Math.round(top),
    centre: Math.round(frame.left + frame.width / 2),
    most: Math.round(frame.bottom - top - edge),
    pill: null,
  };
}
