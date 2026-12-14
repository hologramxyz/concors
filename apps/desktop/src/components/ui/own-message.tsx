import * as React from "react";
import { cn } from "cn";

import { primitive, resolveComponent, resolveSemantic } from "@/design-system/tokens";
import { contrastRatio, mixColor } from "@/theme/color-math";

type Rgb = readonly [number, number, number];

const hex = (rgb: Rgb) =>
  `#${rgb.map((c) => Math.round(c).toString(16).padStart(2, "0")).join("")}`;

/**
 * Ink or white on the bubble, whichever reads better: the bubble is the colour at the theme's
 * share (own-bubble-tint) over the surface, mixed as CSS mixes it.
 */
export function ownBubbleText(rgb: Rgb, mode: "light" | "dark"): string {
  const share = parseFloat(resolveComponent(mode)["own-bubble-tint"]) / 100;
  const bubble = mixColor(resolveSemantic(mode).surface, hex(rgb), share);
  const ink = primitive.color.ink;
  const white = primitive.color.white;
  return contrastRatio(ink, bubble) >= contrastRatio(white, bubble) ? ink : white;
}

/** One line of text with its padding: a taller bubble holds more lines. */
const ONE_LINE = 24 + 2 * 8;

/**
 * Your own message to a bot. In the bot's colour (its avatar's palette) when `tint` is given, at a
 * tint where the text, ink or white, reads at 4.5:1 or more in both themes; neutral without one.
 * One line is a pill; more lines take the 16px radius with the speaker's corner at 8.
 */
function OwnMessage({
  tint: color,
  className,
  style,
  ref,
  ...props
}: React.ComponentProps<"div"> & {
  /** The bot's colour; none gives the neutral bubble. */
  tint?: Rgb | null | undefined;
}) {
  const own = React.useRef<HTMLDivElement>(null);
  const [lines, setLines] = React.useState<"one" | "many">("one");
  React.useLayoutEffect(() => {
    const element = own.current;
    if (!element) return;
    const measure = () =>
      setLines(element.getBoundingClientRect().height <= ONE_LINE + 1 ? "one" : "many");
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const setRef = (node: HTMLDivElement | null) => {
    own.current = node;
    if (typeof ref === "function") ref(node);
    else if (ref) ref.current = node;
  };
  const vars = color
    ? ({
        "--bubble-rgb": color.join(" "),
        "--bubble-text-light": ownBubbleText(color, "light"),
        "--bubble-text-dark": ownBubbleText(color, "dark"),
      } as React.CSSProperties)
    : undefined;
  return (
    <div
      ref={setRef}
      data-own-bubble=""
      data-tinted={color ? "" : undefined}
      data-lines={lines}
      className={cn(
        "ml-auto w-fit max-w-[86%] px-ds-4 py-ds-2 text-ui leading-[24px] wrap-anywhere",
        lines === "one" ? "rounded-(--ds-own-bubble-radius)" : "rounded-ds-lg rounded-br-ds-sm",
        !color && "bg-fill-control",
        className,
      )}
      style={vars ? { ...vars, ...style } : style}
      {...props}
    />
  );
}

export { OwnMessage };
