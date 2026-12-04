import { defaultRegistry } from "@concors/supervisor-character";

/** A character palette's base colour as CSS, from the package registry. */
export function paletteColor(id: string): string {
  const base = defaultRegistry.palettes.get(id)?.base ?? [0, 0, 0];
  return `rgb(${base.join(" ")})`;
}
