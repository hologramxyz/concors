import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { Kbd } from "@/components/ui/kbd";
import { syncBackdrop } from "./use-mention-backdrop";

/**
 * Lays `copy` over `input` with `key` after its words: no gap when the key starts a line, and the
 * box grown when the key needs a line it does not have.
 */
function layKey(input: HTMLTextAreaElement, copy: HTMLDivElement | null, key: HTMLElement | null) {
  if (!copy || !key) return;
  // Laid out without the box's grown height first, so it can shrink back.
  input.style.minHeight = "";
  syncBackdrop(input, copy);
  key.style.marginInlineStart = "";
  const style = getComputedStyle(copy);
  // On a line of its own, the key starts where the words do.
  if (
    key.offsetLeft - parseFloat(getComputedStyle(key).marginInlineStart) <=
    parseFloat(style.paddingLeft) + parseFloat(style.borderLeftWidth) + 1
  )
    key.style.marginInlineStart = "0px";
  if (copy.scrollHeight > copy.clientHeight + 1) {
    const borders = parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth);
    input.style.minHeight = `${copy.scrollHeight + borders}px`;
    syncBackdrop(input, copy);
  }
}

/** The box back to its own height. */
function unlay(input: HTMLTextAreaElement) {
  input.style.minHeight = "";
}

/**
 * The key that fills in a suggestion shown as an empty box's placeholder, right after its last
 * word: an invisible copy of the suggestion laid over the box, as a mention's backdrop is, with the
 * key after it on the same line, a small gap between. When that line has no room, the key starts
 * the next one, with no gap before it; when the key needs a line the box does not have, the box
 * grows to hold it. `id` names the key for the box's `aria-describedby`.
 */
export function SuggestionKey({
  textarea,
  text,
  id,
}: {
  textarea: RefObject<HTMLTextAreaElement | null>;
  text: string;
  id?: string | undefined;
}) {
  const copy = useRef<HTMLDivElement>(null);
  const key = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const input = textarea.current;
    if (!input) return;
    const lay = () => layKey(input, copy.current, key.current);
    lay();
    const resized = new ResizeObserver(lay);
    if (input.parentElement) resized.observe(input.parentElement);
    let live = true;
    void document.fonts?.ready.then(() => live && lay());
    return () => {
      live = false;
      resized.disconnect();
      unlay(input);
    };
  }, [textarea, text]);
  // The box scrolls only once there are words in it, when this is gone; kept in step anyway.
  useEffect(() => {
    const input = textarea.current;
    if (!input) return;
    const scrolled = () => {
      if (copy.current) copy.current.scrollTop = input.scrollTop;
    };
    input.addEventListener("scroll", scrolled, { passive: true });
    return () => input.removeEventListener("scroll", scrolled);
  }, [textarea]);
  return (
    <div
      ref={copy}
      aria-hidden="true"
      data-suggestion-copy=""
      className="pointer-events-none absolute overflow-hidden border-transparent whitespace-pre-wrap text-transparent select-none"
    >
      {text}
      <Kbd ref={key} id={id} data-suggestion-key="" className="ms-2.5 align-middle">
        Tab
      </Kbd>
    </div>
  );
}
