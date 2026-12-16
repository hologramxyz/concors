import type * as palettes from "./bot-palette";
import { useEffect, useMemo, useState } from "react";

type Palette = Pick<typeof palettes, "botPaletteRgb">;
type Rgb = [number, number, number];
type Appearance = Record<string, unknown> | null | undefined;

/** The character module's colours, kept once loaded so a later bot has its colour at first paint. */
let palette: Palette | null = null;

/**
 * A bot's palette colour (the colour of its avatar) as red, green and blue, loaded with the
 * character module the bot's avatar loads anyway; null until it has.
 */
export function useBotColor(name: string | undefined, appearance: Appearance): Rgb | null {
  const [loaded, setLoaded] = useState(palette);
  useEffect(() => {
    if (!name || palette) return;
    let live = true;
    void import("./bot-palette").then((module) => {
      palette = module;
      if (live) setLoaded(module);
    });
    return () => {
      live = false;
    };
  }, [name]);
  const colours = loaded ?? palette;
  return useMemo(
    () => (name && colours ? colours.botPaletteRgb(name, appearance) : null),
    [name, appearance, colours],
  );
}
