import { useEffect, useState } from "react";

/**
 * A bot's palette colour (the colour of its avatar) as red, green and blue, loaded with the
 * character module the bot's avatar loads anyway; null until it has.
 */
export function useBotColor(
  name: string | undefined,
  appearance: Record<string, unknown> | null | undefined,
): [number, number, number] | null {
  const [rgb, setRgb] = useState<[number, number, number] | null>(null);
  useEffect(() => {
    if (!name) return;
    let live = true;
    void import("./bot-palette").then(({ botPaletteRgb }) => {
      if (live) setRgb(botPaletteRgb(name, appearance));
    });
    return () => {
      live = false;
    };
  }, [name, appearance]);
  return name ? rgb : null;
}
