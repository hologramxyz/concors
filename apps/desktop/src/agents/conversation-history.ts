import type { AgentConversation, AgentInfo, AgentItem } from "@concors/protocol";
import { mergeItem, mergeItems } from "@concors/client-core";
import { mergeTurnStatus } from "./turn-status";

// A daemon page can be shorter when it reaches the byte limit.
export const HISTORY_PAGE_LIMIT = 80;
export const HISTORY_WINDOW = 3 * HISTORY_PAGE_LIMIT;
// Only evicted rows, never rendered. A reversal should not need another round trip
// to the machine.
const KEPT_PAGES = 3;
type Edge = "earlier" | "newer";
interface EvictedPage {
  items: AgentItem[];
  more: boolean;
}
/** Sub-agent rows remembered outside the window, so one that just finished still reads as done. */
const KEPT_SUB_AGENTS = 32;
export type HistoryDirection = "latest" | Edge;
export interface HistoryCursor {
  before?: number;
  after?: number;
}
export interface HistorySnapshot {
  items: AgentItem[];
  turnStatus: AgentItem[];
  /**
   * Sub-agent rows kept current whether or not they are in `items`: the window moves with the
   * reader, and what is still running stays on show wherever that is.
   */
  subAgents: AgentItem[];
  hasEarlier: boolean;
  hasNewer: boolean;
  ready: boolean;
  loading: HistoryDirection | "jump" | null;
  error: { direction: HistoryDirection; message: string } | null;
  /**
   * The last row held when a catch-up failed: rows may be missing after it, and live replies may
   * already sit past them. Only the latest page closes that hole; paging on from the last row
   * would skip it.
   */
  behind: number | null;
  reset: number;
}

