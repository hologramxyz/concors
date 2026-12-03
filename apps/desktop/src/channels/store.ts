import type {
  ApiClient,
  Channel,
  ChannelAlerts,
  DmCardInput,
  DmMessage,
} from "@concors/api-client";
import { mergeMessages } from "@/direct-messages/model";
import { mergeChannels, toggleReaction } from "./model";

/*
 * Channels as this app holds them (docs/channels.md): the ones the person is in, the public one
 * they are reading before joining, the messages of the channel on screen and the thread open
 * beside it. Like direct messages, the list is polled with a cursor that answers only what
 * changed; a channel whose version moved has its latest page (and its open thread) read again,
 * which is how replies, reactions and session cards move on.
 */

export type ChannelApi = Pick<
  ApiClient,
  | "listChannels"
  | "getChannel"
  | "createChannel"
  | "joinChannel"
  | "leaveChannel"
  | "inviteToChannel"
  | "listChannelMessages"
  | "postChannelMessage"
  | "getChannelThread"
  | "reactToChannelMessage"
  | "markChannelRead"
  | "setChannelAlerts"
>;

export interface ChannelLog {
  messages: DmMessage[];
  hasMore: boolean;
  loading: boolean;
  /** The channel version these messages were read at. */
  version: number;
}

export interface ChannelThreadState {
  parent: DmMessage | null;
  replies: DmMessage[];
  loading: boolean;
  error: string | null;
  version: number;
}

export interface ChannelSnapshot {
  loaded: boolean;
  /** The channels the person is in, by name. */
  channels: Channel[];
  /** Public channels opened without joining, as the server last described them. */
  reading: ReadonlyMap<string, Channel>;
  logs: ReadonlyMap<string, ChannelLog>;
  /** By the id of the message that started the thread. */
  threads: ReadonlyMap<string, ChannelThreadState>;
  error: string | null;
}

const FRONT_MS = 4000;
const BEHIND_MS = 20000;

