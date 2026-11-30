/** The roles the New bot dialog offers; any other text is a custom role. */
export const BOT_ROLES = ["Engineer", "Designer", "Reviewer", "Writer"] as const;
export type BotRole = (typeof BOT_ROLES)[number];

/** Which offered role a bot's role is, ignoring case and spaces around it; null for a custom one. */
export function botRole(role: string | undefined): BotRole | null {
  const text = role?.trim().toLowerCase();
  return BOT_ROLES.find((choice) => choice.toLowerCase() === text) ?? null;
}