/** A contiguous, bounded window; streamed tails never splice a gap into older history. */
export class ConversationHistory {
  private snapshot: HistorySnapshot = {
    items: [],
    turnStatus: [],
    subAgents: [],
    hasEarlier: false,
    hasNewer: false,
    ready: false,
    loading: null,
    error: null,
    behind: null,
    reset: 0,
  };
  private listeners = new Set<() => void>();
  private generation = 0;
  private revision = 0;
  private bidirectional = false;
  private following = true;
  private newest = -1;
  private cache: Record<Edge, EvictedPage[]> = { earlier: [], newer: [] };
  /**
   * The history changed under the window (a replay, a rewind): what shows is stale until the
   * latest page replaces it. It stays on screen meanwhile; emptying the chat dropped the reader
   * to the top while the machine answered.
   */
  private stale = false;
  /**
   * Rows that arrived live while the page to show them in was still on its way. The machine can
   * answer that read from before a turn began and deliver the answer after the turn's first
   * rows, so the page alone would leave them out, and nothing asks for them again.
   */
  private early = new Map<string, AgentItem>();
  private read: (cursor: HistoryCursor) => Promise<AgentConversation>;
  constructor(read: (cursor: HistoryCursor) => Promise<AgentConversation>) {
    this.read = read;
  }
  getSnapshot = () => this.snapshot;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  private update(next: Partial<HistorySnapshot>) {
    this.snapshot = { ...this.snapshot, ...next };
    for (const listener of this.listeners) listener();
  }
  setFollowing = (following: boolean) => {
    this.following = following;
  };
  /** The innermost row a page could evict. Only a cached page's size is known up front. */
  evictionBoundary(direction: Edge) {
    if (!this.bidirectional) return undefined;
    const size = this.cache[direction].at(-1)?.items.length ?? HISTORY_PAGE_LIMIT;
    const kept = HISTORY_WINDOW - size;
    const { items } = this.snapshot;
    return (direction === "earlier" ? items[kept] : items.at(-kept - 1))?.position;
  }
  private window(items: AgentItem[], hasEarlier: boolean, hasNewer: boolean, trim: Edge) {
    let { behind } = this.snapshot;
    if (this.bidirectional && items.length > HISTORY_WINDOW) {
      const pages = this.cache[trim];
      if (trim === "newer") {
        pages.push({ items: items.slice(HISTORY_WINDOW), more: hasNewer });
        items = items.slice(0, HISTORY_WINDOW);
        hasNewer = true;
        // The hole left the window with those rows, so paging forward reads them all again.
        if (behind !== null && (items.at(-1)?.position ?? -1) <= behind) {
          behind = null;
          pages.length = 0;
        }
      } else {
        pages.push({ items: items.slice(0, -HISTORY_WINDOW), more: hasEarlier });
        items = items.slice(-HISTORY_WINDOW);
        hasEarlier = true;
      }
      if (pages.length > KEPT_PAGES) pages.shift();
    }
    return { items, hasEarlier, hasNewer, behind };
  }
  cancel = () => {
    // After a disconnect, discarded events could have revised any cached item.
    this.cache = { earlier: [], newer: [] };
    this.early.clear();
    this.generation++;
    this.update({ loading: null });
  };
  invalidate = (agent: AgentInfo) => {
    const revision = agent.historyRevision ?? 0;
    if (revision <= this.revision) return;
    this.cancel();
    this.revision = revision;
    this.newest = -1;
    this.stale = true;
    void this.load("latest");
  };
  receive = (item: AgentItem) => {
    this.newest = Math.max(this.newest, item.position);
    this.trackSubAgent(item);
    const current = this.snapshot;
    const turnStatus = mergeTurnStatus(current.turnStatus, [item]);
    // An older daemon replays a whole saved chat ahead of the page: one lookup per row.
    if (
      (!current.ready || this.stale) &&
      (this.early.get(item.id)?.revision ?? -1) <= item.revision
    )
      this.early.set(item.id, item);
    // Until the latest page arrives it includes everything saved so far. Older daemons replay a
    // chat's whole history as items before answering its first read, which drew it from the top.
    const items = current.ready && !this.stale ? mergeItem(current.items, item) : current.items;
    // A merge that kept the length replaced a row it already had.
    const existing = items.length === current.items.length;
    if (
      !current.ready ||
      this.stale ||
      (!existing && (current.hasNewer || item.position < (current.items[0]?.position ?? 0)))
    ) {
      // A streamed tool result can finish while its page is off screen.
      if (!existing) {
        const edge = item.position < (current.items[0]?.position ?? 0) ? "earlier" : "newer";
        for (const page of this.cache[edge]) {
          const prior = page.items.find((row) => row.id === item.id);
          if (prior) {
            page.items = mergeItem(page.items, item);
            break;
          }
        }
      }
      if (turnStatus !== current.turnStatus) this.update({ turnStatus });
      return;
    }
    if (this.bidirectional && items.length > HISTORY_WINDOW) {
      if (this.following) {
        // Sliding by one live row breaks adjacency to the last full history page.
        this.cache.earlier = [];
        this.update({ items: items.slice(-HISTORY_WINDOW), hasEarlier: true, turnStatus });
      } else this.update({ items: items.slice(0, HISTORY_WINDOW), hasNewer: true, turnStatus });
    } else this.update({ items, turnStatus });
  };
  private trackSubAgent(item: AgentItem) {
    if (item.presentation?.type !== "sub_agent") return;
    const known = this.snapshot.subAgents;
    if (item.status !== "running" && !known.some((entry) => entry.id === item.id)) return;
    this.update({ subAgents: mergeItem(known, item).slice(-KEPT_SUB_AGENTS) });
  }
  /** Jump through the message index without retaining every intervening tool result. */
  reveal = async (position: number): Promise<void> => {
    if (this.stale) throw new Error("Conversation changed. Select the message again.");
    this.cancel();
    if (this.snapshot.items.some((item) => item.position === position)) return;
    const generation = this.generation;
    const check = (page: AgentConversation) => {
      if (generation !== this.generation)
        throw new Error("Conversation changed. Select the message again.");
      if ((page.agent.historyRevision ?? 0) !== this.revision) {
        this.invalidate(page.agent);
        throw new Error("Conversation changed. Select the message again.");
      }
    };
    this.update({ loading: "jump", error: null });
    try {
      if (this.bidirectional) {
        const page = await this.read({ before: position + 1 });
        check(page);
        if (!page.items.some((item) => item.position === position))
          throw new Error("This message is no longer available.");
        // Include following context so the selected prompt can align at the top,
        // rather than being clamped to the end of a backward-only page.
        const newer = page.hasNewer ? await this.read({ after: position }) : null;
        if (newer) check(newer);
        const context = [...page.items, ...(newer?.items ?? [])];
        const ids = new Set(context.map((item) => item.id));
        const items = mergeItems(
          context,
          this.snapshot.items.filter((item) => ids.has(item.id)),
        );
        this.update({
          items,
          behind: null,
          hasEarlier: page.hasMore,
          hasNewer: !!(newer ?? page).hasNewer || (items.at(-1)?.position ?? -1) < this.newest,
        });
      } else {
        // Older daemons cannot reload forward pages: retain a contiguous tail.
        let items = this.snapshot.items;
        let hasEarlier = this.snapshot.hasEarlier;
        let first = items[0];
        while (hasEarlier && first && first.position > position) {
          const before = first.position;
          const page = await this.read({ before });
          check(page);
          if (!page.items[0] || page.items[0].position >= before)
            throw new Error("This message is no longer available.");
          items = mergeItems(page.items, items);
          hasEarlier = page.hasMore;
          first = items[0];
        }
        if (!items.some((item) => item.position === position))
          throw new Error("This message is no longer available.");
        this.update({ items: mergeItems(items, this.snapshot.items), hasEarlier });
      }
    } finally {
      if (generation === this.generation) this.update({ loading: null });
    }
  };
  load = async (direction: HistoryDirection, stillWanted?: () => boolean): Promise<void> => {
    const current = this.snapshot;
    if (direction === "newer" && current.behind !== null) {
      if (!current.loading) await this.recover(stillWanted);
      return;
    }
    if (direction !== "latest") {
      if (!current.ready || this.stale || !current.items.length) return;
      const earlier = direction === "earlier";
      if (earlier ? !current.hasEarlier : !this.bidirectional || !current.hasNewer) return;
      const opposite = earlier ? "newer" : "earlier";
      if (current.loading && current.loading !== opposite) return;
      const page = this.cache[direction].pop();
      if (page) {
        // A cached reversal can supersede an in-flight read at the other end immediately.
        // Restore only transcript rows so live plans and sub-agents stay current.
        this.generation++;
        const items = mergeItems(current.items, page.items);
        const more = page.more || (!earlier && (items.at(-1)?.position ?? -1) < this.newest);
        this.update({
          ...this.window(
            items,
            earlier ? more : current.hasEarlier,
            earlier ? current.hasNewer : more,
            opposite,
          ),
          loading: null,
          error: null,
        });
        return;
      }
      if (current.loading) return;
    }
    return this.fetch(direction, false, stillWanted);
  };
  /**
   * After a reconnect: fetch only what arrived while disconnected, keeping the reader's window
   * and scroll position. Older daemons cannot page forward, so they reload the latest page.
   */
  resume = async (): Promise<void> => {
    const current = this.snapshot;
    if (!current.ready || !current.items.length || this.stale) return this.load("latest");
    if (current.behind !== null) return this.recover();
    // A reader paged away from the tail keeps paging forward from where they are.
    if (this.bidirectional && current.hasNewer) return;
    // The daemon restamps a prompt from its `pending:` turn to the real one once the turn starts.
    // That changes the row in place, so if nothing was listening, read again from that row and
    // not only past the last one. Otherwise the prompt never matches its agent's turn.
    const open = current.items.find((item) => item.turnId?.startsWith("pending:"));
    return this.fetch(this.bidirectional ? "newer" : "latest", true, undefined, open?.position);
  };
  /**
   * Closes the hole a failed catch-up left. A prompt still on its `pending:` turn can sit above
   * the latest page in a window kept for its reader, so it is read again once the hole is closed,
   * even when the recovered rows did not fit and wait past the window's end.
   */
  private recover = async (stillWanted?: () => boolean): Promise<void> => {
    await this.fetch("latest", true, stillWanted);
    const { behind, error, items } = this.snapshot;
    // A page evicted just now can hold that prompt too, or repeat rows the reread evicts.
    if (behind === null) this.cache = { earlier: [], newer: [] };
    const open = items.find((item) => item.turnId?.startsWith("pending:"));
    if (!this.bidirectional || behind !== null || error || !open) return;
    return this.fetch("newer", true, undefined, open.position);
  };
  private fetch = async (
    direction: HistoryDirection,
    resuming = false,
    stillWanted?: () => boolean,
    from?: number,
    again = false,
  ): Promise<void> => {
    const current = this.snapshot;
    const generation = ++this.generation;
    const first = current.items[0],
      last = current.items.at(-1);
    const cursor: HistoryCursor =
      direction === "earlier" && first
        ? { before: first.position }
        : direction === "newer" && last
          ? { after: (from ?? last.position + 1) - 1 }
          : {};
    // What a failed catch-up missed is at the end, so that is where loading it or failing to shows.
    const shown = resuming && current.behind !== null ? "newer" : direction;
    this.update({ loading: shown, error: null });
    try {
      const page = await this.read(cursor);
      if (generation !== this.generation) return;
      const revision = page.agent.historyRevision ?? 0;
      if (revision < this.revision) {
        this.update({ loading: null });
        return;
      }
      if (revision !== this.revision && direction !== "latest") {
        this.invalidate(page.agent);
        return;
      }
      // The reader may have reversed direction during the round trip. Applying the page
      // now can evict what they just scrolled back to. A revision change above still wins.
      if (stillWanted && !stillWanted()) {
        this.update({ loading: null });
        return;
      }
      const reset = revision !== this.revision || this.stale;
      // Rows from before a revision this read is the first to report belong to the old history.
      const early =
        direction === "latest" && revision === this.revision ? [...this.early.values()] : [];
      if (direction === "latest") this.early.clear();
      this.revision = revision;
      this.stale = false;
      this.bidirectional = page.hasNewer !== undefined;
      if (reset) this.newest = -1;
      this.newest = Math.max(this.newest, page.items.at(-1)?.position ?? -1);
      const live = this.snapshot;
      const preserveReading = resuming && !this.following && !reset;
      // A backward-only daemon returns a whole tail. Keep the old pages only if the tail overlaps.
      const held = Math.min(live.behind ?? Infinity, live.items.at(-1)?.position ?? -1);
      const overlaps = (page.items[0]?.position ?? Infinity) <= held;
      // Filling in a failed catch-up adds to the window, as the catch-up would have.
      const keeps = resuming && !reset && (preserveReading || live.behind !== null);
      const replace = direction === "latest" && !(keeps && overlaps);
      if (replace) this.cache = { earlier: [], newer: [] };
      else if (direction === "latest") this.cache.newer = [];
      // Live rows past the page are newer than it, also when the page came back empty.
      const tail = page.items.at(-1)?.position ?? -1;
      const items = mergeItems(
        replace
          ? reset
            ? []
            : live.items.filter((item) => item.position >= (page.items[0]?.position ?? 0))
          : live.items,
        // The page's own rows may have changed since it was read, as a streamed reply does.
        mergeItems(
          page.items,
          early.filter(
            (item) => item.position > tail || page.items.some((row) => row.id === item.id),
          ),
        ),
      );
      const hasEarlier = direction === "earlier" || replace ? page.hasMore : live.hasEarlier;
      // A reread from an earlier row can fill its page before reaching the rows already held.
      // That says nothing about what follows them, so it is read next, from the last row.
      const short =
        from !== undefined &&
        (page.items.at(-1)?.position ?? Infinity) < (live.items.at(-1)?.position ?? -1);
      const hasNewer =
        direction === "earlier" || short
          ? live.hasNewer
          : !!page.hasNewer || (items.at(-1)?.position ?? -1) < this.newest;
      this.update({
        ...this.window(
          items,
          hasEarlier,
          hasNewer,
          direction === "earlier" || preserveReading ? "newer" : "earlier",
        ),
        turnStatus: mergeTurnStatus(
          reset ? [] : live.turnStatus,
          page.activePlan ? [...page.items, page.activePlan] : page.items,
        ),
        // A read says what runs now; rows already seen to finish stay until they are replaced.
        subAgents: page.liveSubAgents
          ? mergeItems(
              (reset ? [] : live.subAgents).filter((item) => item.status !== "running"),
              page.liveSubAgents,
            ).slice(-KEPT_SUB_AGENTS)
          : live.subAgents,
        ready: true,
        loading: null,
        error: null,
        ...(direction === "latest" ? { behind: null } : {}),
        reset: live.reset + (replace ? 1 : 0),
      });
      if (short) return await this.fetch(direction, resuming, stillWanted);
      // A new chat's first read can be answered before its first prompt and arrive after it.
      // Rows that streamed meanwhile were not kept, and an empty window has no row to page
      // forward from, so the read is repeated once now that the machine holds them.
      if (direction === "latest" && !items.length && this.newest >= 0 && !again)
        return await this.fetch(direction, resuming, stillWanted, undefined, true);
    } catch (cause) {
      if (generation === this.generation)
        this.update({
          loading: null,
          behind: resuming ? (current.behind ?? last?.position ?? null) : this.snapshot.behind,
          error:
            stillWanted && !stillWanted()
              ? null
              : {
                  direction: resuming ? "newer" : direction,
                  message: cause instanceof Error ? cause.message : "Could not load messages",
                },
        });
    }
  };
}
