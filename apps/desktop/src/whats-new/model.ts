import { z } from "zod";

const versionPattern =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
const versionSchema = z.string().regex(versionPattern);
const highlightSchema = z.object({
  title: z.string().trim().min(1).max(100),
  body: z.string().trim().min(1).max(280),
  demo: z.string().optional(),
  /** A recorded scenario in assets/whats-new, or a still there; see clips.ts. */
  clip: z
    .string()
    .regex(/^[a-z0-9-]+$/)
    .optional(),
  still: z
    .string()
    .regex(/^[a-z0-9-]+$/)
    .optional(),
});

export const highlightsSchema = z.record(versionSchema, z.array(highlightSchema));
export type Highlights = z.infer<typeof highlightsSchema>;
export type Highlight = z.infer<typeof highlightSchema>;

const announcementSchema = z.object({
  from: versionSchema.optional(),
  includeFrom: z.boolean().optional(),
  version: versionSchema,
  status: z.enum(["pending", "toast-dismissed", "seen"]),
});
export type Announcement = z.infer<typeof announcementSchema>;

export const releaseStateSchema = z.object({
  lastLaunchedVersion: versionSchema,
  seenVersion: versionSchema.optional(),
  announcement: announcementSchema.optional(),
});
export type ReleaseState = z.infer<typeof releaseStateSchema>;

const numeric = /^\d+$/;
const compareText = (a: string, b: string) => (a === b ? 0 : a < b ? -1 : 1);
const compareNumber = (a: string, b: string) => Math.sign(a.length - b.length) || compareText(a, b);

/** Compares release versions, including prereleases but ignoring build metadata. */
export function compareVersions(left: string, right: string): number {
  const a = versionPattern.exec(left);
  const b = versionPattern.exec(right);
  if (!a || !b) return compareText(left, right);
  const core =
    compareNumber(a[1] ?? "", b[1] ?? "") ||
    compareNumber(a[2] ?? "", b[2] ?? "") ||
    compareNumber(a[3] ?? "", b[3] ?? "");
  if (core) return core;
  const preA = a[4]?.split(".");
  const preB = b[4]?.split(".");
  if (!preA || !preB) return Number(!preA) - Number(!preB);
  for (const [i, x] of preA.entries()) {
    const y = preB[i];
    if (y === undefined) return 1;
    const nx = numeric.test(x);
    const ny = numeric.test(y);
    const order = nx && ny ? compareNumber(x, y) : nx !== ny ? (nx ? -1 : 1) : compareText(x, y);
    if (order) return order;
  }
  return Math.sign(preA.length - preB.length);
}

/** Newest release first, preserving each release's ranking. */
export function selectHighlights(
  highlights: Highlights,
  current: string,
  previous?: string,
  includePrevious = false,
): Highlight[] {
  const versions = Object.keys(highlights)
    .filter((version) => {
      const order = compareVersions(version, current);
      if (previous === undefined) return order === 0;
      const start = compareVersions(version, previous);
      return order <= 0 && (start > 0 || (includePrevious && start === 0));
    })
    .sort((a, b) => compareVersions(b, a));
  const result: Highlight[] = [];
  const seen = new Set<string>();
  for (const version of versions) {
    for (const card of highlights[version] ?? []) {
      const key = card.title.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(card);
      if (result.length === 3) return result;
    }
  }
  return result;
}

export function recordLaunch(
  previous: ReleaseState | null,
  current: string,
  establishedDevice = false,
): ReleaseState {
  if (!previous) {
    return {
      lastLaunchedVersion: current,
      ...(establishedDevice && { announcement: { version: current, status: "pending" } }),
    };
  }
  if (previous.lastLaunchedVersion === current) return previous;
  const next: ReleaseState = { lastLaunchedVersion: current, seenVersion: previous.seenVersion };
  if (
    compareVersions(current, previous.lastLaunchedVersion) > 0 &&
    (!previous.seenVersion || compareVersions(current, previous.seenVersion) > 0)
  ) {
    const announcement = previous.announcement;
    const pending = announcement?.status === "pending";
    next.announcement = {
      from: pending
        ? (announcement.from ?? announcement.version)
        : (announcement?.version ?? previous.lastLaunchedVersion),
      ...(pending && (announcement.includeFrom || announcement.from === undefined)
        ? { includeFrom: true }
        : {}),
      version: current,
      status: "pending",
    };
  }
  return next;
}

export function announcementMode(
  announcement: Announcement | undefined,
  cards: readonly Highlight[],
): "walkthrough" | "toast" | null {
  if (announcement?.status !== "pending") return null;
  return cards.length ? "walkthrough" : "toast";
}

export function hasUnreadHighlights(
  announcement: Announcement | undefined,
  cards: readonly Highlight[],
): boolean {
  return cards.length > 0 && announcement !== undefined && announcement.status !== "seen";
}

export function acknowledgeUpdate(state: ReleaseState, viewed: boolean): ReleaseState {
  if (!state.announcement || state.announcement.status === "seen") return state;
  if (!viewed && state.announcement.status === "toast-dismissed") return state;
  return {
    ...state,
    announcement: { ...state.announcement, status: viewed ? "seen" : "toast-dismissed" },
    ...(viewed ? { seenVersion: state.announcement.version } : {}),
  };
}
