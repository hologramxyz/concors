/** What a cached video was read as: the file must still match it for the copy to be reused. */
export interface VideoStat {
  size: number;
  modified: number;
}

interface Entry extends VideoStat {
  url: string;
}

/**
 * Videos already read from a machine, kept after their tab is switched away from or closed, so
 * coming back plays at once instead of reading the whole file again. Each is an object URL, kept
 * until the total passes the budget, when the least recently shown go first. A URL is revoked
 * only once no tab shows it, even if it was replaced meanwhile by a newer read of its file.
 */
export class VideoCache {
  readonly #entries = new Map<string, Entry>();
  /** How many tabs show each URL, cached or replaced. */
  readonly #users = new Map<string, number>();
  readonly #budget: () => number;
  readonly #revoke: (url: string) => void;

  constructor(budget: () => number, revoke: (url: string) => void = URL.revokeObjectURL) {
    this.#budget = budget;
    this.#revoke = revoke;
  }

  /** The cached video, for a tab to show; it must `release` the URL when it lets go. */
  take(key: string): Entry | undefined {
    const entry = this.#entries.get(key);
    if (!entry) return undefined;
    // Most recently shown last, so the oldest are dropped first.
    this.#entries.delete(key);
    this.#entries.set(key, entry);
    this.#use(entry.url, 1);
    return { ...entry };
  }

  /** Keeps a video just read, which the tab that read it shows and later releases. */
  put(key: string, url: string, stat: VideoStat) {
    this.drop(key);
    this.#entries.set(key, { url, ...stat });
    this.#use(url, 1);
    this.#trim();
  }

  /** Forgets a file's copy, as when it changed on disk; a tab showing it keeps it until released. */
  drop(key: string) {
    const entry = this.#entries.get(key);
    if (!entry) return;
    this.#entries.delete(key);
    this.#revokeUnused(entry.url);
  }

  release(url: string) {
    this.#use(url, -1);
    if (![...this.#entries.values()].some((entry) => entry.url === url)) this.#revokeUnused(url);
    this.#trim();
  }

  #use(url: string, change: number) {
    const users = (this.#users.get(url) ?? 0) + change;
    if (users > 0) this.#users.set(url, users);
    else this.#users.delete(url);
  }

  #revokeUnused(url: string) {
    if (!this.#users.has(url)) this.#revoke(url);
  }

  #trim() {
    let total = 0;
    for (const entry of this.#entries.values()) total += entry.size;
    for (const [key, entry] of this.#entries) {
      if (total <= this.#budget()) return;
      if (this.#users.has(entry.url)) continue;
      this.#entries.delete(key);
      this.#revoke(entry.url);
      total -= entry.size;
    }
  }
}
