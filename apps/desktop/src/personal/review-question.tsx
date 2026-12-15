import { useState } from "react";
import type { AgentPending } from "@concors/protocol";
import { Button } from "@/components/ui/button";

type Question = AgentPending["questions"][number];

/** A single choice in the Needs you popup. Structured forms use the original chat input. */
export function ReviewQuestion({
  question,
  disabled,
  submit,
}: {
  question: Question;
  disabled: boolean;
  submit: (label: string) => void;
}) {
  const options = question.options ?? [];
  const [choice, choose] = useState<number | null>(null);
  const [other, setOther] = useState("");
  const answers =
    question.allowOther === false
      ? options
      : [...options, { label: "Something else", description: "" }];
  const value = choice === null ? "" : (options[choice]?.label ?? other.trim());
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (value && !disabled) submit(value);
      }}
    >
      <div role="radiogroup" aria-label={question.question} className="flex flex-col gap-2">
        {answers.map(({ label, description }, index) => {
          const selected = choice === index;
          const key = (
            <span
              aria-hidden
              className={`flex size-[18px] shrink-0 items-center justify-center rounded text-xs tabular-nums transition-colors ${selected ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}
            >
              {String.fromCharCode(65 + index)}
            </span>
          );
          if (selected && index === options.length)
            return (
              <div key={index} className="flex items-center gap-2 rounded-lg bg-muted p-2">
                {key}
                <input
                  data-choice-row
                  autoFocus
                  aria-label={`Other answer: ${question.question}`}
                  placeholder={label}
                  className="min-w-0 flex-1 bg-transparent text-ui outline-none placeholder:text-muted-foreground disabled:opacity-50"
                  value={other}
                  maxLength={16000}
                  disabled={disabled}
                  onChange={(event) => setOther(event.target.value)}
                />
              </div>
            );
          return (
            <button
              key={index}
              type="button"
              role="radio"
              aria-checked={selected}
              data-choice-row
              tabIndex={selected || (choice === null && index === 0) ? 0 : -1}
              disabled={disabled}
              className={`flex w-full min-w-0 items-start gap-2 rounded-lg p-2 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/25 disabled:pointer-events-none disabled:opacity-50 ${selected ? "bg-muted" : "hover:bg-muted/60"}`}
              onClick={() => choose(index)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && selected) {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }
              }}
            >
              {key}
              <span className="min-w-0 flex-1">
                <span className="block text-ui font-medium wrap-anywhere text-foreground">
                  {label}
                </span>
                {description && (
                  <span className="block text-xs wrap-anywhere text-muted-foreground">
                    {description}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
      <Button className="self-end" type="submit" disabled={disabled || !value}>
        Confirm
      </Button>
    </form>
  );
}
