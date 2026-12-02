import { z } from "zod";
import { WATCH_LINK_ID } from "@concors/protocol";

/*
 * Watch links turned off (docs/watch-links.md). The control plane stops minting tokens for a link
 * the moment it is turned off, and its tokens live at most five minutes. To close sockets already
 * open on such a link sooner, the machine's heartbeat answer lists links turned off lately, and
 * the gateway cuts their sockets and refuses their tokens (including renewals) from then on.
 */

/** A token lasts at most 15 minutes, so a link need only be remembered a little longer. */
const REMEMBER_MS = 20 * 60_000;

const HeartbeatAnswerSchema = z.object({
  revokedWatchLinks: z.array(z.string().regex(WATCH_LINK_ID)).max(1000).optional(),
});

/** The watch links a heartbeat answer says were turned off; none when it says nothing. */
export function revokedWatchLinks(body: string): string[] {
  try {
    return HeartbeatAnswerSchema.parse(JSON.parse(body)).revokedWatchLinks ?? [];
  } catch {
    return [];
  }
}

export class WatchLinkRevocations {
  readonly #revoked = new Map<string, number>();
  readonly #listeners = new Set<(link: string) => void>();
  readonly #now: () => number;

  constructor(now: () => number = Date.now) {
    this.#now = now;
  }

  revoke(links: readonly string[]): void {
    const now = this.#now();
    for (const [link, at] of this.#revoked) if (now - at > REMEMBER_MS) this.#revoked.delete(link);
    for (const link of links) {
      const known = this.#revoked.has(link);
      this.#revoked.set(link, now);
      if (!known) for (const listener of this.#listeners) listener(link);
    }
  }

  revoked(link: string | undefined): boolean {
    return !!link && this.#revoked.has(link);
  }

  /** Calls back for each link turned off from now on. */
  subscribe(listener: (link: string) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }
}
