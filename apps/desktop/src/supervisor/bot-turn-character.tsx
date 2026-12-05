import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  SupervisorCharacter,
  type CharacterAppearance,
  type CharacterState,
  type MaterialStatus,
} from "@concors/supervisor-character";
import { COLLAPSE_EASE, COLLAPSE_MS } from "@/agents/collapse-motion";
import { TURN_CHARACTER_SIZE, canDrawCharacter } from "./bot-turn-state";

/**
 * The bot's character, 28px, with what it stands beside to its right (the live line's words and
 * time, or the failed line), centred on it. Leaving, its row closes with the panels' motion
 * (`Collapse`): from the height the chat had before what replaced it appeared ("Worked for", a
 * stopped turn's line), so the chat does not jump, down to nothing. Where the character cannot
 * be drawn, `fallback` (today's line) shows instead.
 */
export function TurnCharacterRow({
  appearance,
  state,
  leaving = false,
  onSettle,
  onLeft,
  fallback,
  className,
  children,
}: {
  /** On the row itself, so leaving can close its margin with it. */
  className?: string | undefined;
  appearance: CharacterAppearance;
  state: CharacterState;
  leaving?: boolean;
  onSettle?: (() => void) | undefined;
  onLeft?: (() => void) | undefined;
  /** What shows instead where WebGL2 is missing or the character cannot be drawn. */
  fallback: ReactNode;
  children?: ReactNode;
}) {
  const [status, setStatus] = useState<MaterialStatus | null>(null);
  const row = useRef<HTMLDivElement>(null);
  const before = useRef<number | null>(null);
  const left = useRef(onLeft);
  left.current = onLeft;
  const drawable = canDrawCharacter() && status !== "unsupported" && status !== "failed";
  // The chat's height after every commit, so leaving knows what appeared with it.
  useLayoutEffect(() => {
    const scroller = row.current?.closest(".chat-scroll");
    const height = scroller?.scrollHeight ?? null;
    if (!leaving) before.current = height;
  });
  useLayoutEffect(() => {
    const element = row.current;
    if (!leaving || !element) return;
    const scroller = element.closest(".chat-scroll");
    const grown = scroller && before.current !== null ? scroller.scrollHeight - before.current : 0;
    // The gap above it closes with it, its own margin and the one its list gives the row before
    // (which goes with it): its whole room, less what just appeared, then nothing.
    const previous = element.previousElementSibling;
    const listGap = previous ? Number.parseFloat(getComputedStyle(previous).marginBottom) || 0 : 0;
    const own = Number.parseFloat(getComputedStyle(element).marginTop) || 0;
    const full = element.getBoundingClientRect().height + own + listGap;
    const from = Math.max(0, full - Math.max(0, grown));
    element.style.overflow = "hidden";
    element.style.marginTop = `${-listGap}px`;
    element.style.height = `${from}px`;
    const done = () => {
      element.style.height = "0px";
      left.current?.();
    };
    if (matchMedia("(prefers-reduced-motion: reduce)").matches || from < 0.5) {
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
      element.style.height = `${from * (1 - COLLAPSE_EASE(progress))}px`;
      if (progress < 1) frame = requestAnimationFrame(step);
      else done();
    });
    return () => cancelAnimationFrame(frame);
  }, [leaving]);
  if (!drawable)
    return (
      <div ref={row} className={className}>
        {fallback}
      </div>
    );
  return (
    <div
      ref={row}
      data-turn-character=""
      data-leaving={leaving ? "" : undefined}
      className={className}
    >
      <div className="flex items-center gap-2">
        <div
          className="shrink-0"
          style={{ width: TURN_CHARACTER_SIZE, height: TURN_CHARACTER_SIZE }}
        >
          <SupervisorCharacter
            appearance={appearance}
            state={state}
            size={TURN_CHARACTER_SIZE}
            label=""
            onSettle={onSettle}
            onMaterialStatus={setStatus}
          />
        </div>
        {children && <div className="min-w-0 flex-1">{children}</div>}
      </div>
    </div>
  );
}
