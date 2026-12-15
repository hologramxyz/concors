import { useRef, type ComponentProps } from "react";
import { SuggestionKey } from "./suggestion-key";
import { useTextareaAutosize } from "./use-textarea-autosize";

/**
 * The Needs you dialog's answer box: the composer's field, its radius, border and fill, with no
 * resize handle. It grows with its words as the composer does, from two lines to about six, then
 * scrolls. A click or typing leaves its look as it is; reached with Tab, its edge takes the
 * keyboard-focus colour. With a suggestion, its words are the placeholder and Tab follows them (`SuggestionKey`).
 */
export function AnswerBox({
  value,
  hint,
  hintId,
  className,
  ...props
}: Omit<ComponentProps<"textarea">, "value"> & {
  value: string;
  hint?: string | undefined;
  hintId: string;
}) {
  const box = useRef<HTMLTextAreaElement>(null);
  useTextareaAutosize(box, value, true, false);
  return (
    <>
      <textarea
        {...props}
        ref={box}
        value={value}
        data-answer-box=""
        data-suggestion={hint}
        aria-describedby={hint ? hintId : undefined}
        className={`block max-h-38 min-h-16 w-full min-w-0 resize-none appearance-none overflow-y-auto rounded-2xl border bg-background px-3 py-2 outline-none placeholder:text-muted-foreground disabled:opacity-50 data-tab-focus:border-ring ${className ?? ""}`}
      />
      {hint && <SuggestionKey textarea={box} text={hint} id={hintId} />}
    </>
  );
}
