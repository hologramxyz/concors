import { useEffect, useRef, type ReactNode } from "react";
import type { Bot, BotLook } from "@concors/protocol";
import { cn } from "cn";
import { ProviderIcon } from "@/agents/provider-icon";
import { botLook } from "./character";
import { bodyUrl } from "./character-bodies";

/*
 * Dekid's bot characters: a cut-out body (one small WebP per colour and texture) with the face
 * drawn over it as SVG, so one body serves every face and the eyes can move. Sizes are widths; the
 * drawing is 160 by 121. Small ones are still: only `live` ones (a bot's message, New bot's
 * picture) blink now and then and look toward the pointer, and neither moves with reduced motion.
 */

/** One group of face parts, moved toward the pointer by up to `x`/`y` units of the drawing. */
function Move({ x, y, children }: { x: number; y: number; children: ReactNode }) {
  return (
    <g
      className="bot-eyes-move"
      style={{ transform: `translate(calc(var(--gx, 0) * ${x}px), calc(var(--gy, 0) * ${y}px))` }}
    >
      {children}
    </g>
  );
}

const INK = "#0b0b0b";
const WHITE = "#f3f1ec";

/** The five faces, measured from Dekid's sheet. */
function Face({ face }: { face: BotLook["face"] }) {
  if (face === "bars")
    return (
      <Move x={5} y={4}>
        <g className="bot-eyes-blink">
          <rect x="60.7" y="47" width="12.4" height="26" rx="6.2" fill={INK} />
          <rect x="86.2" y="47" width="12.4" height="26" rx="6.2" fill={INK} />
        </g>
      </Move>
    );
  if (face === "dots")
    return (
      <Move x={6} y={4}>
        <g className="bot-eyes-blink">
          <rect x="57.5" y="50.5" width="19" height="19.5" rx="7.5" fill={INK} />
          <rect x="83" y="50.5" width="19" height="19.5" rx="7.5" fill={INK} />
        </g>
      </Move>
    );
  if (face === "plate")
    return (
      <Move x={3} y={2}>
        <rect x="52" y="52" width="57" height="16" rx="2.5" fill={INK} />
        <rect x="56.5" y="38" width="48" height="45" rx="14" fill={INK} />
        <g className="bot-eyes-blink">
          <Move x={4} y={3}>
            <ellipse cx="69.7" cy="60.5" rx="6.6" ry="11.2" fill="#d6d6d3" />
            <ellipse cx="90.6" cy="60.5" rx="6.6" ry="11.2" fill="#d6d6d3" />
          </Move>
        </g>
      </Move>
    );
  if (face === "lids")
    return (
      <Move x={4} y={2}>
        <g className="bot-eyes-blink bot-eyes-blink-top">
          <path d="M45 49.5h35a17.5 17.5 0 0 1-35 0z" fill={WHITE} />
          <path d="M82 49.5h35a17.5 17.5 0 0 1-35 0z" fill={WHITE} />
          <Move x={3.5} y={0}>
            <path d="M50 49.5h25a12.5 12.5 0 0 1-25 0z" fill={INK} />
            <path d="M87 49.5h25a12.5 12.5 0 0 1-25 0z" fill={INK} />
          </Move>
          <rect x="44.5" y="48" width="36" height="2.6" rx="1.3" fill={INK} opacity=".55" />
          <rect x="81.5" y="48" width="36" height="2.6" rx="1.3" fill={INK} opacity=".55" />
        </g>
      </Move>
    );
  return (
    <Move x={3} y={2}>
      <g className="bot-eyes-blink">
        <circle cx="65" cy="58" r="15" fill={WHITE} />
        <circle cx="96" cy="58" r="15" fill={WHITE} />
        <Move x={6} y={6}>
          <circle cx="65" cy="58" r="6.6" fill={INK} />
          <circle cx="96" cy="58" r="6.6" fill={INK} />
        </Move>
      </g>
    </Move>
  );
}

