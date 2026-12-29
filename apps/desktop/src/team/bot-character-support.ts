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

/** Whether a WebGL renderer of this name draws on the processor, with no graphics card. */
export function drawnInSoftware(renderer: string) {
  return /swiftshader|llvmpipe|software|basic render/i.test(renderer);
}

/** Whether this browser can draw the WebGL2 character; checked once and cached. */
let webgl2: boolean | undefined;
let software = false;
export function canDrawCharacter(): boolean {
  if (webgl2 === undefined) {
    try {
      const context = document.createElement("canvas").getContext("webgl2");
      webgl2 = !!context;
      const names = context?.getExtension("WEBGL_debug_renderer_info");
      if (context && names)
        software = drawnInSoftware(String(context.getParameter(names.UNMASKED_RENDERER_WEBGL)));
      context?.getExtension("WEBGL_lose_context")?.loseContext();
    } catch {
      webgl2 = false;
    }
  }
  return webgl2;
}

/**
 * Whether drawing the character's body is slow here: with no graphics card each draw takes most of
 * several frames (about 60 ms measured), so a body in motion holds the whole page to a few frames a
 * second, and a reply written beside it comes a line at a time. Its body then keeps still; the eyes,
 * which are not drawn that way, still act every state.
 */
export function drawsCharacterSlowly(): boolean {
  return canDrawCharacter() && software;
}
