import { useEffect, useState, type SVGProps } from "react";
import { cn } from "cn";
import type { BotShape } from "./bot-shapes";

/**
 * The Supervisor's shape, from screens/supervisor-bots/assets/supervisor-shape.svg (216 × 154),
 * placed in the avatar's 24-unit box.
 */
const SUPERVISOR_PATH =
  "M45.5192 11.7291C54.272 5.04525 66.4845 6.90069 74.1396 14.8179L77.7039 18.5042C128.462 -10.801 186.888 -4.63117 208.201 32.284C227.194 65.1814 210.305 111.394 170.48 141.805C161.728 148.488 149.516 146.633 141.86 138.716L138.295 135.029C87.5368 164.334 29.1122 158.165 7.79913 121.25C-11.194 88.3532 5.69509 42.1396 45.5192 11.7291Z";

/** Each bot's body. Strokes in the fill colour with round joins soften the corners. */
const BODIES: Record<Exclude<BotShape, "supervisor">, string> = {
  square: "M5 5H19V19H5Z",
  triangle: "M12 4.5L20.5 19H3.5Z",
  diamond: "M12 3L21 12L12 21L3 12Z",
  hexagon: "M12 3L19.8 7.5V16.5L12 21L4.2 16.5V7.5Z",
  pentagon: "M12 3.5L20.6 9.7L17.3 19.8H6.7L3.4 9.7Z",
};

/**
 * Where the eyes sit: a little above the middle of each body, the same marks on every shape. A
 * triangle's middle is low and narrow at the top, so its eyes sit where it is wide enough.
 */
const EYE_LINE: Record<BotShape, number> = {
  supervisor: 11.6,
  square: 11,
  triangle: 14.2,
  diamond: 11,
  hexagon: 11,
  pentagon: 11.4,
};

const motionQuery = () =>
  typeof window === "undefined"
    ? undefined
    : window.matchMedia?.("(prefers-reduced-motion: reduce)");

function useReducedMotion() {
  const [reduced, setReduced] = useState(() => motionQuery()?.matches ?? false);
  useEffect(() => {
    const query = motionQuery();
    if (!query) return;
    const change = () => setReduced(query.matches);
    query.addEventListener("change", change);
    return () => query.removeEventListener("change", change);
  }, []);
  return reduced;
}

/** Blinks after a random 3 to 6 seconds, again and again, so bots never blink in step. */
function useBlink(enabled: boolean) {
  const [blink, setBlink] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setTimeout>;
    const next = () => {
      timer = setTimeout(
        () => {
          setBlink((count) => count + 1);
          next();
        },
        3000 + Math.random() * 3000,
      );
    };
    next();
    return () => clearTimeout(timer);
  }, [enabled]);
  return enabled ? blink : 0;
}

/**
 * A bot's avatar: its solid shape in the current text colour with two eyes in the page's
 * background colour. Only the large avatars animate: they blink, and glance from side to side
 * while the bot works. Reduce Motion keeps them still.
 *
 * The Supervisor's shape is wide and shallow, so it is never drawn under 16px. Its large avatars
 * (the animated ones) have the same eyes as every bot; its small marks, from 16px, two round dots,
 * set a little apart and large enough to stay visible where the bars would blur.
 */
export function BotAvatar({
  shape,
  animate = false,
  working = false,
  eyes = true,
  className,
  ...props
}: {
  shape: BotShape;
  /** Blink, and glance while working. For the large avatars only. */
  animate?: boolean;
  working?: boolean;
  /** Marks under 16px drop the eyes, which would blur into the shape. */
  eyes?: boolean;
} & SVGProps<SVGSVGElement>) {
  const still = useReducedMotion() || !animate;
  const blink = useBlink(!still);
  const line = EYE_LINE[shape];
  return (
    <svg
      viewBox="0 0 24 24"
      data-bot-mark={shape}
      className={cn(className, shape === "supervisor" && "min-h-[16px] min-w-[16px]")}
      {...props}
    >
      {shape === "supervisor" ? (
        <path d={SUPERVISOR_PATH} fill="currentColor" transform="translate(1 4.2) scale(0.1019)" />
      ) : (
        <path
          d={BODIES[shape]}
          fill="currentColor"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinejoin="round"
        />
      )}
      {eyes && (
        <g
          data-bot-eyes=""
          data-glance={!still && working ? "" : undefined}
          className="bot-eyes"
          fill="var(--background)"
        >
          {/* Keyed by the blink count, so each blink restarts its animation. */}
          <g key={blink} data-blink={blink ? "" : undefined}>
            {shape === "supervisor" && still ? (
              <>
                <circle data-bot-eye-dot="" cx="9.2" cy={line} r="1.6" />
                <circle data-bot-eye-dot="" cx="14.8" cy={line} r="1.6" />
              </>
            ) : (
              <>
                <rect x="8.6" y={line - 2} width="2.2" height="4" rx="1.1" />
                <rect x="13.2" y={line - 2} width="2.2" height="4" rx="1.1" />
              </>
            )}
          </g>
        </g>
      )}
    </svg>
  );
}
