import { useRef, useState } from "react";
import { cn } from "cn";
import { useReducedMotion } from "./bot-character-support";

/**
 * What sits beside a working bot's avatar before it has said anything: three dots that pulse one
 * after another, and what it is doing, but only when the turn already says so (a personal bot's
 * running tool). Team replies stream only their text, so there it is the dots alone. It invents no
 * status of its own: no "Thinking…" filler.
 *
 * The words are decoration for sighted readers. The row's own accessible name (`workingLabel` in working-label.ts)
 * carries them, so a screen reader hears them when it reaches the row, not on every change.
 */
export function WorkingStatus({
  label,
  className,
}: {
  label?: string | undefined;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      data-working-status=""
      className={cn("flex min-w-0 items-center gap-ds-2 text-xs text-fg-secondary", className)}
    >
      <WorkingDots />
      <StatusWords text={label} />
    </span>
  );
}

/** The three dots of `.team-typing` (styles.css), the same as someone typing. */
export function WorkingDots() {
  return (
    <span data-working-dots="" className="team-typing flex h-ds-6 shrink-0 items-center gap-1">
      <span />
      <span />
      <span />
    </span>
  );
}

/**
 * The words cross-fade when they change: the new ones fade in over the old as those fade out, in
 * the same place. Reduced motion swaps them at once.
 */
function StatusWords({ text }: { text: string | undefined }) {
  const reduced = useReducedMotion();
  const [words, setWords] = useState(text);
  const [leaving, setLeaving] = useState<{ text: string; key: number }[]>([]);
  const count = useRef(0);
  if (text !== words) {
    if (words && !reduced) setLeaving((rows) => [...rows, { text: words, key: ++count.current }]);
    setWords(text);
  }
  if (!words && !leaving.length) return null;
  return (
    // One cell: the words leaving and arriving sit on top of each other.
    <span className="agent-shimmer grid min-w-0 *:col-start-1 *:row-start-1">
      {leaving.map((row) => (
        <span
          key={row.key}
          data-status-leaving=""
          className="animate-out truncate duration-(--ds-motion-duration-quick-out) ease-ds-in fade-out-0 fill-mode-forwards"
          onAnimationEnd={() => setLeaving((rows) => rows.filter((r) => r.key !== row.key))}
        >
          {row.text}
        </span>
      ))}
      {words && (
        <span
          key={words}
          data-status-words=""
          title={words}
          className="truncate motion-safe:animate-in motion-safe:duration-(--ds-motion-duration-quick) motion-safe:ease-ds-out motion-safe:fade-in-0"
        >
          {words}
        </span>
      )}
    </span>
  );
}
