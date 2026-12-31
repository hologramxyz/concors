import { describe, expect, it } from "vitest";
import { Arrivals } from "./arrivals";

const at = (seconds: number) => new Date(Date.UTC(2026, 11, 23, 12, 0, seconds)).toISOString();
/** The conversation opened a moment before the first test message. */
const OPENED = Date.parse(at(0));
const message = (id: string, seconds: number, text = id, fromBot = false) => ({
  id,
  createdAt: at(seconds),
  text,
  fromBot,
});

describe("Arrivals", () => {
  it("lets what a conversation opened with sit still, and new messages arrive", () => {
    const arrivals = new Arrivals(OPENED);
    expect(arrivals.arrives(message("a", 1))).toBe(false);
    expect(arrivals.arrives(message("b", 2))).toBe(false);
    arrivals.open();
    expect(arrivals.arrives(message("c", 3, "Done.", true))).toBe(true);
  });

  it("decides once: a message never starts its arrival again", () => {
    const arrivals = new Arrivals(OPENED);
    arrivals.open();
    expect(arrivals.arrives(message("a", 1))).toBe(true);
    expect(arrivals.arrives(message("a", 1))).toBe(true);
    const opening = new Arrivals(OPENED);
    expect(opening.arrives(message("b", 1))).toBe(false);
    opening.open();
    expect(opening.arrives(message("b", 1))).toBe(false);
  });

  it("does not bring in an earlier page loaded above", () => {
    const arrivals = new Arrivals(OPENED);
    arrivals.arrives(message("latest", 50));
    arrivals.open();
    expect(arrivals.arrives(message("older", 10))).toBe(false);
  });

  it("does not bring in history that a refresh fetches after the conversation opened", () => {
    // Reopened from what was cached: a reply written ten minutes before it opened comes in later.
    const arrivals = new Arrivals(OPENED + 600_000);
    arrivals.open();
    expect(arrivals.arrives(message("while-away", 0, "Written while you were away.", true))).toBe(
      false,
    );
    // A few seconds' difference between the server's clock and this one still counts as new.
    expect(arrivals.arrives(message("new", 595, "Just now.", true))).toBe(true);
  });

  it("does not bring in a page of newer history loaded below", () => {
    const arrivals = new Arrivals(OPENED);
    arrivals.open();
    arrivals.follow(false);
    expect(arrivals.arrives(message("newer", 60))).toBe(false);
    arrivals.follow(true);
    expect(arrivals.arrives(message("live", 61))).toBe(true);
  });

  it("does not bring in your message again once it has sent", () => {
    const arrivals = new Arrivals(OPENED);
    arrivals.open();
    arrivals.shown("mine");
    expect(arrivals.arrives(message("mine", 5))).toBe(false);
  });

  it("lets your stored message carry on the arrival its sending bubble began", () => {
    const arrivals = new Arrivals(OPENED);
    arrivals.open();
    arrivals.shown("mine", 1000);
    expect(arrivals.resume("mine", 200, 1080)).toBe(80);
    // Decided once: a later render does not move it.
    expect(arrivals.resume("mine", 200, 1500)).toBe(80);
    arrivals.shown("later", 1000);
    expect(arrivals.resume("later", 200, 1300)).toBeNull();
    expect(arrivals.resume("never-sent", 200, 1300)).toBeNull();
  });

  it("says how long your message's entrance has left, for the row that answers it", () => {
    const arrivals = new Arrivals(OPENED);
    arrivals.open();
    arrivals.shown("mine", 1000);
    expect(arrivals.entranceLeft("mine", 200, 1000)).toBe(200);
    expect(arrivals.entranceLeft("mine", 200, 1150)).toBe(50);
    expect(arrivals.entranceLeft("mine", 200, 1400)).toBe(0);
    expect(arrivals.entranceLeft("history", 200, 1400)).toBeUndefined();
  });

  it("gives a reply that arrives whole the avatar of the row that waited for it", () => {
    const arrivals = new Arrivals(OPENED);
    arrivals.open();
    arrivals.waiting("prompt");
    expect(arrivals.arrives(message("whole", 5, "Done.", true))).toBe(true);
    expect(arrivals.replyTo("whole")).toBe("prompt");
    // Answered: the same row rendering once more does not wait again.
    arrivals.waiting("prompt");
    expect(arrivals.arrives(message("next", 6, "More.", true))).toBe(true);
    expect(arrivals.replyTo("next")).toBeUndefined();
  });

  it("continues a short stream’s entrance from the first chunk without replaying long ones", () => {
    const arrivals = new Arrivals(OPENED);
    arrivals.open();
    arrivals.streamed("prompt", "O", 100);
    arrivals.streamed("prompt", "OK", 115);
    expect(arrivals.arrives(message("short", 1, "OK", true))).toBe(false);
    expect(arrivals.resume("short", 200, 130)).toBe(30);
    expect(arrivals.resume("short", 200, 180)).toBe(30);
    arrivals.streamed("second", "More", 200);
    expect(arrivals.arrives(message("long", 2, "More details", true))).toBe(false);
    expect(arrivals.resume("long", 200, 500)).toBeNull();
  });

  it("has nothing to resume for words already there when the conversation opened", () => {
    const arrivals = new Arrivals(OPENED);
    arrivals.streamed("prompt", "Half a rep", 100);
    arrivals.open();
    arrivals.streamed("prompt", "Half a reply", 120);
    expect(arrivals.arrives(message("reply", 1, "Half a reply.", true))).toBe(false);
    expect(arrivals.resume("reply", 200, 150)).toBeNull();
  });

  it("knows a settled reply as the stream it replaces, and only that one", () => {
    const arrivals = new Arrivals(OPENED);
    arrivals.open();
    arrivals.streamed("prompt", "The project is on track");
    expect(arrivals.arrives(message("reply", 5, "The project is on track.", true))).toBe(false);
    expect(arrivals.replyTo("reply")).toBe("prompt");
    // Matched once: the next reply with the same opening is a new one.
    expect(arrivals.arrives(message("again", 6, "The project is on track.", true))).toBe(true);
    // Your own words are never a bot's stream.
    arrivals.streamed("prompt-2", "Hello");
    expect(arrivals.arrives(message("echo", 7, "Hello there"))).toBe(true);
  });

  it("knows a live row that worked before it said anything, until its reply is stored", () => {
    const arrivals = new Arrivals(OPENED);
    arrivals.open();
    expect(arrivals.waited("prompt")).toBe(false);
    arrivals.waiting("prompt");
    arrivals.streamed("prompt", "The whole reply, all at once.");
    expect(arrivals.waited("prompt")).toBe(true);
    arrivals.arrives(message("reply", 5, "The whole reply, all at once.", true));
    expect(arrivals.waited("prompt")).toBe(false);
  });
});
