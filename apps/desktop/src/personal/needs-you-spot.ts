/** On Tasks the popup is centred over the workspace. Keep the sidebar clear and
 * leave the actions accessible in a short window. */
const area = () => document.querySelector<HTMLElement>(".workspace-surface");

/** Resolve the spacing token in pixels at the current zoom. */
const step = () =>
  parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--spacing")) *
    parseFloat(getComputedStyle(document.documentElement).fontSize) || 4;

export function needsYouSpot(height: number, width: number) {
  const frame = area()?.getBoundingClientRect() ?? {
    top: 0,
    left: 0,
    width: window.innerWidth,
    height: window.innerHeight,
    bottom: window.innerHeight,
  };
  // The room it keeps from the area's edges, as a dialog keeps from the window's.
  const edge = 4 * step();
  // Include the composer in the cap so a long review leaves the workspace visible.
  const cap = Math.min(640, frame.height * 0.8);
  const top = Math.max(frame.top + edge, frame.top + (frame.height - Math.min(height, cap)) / 2);
  return {
    top: Math.round(top),
    centre: Math.round(
      Math.min(frame.left + frame.width / 2, window.innerWidth - edge - width / 2),
    ),
    most: Math.floor(Math.min(cap, frame.bottom - top - edge)),
  };
}
