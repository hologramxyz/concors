import { useContext, useMemo, useState, type CSSProperties } from "react";
import { cn } from "cn";
import {
  SupervisorCharacter,
  defaultRegistry,
  supervisorBody,
  type CharacterState,
  type MaterialStatus,
} from "@concors/supervisor-character";
import type { WorkspaceSnapshot } from "@concors/protocol";
import { BotIcon } from "./bot-icon";
import { useReducedMotion } from "./reduced-motion";
import { botShape } from "./bot-shapes";
import { lookOf, supervisorLook } from "./bot-look";
import { canDrawCharacter } from "./bot-turn-state";
import { BotLooksContext } from "./bot-shape-context";
import { BodyGlyph } from "./bot-character-glyph";
import { paletteColor } from "./bot-palette";

/** The smallest the original Supervisor's character is drawn: under it, its flat avatar. */
const SUPERVISOR_MIN = 16;

/**
 * A bot as a small picture wherever it is named: its own coloured character, from its saved look
 * (or its starting look), drawn by the same helpers as its chat character. The original Supervisor
 * is drawn the same way, from its saved look or the package's default (`supervisorLook`), at 16px
 * or more: smaller, it keeps its flat avatar, whose wide shape reads where a character could not.
 * Where WebGL2 is missing, or the character cannot be drawn, today's flat avatar takes its place, at
 * the same size.
 *
 * `still` (the default) is fully still: no blink, no glance, no body motion, and its eyes ignore
 * the pointer, for lists and marks. `idle` blinks and glances as a header avatar does, its body
 * still, and never shows a bot's work; with Reduce Motion it is still too. With `idle`, `state`
 * acts what the original Supervisor's own turn is doing (its page's floating avatar); with Reduce
 * Motion the package holds each state's pose.
 */
export function BotCharacterMark({
  workspace: given,
  botId,
  size,
  motion = "still",
  working = false,
  state,
  onSettle,
  className,
  style,
}: {
  /** The workspace's Supervisors; unset, the app's (`BotLooksContext`). */
  workspace?:
    Pick<WorkspaceSnapshot, "supervisor" | "bots" | "supervisorAppearance"> | null | undefined;
  /** The bot's ID; null, or the original Supervisor's container ID, is the original Supervisor. */
  botId: string | null;
  size: number;
  motion?: "still" | "idle";
  /** With `idle`: the flat avatar works while its turn runs, where the character cannot draw. */
  working?: boolean;
  /** With `idle`: what the character acts; unset, idle. */
  state?: CharacterState | undefined;
  /** When an acting state lands (Success's end). */
  onSettle?: (() => void) | undefined;
  /** On the mark's box; the flat avatars take their colour from it. */
  className?: string | undefined;
  style?: CSSProperties | undefined;
}) {
  const [status, setStatus] = useState<MaterialStatus | null>(null);
  const reduced = useReducedMotion();
  const known = useContext(BotLooksContext);
  const workspace = given === undefined ? known : given;
  const id = botId && botId !== workspace?.supervisor?.id ? botId : null;
  const bot = id ? workspace?.bots?.find((item) => item.id === id) : undefined;
  const shape = botShape(workspace, id);
  const stored = id ? bot?.appearance : workspace?.supervisorAppearance;
  // One object while the saved look (or the starting look's shape) stays the same.
  const appearance = useMemo(
    () =>
      id
        ? lookOf(stored, shape).appearance
        : supervisorLook({ supervisorAppearance: stored }).appearance,
    [id, stored, shape],
  );
  const box = { width: size, height: size, ...style };
  const flat = (
    <BotIcon
      shape={shape}
      animate={motion === "idle"}
      working={working && motion === "idle"}
      eyes={size >= 12}
      data-bot-character={id ?? "supervisor"}
      data-bot-character-fallback=""
      className={cn("block shrink-0", className)}
      style={box}
      aria-hidden="true"
    />
  );
  const drawable = id ? !!bot : size >= SUPERVISOR_MIN;
  if (!drawable || !canDrawCharacter() || status === "unsupported" || status === "failed")
    return flat;
  const acting = motion === "idle" ? (state ?? "idle") : "idle";
  // Reduce Motion keeps the header's idle still too, as its flat avatar was; an acting state keeps
  // its pose, which the package holds steady with Reduce Motion.
  const still = motion === "still" || (reduced && acting === "idle");
  return (
    <span
      data-bot-character={id ?? "supervisor"}
      data-bot-mark={shape}
      data-motion={motion}
      // What it is asked to act. The package's own \`data-state\` keeps a Success it already
      // landed as idle, so a later Success, which still plays, would read as idle there.
      data-character-state={acting}
      aria-hidden="true"
      // Flex: the character is inline-block, which a line box would set on its baseline.
      className={cn("flex shrink-0", className)}
      style={box}
    >
      <SupervisorCharacter
        appearance={appearance}
        state={acting}
        size={size}
        label=""
        // Its body moves only while it acts a state, as a bot's chat character does: Success is a
        // body motion, which would otherwise end at once.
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

/**
 * A bot's body as a flat silhouette in its own colour, no eyes: where a mark is too small for a
 * character (a chat row's owner, about 10px). It needs no WebGL.
 */
export function BotSilhouette({ botId, size }: { botId: string; size: number }) {
  const workspace = useContext(BotLooksContext);
  const bot = workspace?.bots?.find((item) => item.id === botId);
  const shape = botShape(workspace, botId);
  const look = useMemo(() => lookOf(bot?.appearance, shape).appearance, [bot?.appearance, shape]);
  const body = defaultRegistry.bodies.get(look.body) ?? supervisorBody;
  return (
    <span
      data-bot-silhouette={look.body}
      data-palette={look.palette}
      className="flex shrink-0"
      style={{ color: paletteColor(look.palette) }}
    >
      <BodyGlyph shape={body} size={size} opacity={1} />
    </span>
  );
}
