import { useEffect, useState } from "react";

/** Smallest size (px) at which the 3D WebGL2 character draws; smaller marks use the same character’s glyph. */
export const CHARACTER_MIN = 13;

const motionQuery = () =>
  typeof window === "undefined"
    ? undefined
    : window.matchMedia?.("(prefers-reduced-motion: reduce)");

/** Whether Reduce Motion is enabled, tracking live system changes. */
export function useReducedMotion() {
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

/** Whether this browser can draw the WebGL2 character; checked once and cached. */
let webgl2: boolean | undefined;
export function canDrawCharacter(): boolean {
  if (webgl2 === undefined) {
    try {
      const context = document.createElement("canvas").getContext("webgl2");
      webgl2 = !!context;
      context?.getExtension("WEBGL_lose_context")?.loseContext();
    } catch {
      webgl2 = false;
    }
  }
  return webgl2;
}
