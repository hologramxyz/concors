/** The roles with their own welcome and quick actions, which the bot dialog also offers as name picks; any other text is a custom role. */
export const BOT_ROLES = ["Engineer", "Designer", "Reviewer", "Writer"] as const;
export type BotRole = (typeof BOT_ROLES)[number];

/** Which offered role a bot's role is, ignoring case and spaces around it; null for a custom one. */
export function botRole(role: string | undefined): BotRole | null {
  const text = role?.trim().toLowerCase();
  return BOT_ROLES.find((choice) => choice.toLowerCase() === text) ?? null;
}

const INTRODUCTIONS: Record<BotRole, string> = {
  Engineer: "I build features and fix bugs, and I come back to you when something needs your call.",
  Designer: "I polish screens and check them against your design rules.",
  Reviewer: "I read changes and tell you what's wrong before you merge.",
  Writer: "I keep docs, release notes and READMEs up to date.",
};

/**
 * What an empty bot chat shows first, as the bot's own message: fixed text from the app, never a
 * model reply and never sent. Null `name` is the original Supervisor.
 */
export function botWelcome(name: string | null, role: string | undefined): string {
  if (name === null)
    return "Hi, I'm your Supervisor. I hand work to your chats, watch them, and bring back what needs you.";
  const known = botRole(role);
  const custom = role?.trim();
  const rest = known
    ? INTRODUCTIONS[known]
    : custom
      ? `${custom[0]?.toUpperCase() ?? ""}${custom.slice(1)}${/[.!?]$/.test(custom) ? "" : "."}`
      : "";
  return rest ? `Hi, I'm ${name}. ${rest}` : `Hi, I'm ${name}.`;
}
