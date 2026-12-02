import type { BotLook } from "@concors/protocol";

/** The characters' bodies, one small WebP per colour and texture, bundled with the app. */
const BODIES = import.meta.glob<string>("../assets/characters/*.webp", {
  eager: true,
  query: "?url",
  import: "default",
});

export function bodyUrl(look: Pick<BotLook, "color" | "texture">): string | undefined {
  return BODIES[`../assets/characters/${look.color}-${look.texture}.webp`];
}