/** A character drawn at `width` pixels, with anything (a badge) laid over its corner. */
export function BotCharacter({
  look,
  width = 20,
  live = false,
  label,
  className,
  children,
}: {
  look: BotLook;
  width?: number;
  live?: boolean;
  /** Names the picture for screen readers; without one it is decoration beside a name. */
  label?: string | undefined;
  className?: string | undefined;
  children?: ReactNode;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  useLiveEyes(ref, live);
  const height = Math.round((width * 121) / 160);
  // Small faces are drawn a little larger, or the eyes vanish into the body at sidebar size.
  const scale = width < 30 ? 1.3 : 1;
  return (
    <span
      ref={ref}
      data-bot-character={`${look.color}-${look.texture}-${look.face}`}
      data-live-eyes={live || undefined}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
      className={cn("bot-character relative inline-flex shrink-0", className)}
      style={{ width, height }}
    >
      <img
        alt=""
        draggable={false}
        src={bodyUrl(look)}
        className="pointer-events-none absolute inset-0 size-full object-contain select-none"
      />
      <svg
        viewBox="0 0 160 121"
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 size-full overflow-visible"
      >
        <g transform={`translate(80 60) scale(${scale}) translate(-80 -60)`}>
          <Face face={look.face} />
        </g>
      </svg>
      {children}
    </span>
  );
}

/**
 * A bot's picture wherever it is named: its character, and in sidebar rows the harness it runs
 * with in the corner, as a workspace row has its icon.
 */
export function BotAvatar({
  bot,
  size = 20,
  badge = true,
  live = false,
  className,
}: {
  bot: Pick<Bot, "id" | "provider"> & Partial<Pick<Bot, "look" | "supervisor">>;
  /** Width in pixels. */
  size?: number;
  badge?: boolean;
  live?: boolean;
  className?: string;
}) {
  return (
    <BotCharacter look={botLook(bot)} width={size} live={live} className={className}>
      {badge && bot.provider && (
        <span
          className="absolute -right-1 -bottom-1 flex items-center justify-center rounded-full bg-sidebar text-sidebar-foreground"
          style={{ width: Math.round(size * 0.5), height: Math.round(size * 0.5) }}
        >
          <ProviderIcon provider={bot.provider} size={Math.round(size * 0.36)} />
        </span>
      )}
    </BotCharacter>
  );
}

/*
 * Eyes that follow the pointer: one listener for every live character on screen, at most one
 * update a frame, easing home when the pointer leaves the window. Off with reduced motion.
 */
const watched = new Set<HTMLElement>();
const pointer: { x: number | null; y: number | null } = { x: null, y: null };
let frame = 0;
let detach: (() => void) | null = null;

function lookTowardPointer() {
  frame = 0;
  const still = pointer.x === null || matchMedia("(prefers-reduced-motion: reduce)").matches;
  for (const element of watched) {
    if (still || pointer.x === null || pointer.y === null) {
      element.style.setProperty("--gx", "0");
      element.style.setProperty("--gy", "0");
      continue;
    }
    const box = element.getBoundingClientRect();
    const dx = pointer.x - (box.left + box.width / 2);
    const dy = pointer.y - (box.top + box.height / 2);
    const distance = Math.hypot(dx, dy) || 1;
    // Far away the eyes settle at the edge of their reach instead of snapping there.
    const reach = distance / (distance + 90);
    element.style.setProperty("--gx", ((dx / distance) * reach).toFixed(3));
    element.style.setProperty("--gy", ((dy / distance) * reach).toFixed(3));
  }
}

function schedule() {
  if (!frame) frame = requestAnimationFrame(lookTowardPointer);
}

function attach() {
  const move = (event: PointerEvent) => {
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    schedule();
  };
  const leave = () => {
    pointer.x = pointer.y = null;
    schedule();
  };
  document.addEventListener("pointermove", move, { passive: true });
  document.documentElement.addEventListener("pointerleave", leave);
  window.addEventListener("blur", leave);
  return () => {
    document.removeEventListener("pointermove", move);
    document.documentElement.removeEventListener("pointerleave", leave);
    window.removeEventListener("blur", leave);
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
  };
}

function useLiveEyes(ref: { current: HTMLElement | null }, live: boolean) {
  useEffect(() => {
    const element = ref.current;
    if (!live || !element) return;
    watched.add(element);
    detach ??= attach();
    // A random point in the blink cycle, so characters side by side do not blink together.
    const period = 4.2 + Math.random() * 2.3;
    element.style.setProperty("--blink-period", `${period.toFixed(2)}s`);
    element.style.setProperty("--blink-delay", `-${(Math.random() * period).toFixed(2)}s`);
    return () => {
      watched.delete(element);
      if (!watched.size) {
        detach?.();
        detach = null;
      }
    };
  }, [ref, live]);
}
