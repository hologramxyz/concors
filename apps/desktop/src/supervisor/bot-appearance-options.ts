/**
 * The choices the bot dialog offers for a bot's character, copied from the Supervisor animation
 * library (../supervisor-animation-library/src) in its registry order: bodies/shapes.ts with the
 * Supervisor's own body first, colors/palettes.ts, materials and eyes. Only ids, labels and each
 * colour's base value are copied; the ids are the library's, so a saved choice will match it.
 */

export const BOT_BODIES = [
  { id: "supervisor", label: "Supervisor" },
  { id: "twin-capsule", label: "Twin Capsule" },
  { id: "clover", label: "Clover" },
  { id: "dome", label: "Dome" },
  { id: "bear", label: "Bear" },
  { id: "pebble", label: "Pebble" },
  { id: "ghost", label: "Upright Ghost" },
  { id: "tufts", label: "Three Tufts" },
  { id: "flame", label: "Little Flame" },
  { id: "quatrefoil", label: "Soft Quatrefoil" },
  { id: "bomb", label: "Round Bomb" },
  { id: "spark", label: "Soft Spark" },
] as const;

/** A character's colours, for the swatches and the preview only: the app's own UI keeps its tokens. */
export const BOT_COLORS = [
  { id: "yellow", label: "Yellow", value: "rgb(254 206 0)" },
  { id: "stone", label: "Stone", value: "rgb(161 160 158)" },
  { id: "olive", label: "Olive", value: "rgb(129 143 64)" },
  { id: "terracotta", label: "Terracotta", value: "rgb(174 99 73)" },
  { id: "blue", label: "Blue", value: "rgb(51 106 255)" },
  { id: "sky", label: "Sky", value: "rgb(0 163 254)" },
  { id: "pink", label: "Pink", value: "rgb(254 118 184)" },
  { id: "lime", label: "Lime", value: "rgb(182 216 13)" },
  { id: "orange", label: "Orange", value: "rgb(254 106 0)" },
  { id: "violet", label: "Violet", value: "rgb(129 106 239)" },
  { id: "red", label: "Red", value: "rgb(255 70 70)" },
  { id: "green", label: "Green", value: "rgb(0 224 113)" },
] as const;

/** The library's `solid` material is shown as Flat; its id stays `solid`. */
export const BOT_MATERIALS = [
  { id: "solid", label: "Flat" },
  { id: "glass", label: "Glass" },
  { id: "fur", label: "Fur" },
] as const;

export const BOT_FACES = [
  { id: "face-01", label: "Face 01" },
  { id: "face-02", label: "Face 02" },
  { id: "face-03", label: "Face 03" },
  { id: "face-04", label: "Face 04" },
  { id: "face-05", label: "Face 05" },
  { id: "face-cheeky", label: "Cheeky" },
  { id: "face-goofy", label: "Goofy" },
  { id: "face-pleading", label: "Pleading" },
  { id: "face-starry", label: "Starry" },
] as const;

export type BotBodyId = (typeof BOT_BODIES)[number]["id"];
export type BotColorId = (typeof BOT_COLORS)[number]["id"];
export type BotMaterialId = (typeof BOT_MATERIALS)[number]["id"];
export type BotFaceId = (typeof BOT_FACES)[number]["id"];

export interface BotAppearance {
  body: BotBodyId;
  color: BotColorId;
  material: BotMaterialId;
  face: BotFaceId;
}

/** Where both create and edit start until a choice is saved: the first option of each group. */
export const DEFAULT_BOT_APPEARANCE: BotAppearance = {
  body: BOT_BODIES[0].id,
  color: BOT_COLORS[0].id,
  material: BOT_MATERIALS[0].id,
  face: BOT_FACES[0].id,
};

export function botColorValue(id: BotColorId): string {
  return BOT_COLORS.find((color) => color.id === id)?.value ?? BOT_COLORS[0].value;
}
