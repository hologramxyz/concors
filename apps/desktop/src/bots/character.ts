import {
  BOT_LOOK_COLORS,
  BOT_LOOK_FACES,
  BOT_LOOK_TEXTURES,
  BotLookSchema,
  type BotLook,
} from "@concors/protocol";

/*
 * Which of Dekid's characters a bot wears. A bot made in New bot keeps the one picked there
 * (`bot.look`); any other bot gets one chosen from its id, so the same bot looks the same in the
 * sidebar, its pane, direct messages and on the phone, on every device, with nothing stored.
 * Yellow is Supervisor's, so a chosen character is never yellow.
 *
 * In direct messages a bot is known by what the control plane keeps of it: its id and `color`.
 * The app sends its character there as `color` ("olive-fuzzy-plate"), which the control plane
 * stores as given, so everyone in the conversation sees the character its owner sees.
 */

export const SUPERVISOR_LOOK: BotLook = { color: "yellow", texture: "smooth", face: "pupils" };

/** The colours a bot can be given; Supervisor keeps yellow. */
export const BOT_CHARACTER_COLORS = BOT_LOOK_COLORS.filter((color) => color !== "yellow");

/** FNV-1a: small, stable across devices and runs, and spread well enough for a handful of bots. */
function hash(text: string): number {
  let value = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    value ^= text.charCodeAt(index);
    value = Math.imul(value, 0x01000193) >>> 0;
  }
  return value;
}

/** The character for a bot that has none of its own: the same for the same id, always. */
export function characterFor(seed: string): BotLook {
  const value = hash(seed);
  return {
    color: BOT_CHARACTER_COLORS[value % BOT_CHARACTER_COLORS.length] ?? "blue",
    texture: BOT_LOOK_TEXTURES[(value >>> 8) % BOT_LOOK_TEXTURES.length] ?? "smooth",
    face: BOT_LOOK_FACES[(value >>> 16) % BOT_LOOK_FACES.length] ?? "pupils",
  };
}

/** What a bot wears: Supervisor its own, a picked character, or the one its id chooses. */
export function botLook(bot: {
  id: string;
  look?: BotLook | undefined;
  supervisor?: true | undefined;
}) {
  if (bot.supervisor) return SUPERVISOR_LOOK;
  return bot.look ?? characterFor(bot.id);
}

/** "olive-fuzzy-plate", as a bot's `color` in direct messages carries it. */
export function lookKey(look: BotLook): string {
  return `${look.color}-${look.texture}-${look.face}`;
}

export function parseLookKey(text: string | null | undefined): BotLook | null {
  const [color, texture, face, ...rest] = (text ?? "").split("-");
  if (rest.length) return null;
  const parsed = BotLookSchema.safeParse({ color, texture, face });
  return parsed.success ? parsed.data : null;
}

/**
 * A bot in a direct message: the character its owner's app sent, else the one its id chooses (a
 * bot added before characters, whose `color` is a palette name), else one from its name.
 */
export function memberLook(member: {
  botId?: string | undefined;
  color?: string | null | undefined;
  name: string;
}): BotLook {
  return parseLookKey(member.color) ?? characterFor(member.botId ?? member.name);
}

/** A fresh character for New bot's Shuffle: a colour no other bot wears yet, when one is left. */
export function shuffleLook(taken: readonly string[], random: () => number = Math.random): BotLook {
  const free = BOT_CHARACTER_COLORS.filter((color) => !taken.includes(color));
  const pick = <T>(items: readonly T[], fallback: T): T =>
    items[Math.floor(random() * items.length)] ?? fallback;
  return {
    color: pick(free.length ? free : BOT_CHARACTER_COLORS, "blue"),
    texture: pick(BOT_LOOK_TEXTURES, "smooth"),
    face: pick(BOT_LOOK_FACES, "pupils"),
  };
}
