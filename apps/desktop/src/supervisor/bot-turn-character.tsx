import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { COLLAPSE_EASE, COLLAPSE_MS } from "@/agents/collapse-motion";
import { useReducedMotion } from "./reduced-motion";
import {
  SupervisorCharacter,
  type CharacterAppearance,
  type CharacterState,
  type MaterialStatus,
} from "@concors/supervisor-character";
import { TURN_CHARACTER_SIZE, canDrawCharacter } from "./bot-turn-state";
import { BotCharacterMark } from "./bot-character-mark";

/** A bot's chat: the room between a group and the person's messages, wider than inside a group. */
export const BOT_CHAT_GAP = "space-y-6";

/**
 * One group of a bot's replies in its own chat: the bot's name above, then what it sent, with its
 * character in a gutter to the left, at the group's foot, level with its last line. The content
 * is indented by the gutter (the character's width and the usual gap), so nothing overlaps.
 */
export function BotReplyGroup({
  name,
  character,
  children,
}: {
  name: string;
  character: ReactNode;
  children: ReactNode;
}) {
  return (
    <div data-bot-group="" className="flex gap-2">
      <div
        data-bot-gutter=""
        className="flex shrink-0 flex-col justify-end"
        style={{ width: TURN_CHARACTER_SIZE }}
      >
        {character}
      </div>
      <div data-bot-group-content="" className="min-w-0 flex-1">
        <p data-bot-group-name="" className="mb-1 truncate text-xs text-muted-foreground">
          {name}
        </p>
        {/* Closer than the chat's own rows (`BOT_CHAT_GAP`), so the group reads as one. */}
        <div className="space-y-3">{children}</div>
      </div>
    </div>
  );
}

/**
 * A group's character, 28px. `state` set: it acts it (the latest group, through its turn, or
 * beside a failed line that is the last thing in the chat). Unset: it stands still, idle, with no
 * blink, gaze or body motion. Where the character cannot be drawn, the bot's flat avatar stands
 * in its place, at the same size.
 *
 * The still one is always there, drawn once; the acting one stands over it while it acts, then
 * fades out over it with the panels' motion, so it rests in the same pose as every other group's,
 * whatever pose its last state ended in.
 */
export function GroupCharacter({
  botId,
  appearance,
  state,
  onSettle,
}: {
  botId: string;
  appearance: CharacterAppearance;
  state?: CharacterState | undefined;
  onSettle?: (() => void) | undefined;
}) {
  const [status, setStatus] = useState<MaterialStatus | null>(null);
  const reduced = useReducedMotion();
  // The state it last acted, while it fades out.
  const [fading, setFading] = useState<CharacterState | null>(null);
  const [previous, setPrevious] = useState(state);
  if (previous !== state) {
    setPrevious(state);
    setFading(state === undefined && previous !== undefined && !reduced ? previous : null);
  }
  useEffect(() => {
    if (!fading) return;
    const timer = setTimeout(() => setFading(null), COLLAPSE_MS);
    return () => clearTimeout(timer);
  }, [fading]);
  if (!canDrawCharacter() || status === "unsupported" || status === "failed")
    return <BotCharacterMark botId={botId} size={TURN_CHARACTER_SIZE} />;
  const acting = state ?? fading;
  return (
    <span
      data-group-character={state === undefined ? "still" : "live"}
      aria-hidden="true"
      // Flex: the character is inline-block, which a line box would set on its baseline.
      className="relative flex shrink-0"
      style={{ width: TURN_CHARACTER_SIZE, height: TURN_CHARACTER_SIZE }}
    >
      <SupervisorCharacter
        appearance={appearance}
        state="idle"
        size={TURN_CHARACTER_SIZE}
        label=""
        paused
        bodyMotion={false}
        cursorTracking={false}
        furMotion={false}
        brushing={false}
        style={state === undefined ? undefined : { opacity: 0 }}
        onMaterialStatus={setStatus}
      />
      {acting && (
        <span
          data-acting=""
          className="absolute inset-0 flex"
          style={{
            opacity: state === undefined ? 0 : 1,
            transition: `opacity ${COLLAPSE_MS}ms cubic-bezier(0.2, 0, 0, 1)`,
          }}
        >
          <SupervisorCharacter
            appearance={appearance}
            state={acting}
            size={TURN_CHARACTER_SIZE}
            label=""
            onSettle={onSettle}
            onMaterialStatus={setStatus}
          />
        </span>
      )}
    </span>
  );
}

/**
 * Where the latest group's live line stands. When the line goes (the turn finished, stopped or
 * failed), its room closes with the panels' motion (`Collapse`), with the gap its list gives the
 * row before it, its words fading on the moving lower edge: the chat glides instead of jumping by
 * the line's height. `children`: the live line, or false once it is gone.
 */
export function LiveSlot({
  className,
  children,
}: {
  className?: string | undefined;
  children: ReactNode;
}) {
  const live = !!children;
  const reduced = useReducedMotion();
  const [closing, setClosing] = useState(false);
  const [was, setWas] = useState(live);
  if (was !== live) {
    setWas(live);
    setClosing(!live);
  }
  // What it showed last, which fades as its room closes.
  const shown = useRef<ReactNode>(children);
  if (live) shown.current = children;
  const room = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = room.current;
    if (!closing || !element) return;
    const previous = element.previousElementSibling;
    const listGap = previous ? Number.parseFloat(getComputedStyle(previous).marginBottom) || 0 : 0;
    const own = Number.parseFloat(getComputedStyle(element).marginTop) || 0;
    const full = element.getBoundingClientRect().height + own + listGap;
    element.style.overflow = "hidden";
    element.style.marginTop = `${-listGap}px`;
    element.style.height = `${full}px`;
    const done = () => setClosing(false);
    if (reduced || full < 0.5) {
      done();
      return;
    }
    // The content sits on the moving lower edge and fades, as a closing panel's rows do.
    element.style.display = "flex";
    element.style.flexDirection = "column";
    element.style.justifyContent = "flex-end";
    for (const child of element.children)
      if (child instanceof HTMLElement) {
        child.style.flexShrink = "0";
        child.style.transition = `opacity ${COLLAPSE_MS}ms cubic-bezier(0.2, 0, 0, 1)`;
        child.style.opacity = "0";
      }
    const start = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const progress = Math.min(1, (now - start) / COLLAPSE_MS);
      element.style.height = `${full * (1 - COLLAPSE_EASE(progress))}px`;
      if (progress < 1) frame = requestAnimationFrame(step);
      else done();
    });
    return () => cancelAnimationFrame(frame);
  }, [closing, reduced]);
  if (!live && !closing) return null;
  return (
    <div
      ref={room}
      data-live-slot={closing ? "closing" : ""}
      // Its own styles, which closing sets, start afresh with every line.
      key={closing ? "closing" : "live"}
      className={className}
    >
      {live ? children : shown.current}
    </div>
  );
}
