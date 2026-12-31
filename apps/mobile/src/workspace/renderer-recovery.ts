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

/**
 * The unsent messages the page asked the host to keep, so that a page started again still has them.
 * Kept in memory only: they are for a restart, not for the next launch. Past the limit the oldest
 * goes, as a page that never clears its drafts must not grow the host without end.
 */
export const KEPT_DRAFTS = 200;

export function keepDraft(drafts: Map<string, string>, key: string, value: string | null) {
  drafts.delete(key);
  if (value === null) return;
  drafts.set(key, value);
  const oldest = drafts.keys().next();
  if (drafts.size > KEPT_DRAFTS && !oldest.done) drafts.delete(oldest.value);
}
