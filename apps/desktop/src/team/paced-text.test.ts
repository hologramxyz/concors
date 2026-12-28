import { describe, expect, it } from "vitest";
import { FASTEST, LONGEST, paceOf, pacedEnd, SLOWEST, startOf, HELD, stepOf } from "./paced-text";

describe("pacedEnd", () => {
  const text = "The shop on the corner opens at seven";
  it("stops after the last whole word that fits", () => {
    expect(text.slice(0, pacedEnd(text, 10))).toBe("The shop ");
    expect(text.slice(0, pacedEnd(text, 12, 9))).toBe("The shop on ");
  });
  it("shows everything once the count reaches the end", () => {
    expect(pacedEnd(text, text.length)).toBe(text.length);
    expect(pacedEnd(text, 999, 4)).toBe(text.length);
  });
  it("writes a run with no space in it by the character", () => {
    const url = "https://example.com/a/very/long/path";
    expect(pacedEnd(url + " and more text after it", 10)).toBe(10);
    const unspaced = "收到，这边正常。有什么要弄的直接发我就行。".repeat(3);
    expect(pacedEnd(unspaced, 5, 2)).toBe(5);
  });
  it("holds a word that does not fit yet", () => {
    expect(pacedEnd(text, 11, 9)).toBe(9);
    expect(pacedEnd(text, text.length - 1, text.length - 3)).toBe(text.length - 3);
  });
  it("never takes back what is shown", () => {
    expect(pacedEnd(text, 6, 9)).toBe(9);
  });
  it("does not split a character in two", () => {
    const emoji = "ab😀".repeat(20);
    expect(pacedEnd(emoji, 3)).toBe(4);
  });
});

describe("startOf", () => {
  const reply = "Reviewed the release notes and fixed three links.";
  it("shows history whole", () => {
    expect(startOf(reply, false)).toBe(reply.length);
  });
  it("starts a reply that arrives whole at its first word", () => {
    expect(reply.slice(0, startOf(reply, true))).toBe("Reviewed ");
  });
  it("carries on where the reply's last bubble was, even one that had finished", () => {
    expect(startOf(reply, true, "Reviewed the ")).toBe(13);
    expect(startOf(reply, true, reply)).toBe(reply.length);
    expect(startOf(reply, false, "Reviewed the ")).toBe(13);
  });
  it("does not carry on from different words", () => {
    expect(startOf(reply, false, "Checked the ")).toBe(reply.length);
  });
});

describe("paceOf", () => {
  it("writes a short piece at the slowest pace", () => {
    expect(paceOf(20)).toBe(1 / SLOWEST);
  });
  it("writes a longer one within the longest wait", () => {
    expect(400 / paceOf(400)).toBeCloseTo(LONGEST);
  });
  it("writes a long one no faster than a few words a frame", () => {
    expect(paceOf(3800)).toBe(FASTEST);
    expect(paceOf(3800) * 16).toBeLessThan(24);
  });
});

describe("stepOf", () => {
  it("is the time a frame took", () => {
    expect(stepOf(16)).toBe(16);
  });

  it("is no more than a short frame's for one that was held up", () => {
    expect(stepOf(3400)).toBe(HELD);
    expect(stepOf(3400) * paceOf(3770)).toBeLessThan(3770 / 2);
  });
});
