import { lazy, Suspense, type CSSProperties } from "react";
import type { CharacterState } from "@concors/supervisor-character";
import { cn } from "cn";
import { BotIcon } from "./bot-icon";
import { CHARACTER_MIN, canDrawCharacter } from "./bot-turn-state";

/**
 * The character package's views, loaded only when a character is drawn or chosen: never where
 * WebGL2 is missing, where the flat avatar stands in.
 */
const views = () => import("./character-views");
const Mark = lazy(() => views().then((module) => ({ default: module.BotCharacterMark })));
const Dialog = lazy(() => views().then((module) => ({ default: module.SupervisorSettingsDialog })));

/**
 * The Supervisor's picture: its character (`BotCharacterMark`), or its flat avatar at the same size
 * while the character loads, where WebGL2 is missing, and under 13px. `still` for marks (a sidebar
 * row, asking on a card or row); `idle` with `state` for the live character at the top of its
 * page, which acts its turn.
 */
export function SupervisorMark({
  size,
  motion = "still",
  state,
  working = false,
  onSettle,
  className,
  style,
}: {
  size: number;
  motion?: "still" | "idle";
  state?: CharacterState | undefined;
  /** The flat avatar works while the turn runs, where the character cannot draw. */
  working?: boolean;
  onSettle?: (() => void) | undefined;
  className?: string | undefined;
  style?: CSSProperties | undefined;
}) {
  const flat = (
    <BotIcon
      shape="supervisor"
      animate={motion === "idle"}
      working={working && motion === "idle"}
      eyes={size >= 12}
      data-bot-character="supervisor"
      data-bot-character-fallback=""
      className={cn("block shrink-0", className)}
      style={{ width: size, height: size, ...style }}
      aria-hidden="true"
    />
  );
  if (size < CHARACTER_MIN || !canDrawCharacter()) return flat;
  return (
    <Suspense fallback={flat}>
      <Mark
        size={size}
        motion={motion}
        state={state}
        onSettle={onSettle}
        flat={flat}
        className={className}
        style={style}
      />
    </Suspense>
  );
}

/** The customize dialog, loaded as it opens. */
export function CustomizeSupervisorDialog({ onClose }: { onClose: () => void }) {
  return (
    <Suspense fallback={null}>
      <Dialog onClose={onClose} />
    </Suspense>
  );
}
