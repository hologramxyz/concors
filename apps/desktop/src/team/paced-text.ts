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
 * pieces is shown almost as it arrives; a long one is written faster, so that nothing waits longer
 * than LONGEST. Only text added to the end is paced: text that changed in place (an edit) is simply
 * shown. Reduced motion shows everything at once.
 */
/** Milliseconds a character, at the slowest. */
export const SLOWEST = 4;
/** No backlog takes longer than this to be written. */
export const LONGEST = 3 * duration("slow");

/** Characters a millisecond for `waiting` characters not yet shown. */
export function paceOf(waiting: number) {
  return Math.max(1 / SLOWEST, waiting / LONGEST);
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
 * `text` as far as it has been written, and whether more is still to come. `fromStart` is for a
 * reply that arrives whole: it is written from its first word, where one already on the page (a
 * conversation's history) is shown as it is and only what it grows by is paced.
 */
export function usePacedText(text: string, fromStart = false) {
  const reduced = useReducedMotion();
  const [state, setState] = useState(() => ({
    text,
    count: fromStart ? opening(text) : text.length,
  }));
  let current = state;
  if (state.text !== text) {
    current = {
      text,
      count: text.startsWith(state.text) ? Math.min(state.count, text.length) : text.length,
    };
    setState(current);
  }
  const count = reduced ? text.length : current.count;
  const behind = count < text.length;
  const shown = useRef(count);
  useEffect(() => {
    shown.current = count;
  });
  useEffect(() => {
    if (!behind) return;
    let at = shown.current;
    let last = performance.now();
    const pace = paceOf(text.length - at);
    let request = requestAnimationFrame(function step(now) {
      at = Math.min(text.length, at + (now - last) * pace);
      last = now;
      const end = at >= text.length ? text.length : pacedEnd(text, Math.floor(at), shown.current);
      if (end !== shown.current) {
        shown.current = end;
        setState((was) => (was.text === text ? { text, count: end } : was));
      }
      if (end < text.length) request = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(request);
  }, [text, behind]);
  return { text: behind ? text.slice(0, count) : text, writing: behind };
}
