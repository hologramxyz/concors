import { createContext, useEffect, useState } from "react";

/**
 * Which messages of a bubble chat arrive with the short fade and rise (BubbleRow), decided once per
 * message, the first time it is drawn, and never changed after, so a row never starts its arrival
 * again on a later render. A message arrives when it is new at the foot of a conversation already on
 * screen. These do not:
 *
 * - what the conversation opened with, all at once, and anything written before it opened that
 *   comes in after (a refresh of a conversation reopened from what was cached);
 * - an earlier page, loaded above (older than anything already drawn);
 * - one already on screen in another form: your own message while it was sending (the same id),
 *   or a reply that was streaming (its text began as the stream's did).
 *
 * The decision needs no page (`Arrivals`), so it is tested on its own; `useArrivals` keeps one for
 * each conversation.
 */
/** How much of a stream's text a reply must begin with to be that stream, settled. */
const STREAM_PREFIX = 80;

export interface ArrivingMessage {
  id: string;
  createdAt: string;
  text: string;
  fromBot: boolean;
}

/**
 * How far a message's time (the server's clock) may be before the conversation opened (this
 * device's clock) and still count as new: the two clocks are seldom exactly the same.
 */
const CLOCK_SKEW = 10_000;

export class Arrivals {
  /** When the conversation opened, on this device's clock. */
  #opened: number;
  /** Set once the conversation has drawn what it opened with. */
  #ready = false;
  /** Whether the reader is at the live end, not paging through newer history. */
  #live = true;
  #decided = new Map<string, boolean>();
  /** The newest message drawn so far. */
  #newest = "";
  /** Ids already on screen as something else (a sending bubble), and since when. */
  #shown = new Map<string, number>();
  /** How far into its arrival each of those was when it was stored, decided once. */
  #resumed = new Map<string, number | null>();
  /** What each live stream showed last, by the message it answers. */
  #streamed = new Map<string, { text: string; since: number }>();
  /** Which stream each settled reply was, by the reply's id. */
  #replies = new Map<string, string>();
  /** Messages a bot is answering now, in the order asked, with nothing said yet. */
  #waiting = new Set<string>();
  /** Messages whose answer has been seen, so a late render does not wait on them again. */
  #answered = new Set<string>();

  constructor(opened = Date.now()) {
    this.#opened = opened;
  }

  /** What the conversation opened with has been drawn: from now on, new messages arrive. */
  open() {
    this.#ready = true;
  }

  /** Whether the conversation has drawn what it opened with, so what appears now is new. */
  get opened() {
    return this.#ready;
  }

  /**
   * Whether what is drawn now is the live end. A page of newer history loaded below is not news,
   * so nothing in it arrives.
   */
  follow(live: boolean) {
    this.#live = live;
  }

  /** `id` is already on screen as something else, such as your message while it sends. */
  shown(id: string, now = performance.now()) {
    if (!this.#shown.has(id)) this.#shown.set(id, now);
  }

  /**
   * How long (ms) the entrance of the bubble shown as `id` (sending or streaming) still has to
   * run, so what answers it can arrive after it; undefined when it was never shown here (a
   * conversation opened while its bot works).
   */
  entranceLeft(id: string, length: number, now = performance.now()) {
    const since = this.#shown.get(id);
    return since === undefined ? undefined : Math.max(0, length - (now - since));
  }

  /**
   * How far (ms) into its arrival the bubble shown as `id` had got, when the message stored under
   * that id replaces it while the arrival (`length` ms) is still under way: the stored row carries
   * on from there rather than starting again or cutting it short. Null once it had finished.
   */
  resume(id: string, length: number, now = performance.now()) {
    const known = this.#resumed.get(id);
    if (known !== undefined) return known;
    const since = this.#shown.get(id);
    const into = since === undefined || now - since >= length ? null : now - since;
    this.#resumed.set(id, into);
    return into;
  }

  /** The live stream answering message `prompt` shows `text`. */
  streamed(prompt: string, text: string, now = performance.now()) {
    // Words already there when the conversation opened never arrived, so there is nothing to resume.
    const since = this.#streamed.get(prompt)?.since ?? (this.#ready ? now : -Infinity);
    this.#streamed.set(prompt, { text, since });
  }

  /** A bot is answering message `prompt` (its live row is on screen). */
  waiting(prompt: string) {
    if (!this.#answered.has(prompt)) this.#waiting.add(prompt);
  }

  /**
   * Whether the live row answering `prompt` was seen working here before it said anything: what
   * it then says is new, however much of it comes at once.
   */
  waited(prompt: string) {
    return this.#waiting.has(prompt);
  }

  /** The message a settled reply answered, when it was seen streaming. */
  replyTo(id: string) {
    return this.#replies.get(id);
  }

  /** Whether `message` arrives with the fade and rise, decided the first time it is asked. */
  arrives(message: ArrivingMessage) {
    const known = this.#decided.get(message.id);
    if (known !== undefined) return known;
    const at = Date.parse(message.createdAt);
    let arriving = this.#ready && this.#live && !this.#shown.has(message.id);
    if (arriving && this.#newest && at < Date.parse(this.#newest)) arriving = false;
    // Written before the conversation opened: history, whenever it is fetched.
    if (arriving && at < this.#opened - CLOCK_SKEW) arriving = false;
    if (arriving && message.fromBot) {
      for (const [prompt, { text, since }] of this.#streamed) {
        const start = text.trim().slice(0, STREAM_PREFIX);
        if (start && message.text.trim().startsWith(start)) {
          // A one-frame stream can settle before the live bubble has faded in. Carry
          // its elapsed time into the stored row, just as for an outgoing message.
          this.shown(message.id, since);
          this.#streamed.delete(prompt);
          this.#waiting.delete(prompt);
          this.#answered.add(prompt);
          this.#replies.set(message.id, prompt);
          arriving = false;
          break;
        }
      }
    }
    // A reply that arrives whole, with nothing streamed: it is still the answer the live row was
    // waiting on, so it keeps that row's avatar (it does arrive, having never been on screen).
    const waited = message.fromBot && !this.#replies.has(message.id) && this.#ready;
    const [prompt] = waited ? this.#waiting : [];
    if (prompt) {
      this.#waiting.delete(prompt);
      this.#answered.add(prompt);
      this.#streamed.delete(prompt);
      this.#replies.set(message.id, prompt);
    }
    this.#decided.set(message.id, arriving);
    if (!this.#newest || at > Date.parse(this.#newest)) this.#newest = message.createdAt;
    return arriving;
  }
}

/**
 * The arrivals of one conversation (`key`), started again when it changes. `opened` is whether what
 * it opened with is here to draw: everything drawn up to the first commit after that is its opening.
 */
export function useArrivals(key: string, opened: boolean) {
  const [held, setHeld] = useState(() => ({ key, arrivals: new Arrivals() }));
  let current = held;
  if (held.key !== key) {
    current = { key, arrivals: new Arrivals() };
    setHeld(current);
  }
  const { arrivals } = current;
  useEffect(() => {
    if (opened) arrivals.open();
  });
  return arrivals;
}

/** A personal bot's conversation (agents/chat.tsx) hands its arrivals to its bubbles. */
export const ArrivalsContext = createContext<Arrivals | null>(null);
