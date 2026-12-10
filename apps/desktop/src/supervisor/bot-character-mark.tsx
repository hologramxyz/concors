import { useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { cn } from "cn";
import {
  SupervisorCharacter,
  type CharacterState,
  type MaterialStatus,
} from "@concors/supervisor-character";
import { useReducedMotion } from "./reduced-motion";
import { supervisorLook } from "./bot-look";
import { canDrawCharacter } from "./bot-turn-state";
import { useSupervisorAppearance } from "./supervisor-identity";

/** The smallest the Supervisor's character is drawn: under it, its flat avatar. */
const SUPERVISOR_MIN = 16;

/**
 * The Supervisor as a picture wherever it appears: its character, from its saved look or the
 * package's default (`supervisorLook`), at 16px or more; smaller, `flat` (its flat avatar), whose
 * wide shape reads where a character could not. Where WebGL2 is missing, or the character cannot be
 * drawn, `flat` takes its place, at the same size.
 *
 * `still` (the default) is fully still: no blink, no glance, no body motion, and its eyes ignore
 * the pointer, for lists and marks. `idle` blinks and glances as a header avatar does, its body
 * still; with Reduce Motion it is still too. With `idle`, `state` acts what the Supervisor's own
 * turn is doing (the character at the top of its page); with Reduce Motion the package holds each
 * state's pose.
 */
export function BotCharacterMark({
  size,
  motion = "still",
  state,
  onSettle,
  flat,
  className,
  style,
}: {
  size: number;
  motion?: "still" | "idle";
  /** With `idle`: what the character acts; unset, idle. */
  state?: CharacterState | undefined;
  /** When an acting state lands (Success's end). */
  onSettle?: (() => void) | undefined;
  /** The flat avatar, drawn where the character cannot be. */
  flat: ReactNode;
  /** On the mark's box. */
  className?: string | undefined;
  style?: CSSProperties | undefined;
}) {
  const [status, setStatus] = useState<MaterialStatus | null>(null);
  const reduced = useReducedMotion();
  const stored = useSupervisorAppearance();
  // One object while the saved look stays the same.
  const appearance = useMemo(() => supervisorLook(stored).appearance, [stored]);
  if (
    size < SUPERVISOR_MIN ||
    !canDrawCharacter() ||
    status === "unsupported" ||
    status === "failed"
  )
    return flat;
  const acting = motion === "idle" ? (state ?? "idle") : "idle";
  // Reduce Motion keeps the header's idle still too, as its flat avatar was; an acting state keeps
  // its pose, which the package holds steady with Reduce Motion.
  const still = motion === "still" || (reduced && acting === "idle");
  return (
    <span
      data-bot-character="supervisor"
      data-bot-mark="supervisor"
      data-motion={motion}
      // What it is asked to act. The package's own `data-state` keeps a Success it already
      // landed as idle, so a later Success, which still plays, would read as idle there.
      data-character-state={acting}
      aria-hidden="true"
      // Flex: the character is inline-block, which a line box would set on its baseline.
      className={cn("flex shrink-0", className)}
      style={{ width: size, height: size, ...style }}
    >
      <SupervisorCharacter
        appearance={appearance}
        state={acting}
        size={size}
        label=""
        // Its body moves only while it acts a state: Success is a body motion, which would
        // otherwise end at once.
        bodyMotion={acting !== "idle"}
        furMotion={false}
        brushing={false}
        cursorTracking={false}
        paused={still}
        onSettle={onSettle}
        onMaterialStatus={setStatus}
      />
    </span>
  );
}
