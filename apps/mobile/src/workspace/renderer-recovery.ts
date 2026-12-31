/**
 * What to do when the project page's web process ends.
 *
 * iOS ends a backgrounded page's process to reclaim memory, so the usual "failure" is simply
 * coming back to the app. The page holds nothing the host cannot send again, so it is started
 * again without asking. Only a page that keeps ending is shown as stopped, with a button: starting
 * that one again by itself would loop.
 */
export const RESTART_WINDOW_MS = 30_000;
export const RESTARTS_BEFORE_STOPPED = 2;

export function afterRendererFailure(restarts: readonly number[], now: number) {
  const recent = restarts.filter((at) => now - at < RESTART_WINDOW_MS);
  return recent.length < RESTARTS_BEFORE_STOPPED
    ? { restart: true, restarts: [...recent, now] }
    : { restart: false, restarts: recent };
}
