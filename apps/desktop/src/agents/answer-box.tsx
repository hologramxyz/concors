import { fieldEdge } from "@/components/ui/field";
import { useRef, type ComponentProps } from "react";
import { SuggestionKey } from "./suggestion-key";
import { useTextareaAutosize } from "./use-textarea-autosize";

/**
 * The Needs you dialog's answer box: a field as every other (field.ts), with no resize handle. It
 * grows with its words as the composer does, from two lines to about six, then scrolls. With a
 * suggestion, its words are the placeholder and Tab follows them (`SuggestionKey`).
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
        className={`block max-h-38 min-h-16 w-full min-w-0 resize-none appearance-none overflow-y-auto rounded-ds-sm px-ds-3 py-ds-2 text-fg-primary outline-none placeholder:text-fg-tertiary ${fieldEdge} ${className ?? ""}`}
      />
      {hint && <SuggestionKey textarea={box} text={hint} id={hintId} />}
    </>
  );
}
