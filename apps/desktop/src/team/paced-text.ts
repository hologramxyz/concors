import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "./bot-character-support";
import { duration } from "@/lib/motion";

/**
 * A reply is written out at a steady pace however it comes. A harness that hands over a whole
 * paragraph at once, or a few large pieces, would otherwise drop it on the page in one frame, where
 * one that streams word by word reads as being written. Here both look the same: what has arrived
 * and is not yet shown is written a few characters a frame, whole words at a time, and each run
 * fades in as any streamed text does (useFreshText).
 *
 * The pace is set by what is waiting. A short piece is written at SLOWEST, so a stream of small
 * pieces is shown almost as it arrives; a longer one is written faster, to be done within LONGEST,
 * but never faster than FASTEST: a frame then adds a few words, not a screen of them, so a long
 * reply is still seen being written and takes as long as it is. Only text added to the end is paced: text that changed in place (an edit) is simply
 * shown. Reduced motion shows everything at once.
 */
/** Milliseconds a character, at the slowest. */
export const SLOWEST = 4;
/** A backlog is written within this, unless FASTEST makes it longer. */
export const LONGEST = 3 * duration("slow");
/** Characters a millisecond, at the fastest: a few words a frame. */
export const FASTEST = 1;

/** Characters a millisecond for `waiting` characters not yet shown. */
export function paceOf(waiting: number) {
  return Math.min(FASTEST, Math.max(1 / SLOWEST, waiting / LONGEST));
}

/**
 * Where to cut `text` to show about `count` characters when `shown` already are: after the last
 * whole word that fits, so no word is seen half written. A word that does not fit yet waits for a
 * later frame. A run with no space within LONGEST_WORD characters (a URL, text in a script that
 * does not space its words) is written by the character instead. Never between the two halves of
 * one character.
 */
const LONGEST_WORD = 24;
export function pacedEnd(text: string, count: number, shown = 0) {
  if (count >= text.length) return text.length;
  if (count <= shown) return shown;
  let end = count;
  let at = count;
  while (at > shown && !/\s/.test(text[at - 1] ?? "")) at--;
  if (at > shown) end = at;
  else {
    const rest = text.slice(count, shown + LONGEST_WORD);
    if (/\s/.test(rest) || shown + LONGEST_WORD >= text.length) return shown;
  }
  const last = text.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end += 1;
  return Math.min(end, text.length);
}

/** How much of a reply that arrives whole is there at once: its first word. */
function opening(text: string) {
  const word = /^\s*\S+\s*/.exec(text)?.[0].length ?? 0;
  return pacedEnd(text, Math.min(word, LONGEST_WORD));
}

/**
 * How far each reply has been written, by `id`. A reply's bubble is drawn in one place while its
 * turn runs and in another once it is stored, and either can be mounted again on the way, so each
 * carries on where the last was instead of starting again or showing the rest at once. Only the
 * latest replies are kept: an older one is history, which is shown whole anyway.
 */
const written = new Map<string, string>();
const KEPT = 32;
function keep(id: string, shown: string) {
  written.delete(id);
  written.set(id, shown);
  if (written.size > KEPT) for (const oldest of written.keys()) return written.delete(oldest);
}

/**
 * How much of `text` a bubble shows when it is first drawn: as much as the bubble it carries on
 * from had written (`before`), else its first word when it is written `fromStart`, else all of it.
 */
export function startOf(text: string, fromStart: boolean, before?: string) {
  if (before !== undefined && text.startsWith(before)) return before.length;
  return fromStart ? opening(text) : text.length;
}

/**
 * How much time a frame writes words for, given how long it took to come. A frame that was held up
 * (a busy device, a tab in the background) counts as a short one, so the reply carries on from
 * where it was instead of landing whole when the frame finally comes.
 */
export const HELD = duration("base");

export function stepOf(elapsed: number) {
  return Math.min(Math.max(0, elapsed), HELD);
}

/**
 * `text` as far as it has been written, and whether more is still to come. `fromStart` is for a
 * reply that arrives whole: it is written from its first word, where one already on the page (a
 * conversation's history) is shown as it is and only what it grows by is paced. `id` names the
 * reply, for one whose bubble is drawn again elsewhere: it carries on from where that one was.
 */
export function usePacedText(text: string, fromStart = false, id?: string) {
  const reduced = useReducedMotion();
  const [state, setState] = useState(() => ({
    text,
    count: startOf(text, fromStart, id === undefined ? undefined : written.get(id)),
  }));
  let current = state;
  if (state.text !== text) {
    current = {
      text,
      count: !text.startsWith(state.text)
        ? text.length
        : // Its first words, where there were none: they are there at once, as fromStart's are.
          state.text
          ? Math.min(state.count, text.length)
          : opening(text),
    };
    setState(current);
  }
  const count = reduced ? text.length : current.count;
  const behind = count < text.length;
  const shown = useRef(count);
  useEffect(() => {
    shown.current = count;
    if (id !== undefined) keep(id, text.slice(0, count));
  });
  useEffect(() => {
    if (!behind) return;
    let at = shown.current;
    let last = performance.now();
    const pace = paceOf(text.length - at);
    let request = requestAnimationFrame(function step(now) {
      at = Math.min(text.length, at + stepOf(now - last) * pace);
      last = now;
      const end = at >= text.length ? text.length : pacedEnd(text, Math.floor(at), shown.current);
      if (end !== shown.current) {
        shown.current = end;
        // Kept here as well as when it is drawn: a bubble that takes over before this frame is
        // drawn (the stored reply's, from the live one) carries on from here, not from the last
        // frame that was.
        if (id !== undefined) keep(id, text.slice(0, end));
        setState((was) => (was.text === text ? { text, count: end } : was));
      }
      if (end < text.length) request = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(request);
  }, [text, behind, id]);
  return { text: behind ? text.slice(0, count) : text, writing: behind };
}
