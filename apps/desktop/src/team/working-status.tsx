import { useRef, useState } from "react";
import { cn } from "cn";
import { useReducedMotion } from "./bot-character-support";
import type { WorkingLoaderKind } from "./working-face";

/**
 * What sits beside a working bot's avatar before it has said anything: three dots that pulse one
 * after another, and what it is doing, but only when the turn already says so (a personal bot's
 * running tool). Team replies stream only their text, so there it is the dots alone. It invents no
 * status of its own: no "Thinking…" filler.
 *
 * A personal bot's loader says what kind of thing it does (working-face.ts): the dots pulse while it
 * thinks or plans, sweep while it reads, orbit while it searches, leapfrog while it edits or runs a
 * command, and hold still while it waits for you. Each is the same three round dots, only moving
 * differently.
 *
 * The words are decoration for sighted readers. The row's own accessible name (`workingLabel` in
 * working-label.ts) carries them, so a screen reader hears them when it reaches the row, not on
 * every change.
 */
export function WorkingStatus({
  label,
  loader,
  wordless = false,
  quiet = false,
  className,
}: {
  label?: string | undefined;
  loader?: WorkingLoaderKind | undefined;
  /** The dots alone, the words gone at once: the reply's own words are taking their place. */
  wordless?: boolean;
  /** Nothing is under way (a connected bot's answer never came): the words alone, no dots. */
  quiet?: boolean | undefined;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      data-working-status=""
      className={cn("flex min-w-0 items-center gap-ds-2 text-xs text-fg-secondary", className)}
    >
      {!quiet && <StatusLoader kind={loader ?? "pulse"} />}
      {!wordless && <StatusWords text={label} />}
    </span>
  );
}

/** The three dots of `.team-typing` (styles.css), the same as someone typing. */
export function WorkingDots() {
  return <WorkingLoader kind="pulse" />;
}

/**
 * The three round dots of `.team-typing`, moving as `kind` says (styles.css: `.working-sweep`,
 * `.working-orbit`, `.working-leapfrog`, `.working-still`). Every kind keeps the dots' box, so one
 * can take another's place with nothing beside it moving. Reduced motion: each holds a still pose.
 */
export function WorkingLoader({ kind }: { kind: WorkingLoaderKind }) {
  return (
    <span
      data-working-dots=""
      data-loader={kind}
      className={cn(
        "team-typing flex h-ds-6 shrink-0 items-center gap-1",
        kind !== "pulse" && "working-" + kind,
      )}
    >
      <span />
      <span />
      <span />
    </span>
  );
}

/** A change of loader cross-fades in the dots' own box: the dots are never words to read twice. */
function StatusLoader({ kind }: { kind: WorkingLoaderKind }) {
  const reduced = useReducedMotion();
  const [shown, setShown] = useState(kind);
  const [leaving, setLeaving] = useState<{ kind: WorkingLoaderKind; key: number }[]>([]);
  const count = useRef(0);
  if (kind !== shown) {
    if (!reduced) setLeaving((rows) => [...rows, { kind: shown, key: ++count.current }]);
    setShown(kind);
  }
  return (
    <span className="grid shrink-0 *:col-start-1 *:row-start-1">
      {leaving.map((row) => (
        <span
          key={row.key}
          data-loader-leaving=""
          className="animate-out duration-(--ds-motion-duration-quick-out) ease-ds-in fade-out-0 fill-mode-forwards"
          onAnimationEnd={(event) => {
            if (event.target === event.currentTarget)
              setLeaving((rows) => rows.filter((r) => r.key !== row.key));
          }}
        >
          <WorkingLoader kind={row.kind} />
        </span>
      ))}
      <span
        key={shown}
        className={cn(
          leaving.length &&
            "motion-safe:animate-in motion-safe:duration-(--ds-motion-duration-quick) motion-safe:ease-ds-out motion-safe:fade-in-0",
        )}
      >
        <WorkingLoader kind={shown} />
      </span>
    </span>
  );
}

/**
 * The words change in turn, never on top of each other: the old ones fade out where they are, then
 * the new ones fade in in the same place, so no frame shows two sets of words. A change that comes
 * while the old words are leaving waits for them, and the latest words are the ones that arrive.
 * They keep to one line, cut short with an ellipsis in a narrow chat. Reduced motion swaps them at
 * once.
 */
function StatusWords({ text }: { text: string | undefined }) {
  const reduced = useReducedMotion();
  const [shown, setShown] = useState(text);
  const [leaving, setLeaving] = useState(false);
  if (text !== shown && !leaving) {
    if (shown && !reduced) setLeaving(true);
    else setShown(text);
  }
  if (!shown) return null;
  return (
    <span className="agent-shimmer grid min-w-0 grid-cols-1">
      <span
        key={shown}
        {...(leaving ? { "data-status-leaving": "" } : { "data-status-words": "" })}
        title={shown}
        className={cn(
          "truncate",
          leaving
            ? "animate-out ease-ds-in animation-duration-(--ds-motion-duration-quick-out) fade-out-0 fill-mode-forwards"
            : "motion-safe:animate-in motion-safe:ease-ds-out motion-safe:animation-duration-(--ds-motion-duration-quick) motion-safe:fade-in-0",
        )}
        onAnimationEnd={(event) => {
          if (!leaving || event.target !== event.currentTarget) return;
          setLeaving(false);
          setShown(text);
        }}
      >
        {shown}
      </span>
    </span>
  );
}
