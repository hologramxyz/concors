import type { ApiClient, DmCardInput, DmConversation, DmMessage } from "@concors/api-client";
import { mergeConversations, mergeMessages } from "./model";

/*
 * Direct messages as this app holds them: the team's conversations, and the messages of the ones
 * opened. The control plane has no push to clients, so the list is polled with a cursor that
 * answers only what changed (usually nothing): every 4 seconds while the window is in front, every
 * 20 behind it. A conversation whose version moved has its latest page read again, which is also
 * how its session cards move on.
 */

export type DmApi = Pick<
  ApiClient,
  | "listConversations"
  | "listMessages"
  | "postMessage"
  | "markConversationRead"
  | "startConversation"
  | "leaveConversation"
>;

export interface DmThread {
  messages: DmMessage[];
  hasMore: boolean;
  loading: boolean;
  /** The conversation version these messages were read at. */
  version: number;
}

export interface DmSnapshot {
  loaded: boolean;
  conversations: DmConversation[];
  threads: ReadonlyMap<string, DmThread>;
  error: string | null;
}

const FRONT_MS = 4000;
const BEHIND_MS = 20000;

export class DmStore {
  readonly #api: DmApi;
  readonly organizationId: string;
  #cursor: number | undefined;
  #snapshot: DmSnapshot = { loaded: false, conversations: [], threads: new Map(), error: null };
  readonly #listeners = new Set<() => void>();
  #timer: ReturnType<typeof setTimeout> | undefined;
  #running = false;
  #polling: Promise<void> | null = null;
  /** Conversations on screen: their new messages are read as they come. */
  readonly #open = new Set<string>();

  constructor(api: DmApi, organizationId: string) {
    this.#api = api;
    this.organizationId = organizationId;
  }

  subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };
  getSnapshot = () => this.#snapshot;

  #set(next: Partial<DmSnapshot>) {
    this.#snapshot = { ...this.#snapshot, ...next };
    for (const listener of this.#listeners) listener();
  }

  start() {
    if (this.#running) return;
    this.#running = true;
    const onVisible = () => {
      if (document.visibilityState === "visible") void this.poll();
    };
    document.addEventListener("visibilitychange", onVisible);
    const tick = async () => {
      await this.poll();
      if (!this.#running) return;
      this.#timer = setTimeout(
        () => void tick(),
        document.visibilityState === "visible" ? FRONT_MS : BEHIND_MS,
      );
    };
    void tick();
    this.stop = () => {
      this.#running = false;
      clearTimeout(this.#timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }
  stop: () => void = () => undefined;

  /** Reads what changed since the last poll; concurrent calls share one request. */
  poll(): Promise<void> {
    return (this.#polling ??= this.#poll().finally(() => {
      this.#polling = null;
    }));
  }

  async #poll() {
    try {
      const delta = await this.#api.listConversations(this.organizationId, this.#cursor);
      this.#cursor = delta.cursor;
      const conversations = mergeConversations(
        this.#snapshot.conversations,
        delta.conversations,
        delta.removed,
      );
      this.#set({ loaded: true, conversations, error: null });
      for (const id of this.#open) {
        const conversation = conversations.find((c) => c.id === id);
        const thread = this.#snapshot.threads.get(id);
        if (conversation && (!thread || thread.version < conversation.version))
          void this.#latest(id, conversation.version);
      }
    } catch (cause) {
      this.#set({
        loaded: true,
        error: cause instanceof Error ? cause.message : "Could not load messages",
      });
    }
  }

  #thread(id: string, next: Partial<DmThread>) {
    const threads = new Map(this.#snapshot.threads);
    const current = threads.get(id) ?? { messages: [], hasMore: false, loading: false, version: 0 };
    threads.set(id, { ...current, ...next });
    this.#set({ threads });
  }

  async #latest(id: string, version: number) {
    const thread = this.#snapshot.threads.get(id);
    if (!thread) this.#thread(id, { loading: true });
    try {
      const page = await this.#api.listMessages(id);
      const current = this.#snapshot.threads.get(id);
      this.#thread(id, {
        messages: mergeMessages(current?.messages ?? [], page.messages),
        // Only the first read says whether there is more before it.
        hasMore: current?.messages.length ? current.hasMore : page.hasMore,
        loading: false,
        version: Math.max(version, current?.version ?? 0),
      });
    } catch {
      this.#thread(id, { loading: false });
    }
  }

  /** On screen: read its latest messages now, and as they come. */
  open(id: string): () => void {
    this.#open.add(id);
    const conversation = this.#snapshot.conversations.find((c) => c.id === id);
    void this.#latest(id, conversation?.version ?? 0);
    return () => this.#open.delete(id);
  }

  async loadOlder(id: string) {
    const thread = this.#snapshot.threads.get(id);
    const first = thread?.messages[0];
    if (!thread || !first || !thread.hasMore || thread.loading) return;
    this.#thread(id, { loading: true });
    try {
      const page = await this.#api.listMessages(id, { before: first.seq });
      this.#thread(id, {
        messages: mergeMessages(this.#snapshot.threads.get(id)?.messages ?? [], page.messages),
        hasMore: page.hasMore,
        loading: false,
      });
    } catch {
      this.#thread(id, { loading: false });
    }
  }

  async send(id: string, input: { body: string; mentions?: string[]; cards?: DmCardInput[] }) {
    const message = await this.#api.postMessage(id, input);
    this.#thread(id, {
      messages: mergeMessages(this.#snapshot.threads.get(id)?.messages ?? [], [message]),
    });
    void this.poll();
    return message;
  }

  /** Marks read up to `seq`, at once on screen and then on the server. */
  async markRead(id: string, seq: number) {
    const conversation = this.#snapshot.conversations.find((c) => c.id === id);
    if (!conversation || (conversation.lastReadSeq >= seq && !conversation.unread)) return;
    this.#set({
      conversations: this.#snapshot.conversations.map((c) =>
        c.id === id ? { ...c, unread: 0, lastReadSeq: Math.max(c.lastReadSeq, seq) } : c,
      ),
    });
    try {
      await this.#api.markConversationRead(id, seq);
    } catch {
      // The next poll shows it unread again.
    }
  }

  async startConversation(input: Parameters<DmApi["startConversation"]>[0]) {
    const conversation = await this.#api.startConversation(input);
    this.#set({
      conversations: mergeConversations(this.#snapshot.conversations, [conversation], []),
    });
    return conversation;
  }

  async leave(id: string) {
    await this.#api.leaveConversation(id);
    this.#set({
      conversations: this.#snapshot.conversations.filter((c) => c.id !== id),
    });
  }
}
