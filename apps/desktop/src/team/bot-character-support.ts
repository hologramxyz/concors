import { useEffect, useState } from "react";

/** Smallest size (px) at which the 3D WebGL2 character draws; smaller marks use the same character’s glyph. */
export const CHARACTER_MIN = 13;

export function useMediaQuery(condition: string) {
  const [matches, setMatches] = useState(
    () => typeof window !== "undefined" && !!window.matchMedia?.(condition).matches,
  );
  useEffect(() => {
    const query = window.matchMedia?.(condition);
    if (!query) return;
    const change = () => setMatches(query.matches);
    change();
    query.addEventListener("change", change);
    return () => query.removeEventListener("change", change);
  }, [condition]);
  return matches;
}

export function useReducedMotion() {
  return useMediaQuery("(prefers-reduced-motion: reduce)");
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