export class ChannelStore {
  readonly #api: ChannelApi;
  readonly organizationId: string;
  readonly #me: { id: string; name: string };
  #cursor: number | undefined;
  #snapshot: ChannelSnapshot = {
    loaded: false,
    channels: [],
    reading: new Map(),
    logs: new Map(),
    threads: new Map(),
    error: null,
  };
  readonly #listeners = new Set<() => void>();
  #timer: ReturnType<typeof setTimeout> | undefined;
  #running = false;
  #polling: Promise<void> | null = null;
  /** Channels on screen, and the threads open beside them (thread id → channel id). */
  readonly #open = new Map<string, number>();
  readonly #openThreads = new Map<string, string>();

  constructor(api: ChannelApi, organizationId: string, me: { id: string; name: string }) {
    this.#api = api;
    this.organizationId = organizationId;
    this.#me = me;
  }

  subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };
  getSnapshot = () => this.#snapshot;

  #set(next: Partial<ChannelSnapshot>) {
    this.#snapshot = { ...this.#snapshot, ...next };
    for (const listener of this.#listeners) listener();
  }

  /** The channel as the reader sees it: theirs, or the public one they are reading. */
  channel(id: string): Channel | undefined {
    return this.#snapshot.channels.find((c) => c.id === id) ?? this.#snapshot.reading.get(id);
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
      const delta = await this.#api.listChannels(this.organizationId, this.#cursor);
      this.#cursor = delta.cursor;
      const channels = mergeChannels(this.#snapshot.channels, delta.channels, delta.removed);
      const reading = new Map(this.#snapshot.reading);
      for (const channel of channels) reading.delete(channel.id);
      this.#set({ loaded: true, channels, reading, error: null });
      // A public channel read without joining is not in the list: ask for it on its own.
      for (const id of this.#open.keys())
        if (!channels.some((c) => c.id === id)) void this.#refreshReading(id);
      this.#follow();
    } catch (cause) {
      this.#set({
        loaded: true,
        error: cause instanceof Error ? cause.message : "Could not load channels",
      });
    }
  }

  /** Re-reads what is on screen whose channel moved on. */
  #follow() {
    for (const id of this.#open.keys()) {
      const channel = this.channel(id);
      const log = this.#snapshot.logs.get(id);
      if (channel && (!log || log.version < channel.version))
        void this.#latest(id, channel.version);
    }
    for (const [threadId, channelId] of this.#openThreads) {
      const channel = this.channel(channelId);
      const thread = this.#snapshot.threads.get(threadId);
      if (channel && (!thread || thread.version < channel.version))
        void this.#readThread(channelId, threadId, channel.version);
    }
  }

  async #refreshReading(id: string) {
    try {
      const channel = await this.#api.getChannel(id);
      if (channel.joined && !this.#snapshot.channels.some((c) => c.id === id)) {
        this.#set({ channels: mergeChannels(this.#snapshot.channels, [channel], []) });
      } else if (!channel.joined) {
        const reading = new Map(this.#snapshot.reading);
        reading.set(id, channel);
        this.#set({ reading });
      }
      this.#follow();
    } catch {
      // Gone, or private to others: the page says so once the list has loaded.
    }
  }

  #log(id: string, next: Partial<ChannelLog>) {
    const logs = new Map(this.#snapshot.logs);
    const current = logs.get(id) ?? { messages: [], hasMore: false, loading: false, version: 0 };
    logs.set(id, { ...current, ...next });
    this.#set({ logs });
  }

  #thread(id: string, next: Partial<ChannelThreadState>) {
    const threads = new Map(this.#snapshot.threads);
    const current = threads.get(id) ?? {
      parent: null,
      replies: [],
      loading: false,
      error: null,
      version: 0,
    };
    threads.set(id, { ...current, ...next });
    this.#set({ threads });
  }

  async #latest(id: string, version: number) {
    const log = this.#snapshot.logs.get(id);
    if (!log) this.#log(id, { loading: true });
    try {
      const page = await this.#api.listChannelMessages(id);
      const current = this.#snapshot.logs.get(id);
      this.#log(id, {
        messages: mergeMessages(current?.messages ?? [], page.messages),
        hasMore: current?.messages.length ? current.hasMore : page.hasMore,
        loading: false,
        version: Math.max(version, current?.version ?? 0),
      });
    } catch {
      this.#log(id, { loading: false });
    }
  }

  async #readThread(channelId: string, threadId: string, version: number) {
    if (!this.#snapshot.threads.get(threadId)) this.#thread(threadId, { loading: true });
    try {
      const thread = await this.#api.getChannelThread(channelId, threadId);
      this.#thread(threadId, {
        parent: thread.parent,
        replies: mergeMessages(this.#snapshot.threads.get(threadId)?.replies ?? [], thread.replies),
        loading: false,
        error: null,
        version: Math.max(version, this.#snapshot.threads.get(threadId)?.version ?? 0),
      });
    } catch (cause) {
      this.#thread(threadId, {
        loading: false,
        error: cause instanceof Error ? cause.message : "Could not load the thread",
      });
    }
  }

  /** On screen: read its latest messages now, and as they come. */
  open(id: string): () => void {
    this.#open.set(id, (this.#open.get(id) ?? 0) + 1);
    const channel = this.channel(id);
    if (!channel) void this.#refreshReading(id);
    void this.#latest(id, channel?.version ?? 0);
    return () => {
      const count = (this.#open.get(id) ?? 1) - 1;
      if (count > 0) this.#open.set(id, count);
      else {
        this.#open.delete(id);
        const reading = new Map(this.#snapshot.reading);
        if (reading.delete(id)) this.#set({ reading });
      }
    };
  }

  /** A thread beside its channel: its replies now, and as they come. */
  openThread(channelId: string, threadId: string): () => void {
    this.#openThreads.set(threadId, channelId);
    void this.#readThread(channelId, threadId, this.channel(channelId)?.version ?? 0);
    return () => {
      if (this.#openThreads.get(threadId) === channelId) this.#openThreads.delete(threadId);
    };
  }

  async loadOlder(id: string) {
    const log = this.#snapshot.logs.get(id);
    const first = log?.messages[0];
    if (!log || !first || !log.hasMore || log.loading) return;
    this.#log(id, { loading: true });
    try {
      const page = await this.#api.listChannelMessages(id, { before: first.seq });
      this.#log(id, {
        messages: mergeMessages(this.#snapshot.logs.get(id)?.messages ?? [], page.messages),
        hasMore: page.hasMore,
        loading: false,
      });
    } catch {
      this.#log(id, { loading: false });
    }
  }

  /** Posts in the channel, or with `threadId` in that thread; on screen at once. */
  async send(
    id: string,
    input: { body: string; mentions?: string[]; cards?: DmCardInput[]; threadId?: string },
  ) {
    const message = await this.#api.postChannelMessage(id, input);
    if (input.threadId) {
      const thread = this.#snapshot.threads.get(input.threadId);
      this.#thread(input.threadId, { replies: mergeMessages(thread?.replies ?? [], [message]) });
      this.#replace(id, input.threadId, (parent) => ({
        ...parent,
        replyCount: parent.replyCount + 1,
        lastReplyAt: message.createdAt,
      }));
    } else
      this.#log(id, {
        messages: mergeMessages(this.#snapshot.logs.get(id)?.messages ?? [], [message]),
      });
    void this.poll();
    return message;
  }

  /** Changes one message wherever it shows: in the channel, as a thread's start, in a thread. */
  #replace(channelId: string, messageId: string, change: (message: DmMessage) => DmMessage) {
    const log = this.#snapshot.logs.get(channelId);
    if (log?.messages.some((m) => m.id === messageId))
      this.#log(channelId, {
        messages: log.messages.map((m) => (m.id === messageId ? change(m) : m)),
      });
    for (const [threadId, thread] of this.#snapshot.threads) {
      if (thread.parent?.id === messageId)
        this.#thread(threadId, { parent: change(thread.parent) });
      else if (thread.replies.some((m) => m.id === messageId))
        this.#thread(threadId, {
          replies: thread.replies.map((m) => (m.id === messageId ? change(m) : m)),
        });
    }
  }

  /** Adds or takes back one's reaction: at once on screen, then as the server answers. */
  async react(channelId: string, message: DmMessage, emoji: string) {
    const { reactions, on } = toggleReaction(message.reactions, emoji, this.#me);
    this.#replace(channelId, message.id, (m) => ({ ...m, reactions }));
    try {
      const answered = await this.#api.reactToChannelMessage(channelId, message.id, { emoji, on });
      this.#replace(channelId, message.id, (m) => ({ ...m, reactions: answered.reactions }));
    } catch {
      this.#replace(channelId, message.id, (m) => ({ ...m, reactions: message.reactions }));
    }
  }

  /** Marks read up to `seq`, at once on screen and then on the server. */
  async markRead(id: string, seq: number) {
    const channel = this.#snapshot.channels.find((c) => c.id === id);
    if (!channel || (channel.lastReadSeq >= seq && !channel.unread && !channel.mentions)) return;
    this.#set({
      channels: this.#snapshot.channels.map((c) =>
        c.id === id
          ? { ...c, unread: 0, mentions: 0, alert: null, lastReadSeq: Math.max(c.lastReadSeq, seq) }
          : c,
      ),
    });
    try {
      await this.#api.markChannelRead(id, seq);
    } catch {
      // The next poll shows it unread again.
    }
  }

  #add(channel: Channel) {
    const reading = new Map(this.#snapshot.reading);
    reading.delete(channel.id);
    this.#set({ channels: mergeChannels(this.#snapshot.channels, [channel], []), reading });
  }

  async create(input: Omit<Parameters<ChannelApi["createChannel"]>[0], "organizationId">) {
    const channel = await this.#api.createChannel({
      ...input,
      organizationId: this.organizationId,
    });
    this.#add(channel);
    return channel;
  }

  async join(id: string) {
    const channel = await this.#api.joinChannel(id);
    this.#add(channel);
    void this.#latest(id, channel.version);
    return channel;
  }

  async leave(id: string) {
    await this.#api.leaveChannel(id);
    this.#set({ channels: this.#snapshot.channels.filter((c) => c.id !== id) });
  }

  async invite(id: string, input: Parameters<ChannelApi["inviteToChannel"]>[1]) {
    const channel = await this.#api.inviteToChannel(id, input);
    this.#add(channel);
    return channel;
  }

  async setAlerts(id: string, alerts: ChannelAlerts) {
    const before = this.#snapshot.channels.find((c) => c.id === id);
    this.#set({
      channels: this.#snapshot.channels.map((c) => (c.id === id ? { ...c, alerts } : c)),
    });
    try {
      await this.#api.setChannelAlerts(id, alerts);
    } catch (cause) {
      if (before)
        this.#set({
          channels: this.#snapshot.channels.map((c) => (c.id === id ? before : c)),
        });
      throw cause;
    }
  }
}
