import type { RefObject } from "react";
import { cn } from "cn";

import { useScrollEdges } from "./scroll-edges";

/**
 * A progressive blur over one edge of a scroll area: four stacked backdrop blurs (1, 2, 4, 8px)
 * getting stronger toward the edge over 32px (styles.css: .ds-edge-blur). `sticky` places it inside
 * the scroller, over its edge-fade padding and taking no room; otherwise it sits over the scroller from a positioned parent.
 */
export function EdgeBlur({
  edge,
  shown,
  sticky = false,
  className,
}: {
  edge: "top" | "bottom";
  shown: boolean;
  sticky?: boolean;
  className?: string;
}) {
  return (
    <div
      aria-hidden="true"
      data-edge-blur={edge}
      data-shown={shown ? "" : undefined}
      className={cn(
        "ds-edge-blur",
        sticky
          ? edge === "top"
            ? "sticky -top-(--ds-edge-fade) -mb-(--ds-size-edge-blur)"
            : "sticky -bottom-(--ds-edge-fade) -mt-(--ds-size-edge-blur)"
          : edge === "top"
            ? "absolute inset-x-0 top-0"
            : "absolute inset-x-0 bottom-0",
        className,
      )}
    >
      <span />
      <span />
      <span />
      <span />
    </div>
  );
}

/**
 * Both edges of a scroller, from its positioned parent: each shows while content sits under it.
 * The class names move an edge, to start under something that floats over the scroller.
 */
export function ScrollEdgeBlur({
  scroller,
  edges = ["top", "bottom"],
  topClassName,
  bottomClassName,
}: {
  scroller: RefObject<HTMLElement | null>;
  edges?: ("top" | "bottom")[];
  topClassName?: string;
  bottomClassName?: string;
}) {
  const shown = useScrollEdges(scroller);
  return (
    <>
      {edges.includes("top") && (
        <EdgeBlur
          edge="top"
          shown={shown.top}
          {...(topClassName ? { className: topClassName } : {})}
        />
      )}
      {edges.includes("bottom") && (
        <EdgeBlur
          edge="bottom"
          shown={shown.bottom}
          {...(bottomClassName ? { className: bottomClassName } : {})}
        />
      )}
    </>
  );
}
