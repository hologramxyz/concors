import type { AgentInfo } from "@concors/protocol";

/*
 * Tells the person's phone about chats on this computer. A cloud or connected machine reports its
 * own chats to the control plane (packages/daemon/src/managed/attention.ts), but this computer's
 * daemon has no machine credential, so the signed-in desktop app reports for it. Only the kind of
 * event leaves the computer, and the phone cannot open the chat: the notification says to come
 * and look.
 *
 * It is sent when Concors is not the window in front, since a person looking at it already has
 * its sound and its sidebar. A request still unanswered and unseen ten minutes later is reported
 * once more as a reminder, wherever the window is.
 */

export const REMIND_MS = 10 * 60_000;

export interface PhoneReport {
  eventId: string;
  kind: "done" | "needs_input";
  reminder?: true;
}

export interface PhoneSink {
  /** Whether the person is not looking at Concors on this computer. */
  away: () => boolean;
  /** One window per attention reports it, as with desktop notices. */
  claim: (id: string) => Promise<boolean>;
  report: (report: PhoneReport) => Promise<unknown>;
  eventId?: () => string;
  remindMs?: number;
}

export class PhoneAttention {
  readonly #sink: PhoneSink;
  readonly #known = new Map<string, AgentInfo["attention"]>();
  readonly #reminders = new Map<string, ReturnType<typeof setTimeout>>();
  #disposed = false;
  constructor(sink: PhoneSink) {
    this.#sink = sink;
  }
  observe(agent: AgentInfo, live: boolean): void {
    if (this.#disposed) return;
    // As on the desktop: Supervisor and a private bot's history are not announced.
    const attention = agent.supervisor || agent.privateBotHistory ? null : agent.attention;
    const previous = this.#known.get(agent.id);
    this.#known.set(agent.id, attention);
    if (!attention || attention.seen || previous?.id !== attention.id) this.#forget(agent.id);
    // The first snapshot after connecting holds old events; only what happens now is sent.
    if (!live || !attention || attention.seen || previous?.id === attention.id) return;
    if (this.#sink.away()) this.#send(attention.id, { kind: attention.kind });
    if (attention.kind !== "needs_input") return;
    this.#reminders.set(
      agent.id,
      setTimeout(() => {
        this.#reminders.delete(agent.id);
        const current = this.#known.get(agent.id);
        if (current?.id === attention.id && !current.seen)
          this.#send(`${attention.id}:reminder`, { kind: "needs_input", reminder: true });
      }, this.#sink.remindMs ?? REMIND_MS),
    );
  }
  /** Drops chats missing from a full list: a deleted chat is announced no other way. */
  retain(ids: ReadonlySet<string>): void {
    for (const id of [...this.#known.keys()]) {
      if (ids.has(id)) continue;
      this.#forget(id);
      this.#known.delete(id);
    }
  }
  /** Stops reminders while disconnected: what the chats are doing is no longer known. */
  suspend(): void {
    for (const id of [...this.#reminders.keys()]) this.#forget(id);
  }
  dispose(): void {
    this.suspend();
    this.#disposed = true;
  }
  #forget(id: string) {
    clearTimeout(this.#reminders.get(id));
    this.#reminders.delete(id);
  }
  #send(claim: string, report: Omit<PhoneReport, "eventId">) {
    void this.#sink
      .claim(`phone:${claim}`)
      .then((claimed) => {
        if (!claimed || this.#disposed) return;
        const eventId = (this.#sink.eventId ?? (() => crypto.randomUUID()))();
        return this.#sink.report({ eventId, ...report });
      })
      // Signed out, offline, or a server without this: the desktop's own notice still showed.
      .catch(() => undefined);
  }
}
