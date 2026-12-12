/**
 * Where the Needs you popup opens: centred at the top of the main content area, just under the
 * Supervisor's avatar, name and Needs you pill, whatever opened it. On the Supervisor's page that
 * row is measured; elsewhere (Overview, a chat) the popup takes the same place, the row's last
 * measured depth below the area's top.
 */

/** The Supervisor's live character floating at the top of its page: the prototype's size. */
export const PAGE_MARK = 40;

/** How far the row's lower edge sat below the main content area's top, when last laid out. */
let rowDepth: number | null = null;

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
  /** The pill's centre, which it grows out of and shrinks back into, when the pill shows. */
  pill: { x: number; y: number } | null;
}

/** Where the popup opens now (see the module's comment). */
export function needsYouSpot(): NeedsYouSpot {
  const frame = area()?.getBoundingClientRect();
  noteSupervisorRow();
  const row = shownRow()?.getBoundingClientRect();
  const pill = shownPill()?.getBoundingClientRect();
  const top = (frame?.top ?? 0) + (rowDepth ?? builtDepth()) + 2 * step();
  const centre = row
    ? row.left + row.width / 2
    : frame
      ? frame.left + frame.width / 2
      : window.innerWidth / 2;
  return {
    top: Math.round(top),
    centre: Math.round(centre),
    pill: pill ? { x: pill.left + pill.width / 2, y: pill.top + pill.height / 2 } : null,
  };
}

/**
 * The row's depth from what it is built of, until the page has shown it with its pill: its top
 * padding, the avatar, the name's box (one line of small text, its padding and border) and the
 * pill's line, two small gaps apart.
 */
function builtDepth() {
  const probe = document.createElement("span");
  probe.className = "text-sm";
  probe.style.position = "fixed";
  probe.style.visibility = "hidden";
  probe.textContent = "Supervisor";
  document.body.append(probe);
  const line = parseFloat(getComputedStyle(probe).lineHeight) || 0;
  probe.remove();
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  return (
    2 * step() + PAGE_MARK + 1.5 * step() + (line + 2 * step() + 2) + 1.5 * step() + 1.25 * rem
  );
}

/** Records the row's depth while it shows, so other pages can open the popup at the same place. */
export function noteSupervisorRow() {
  const frame = area()?.getBoundingClientRect();
  const row = shownRow()?.getBoundingClientRect();
  // With its pill: the popup only opens while something waits, when the pill shows.
  if (row && frame && shownPill()) rowDepth = row.bottom - frame.top;
}
