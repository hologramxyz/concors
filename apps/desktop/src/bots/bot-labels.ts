/** The workspaces named in plain words: "Marketing and Concors site". */
export function namesList(names: readonly string[]): string {
  return names.length > 1
    ? `${names.slice(0, -1).join(", ")} and ${names.at(-1) ?? ""}`
    : (names[0] ?? "no workspace");
}

/** Where an access card's item ID says it belongs: `bot-access:<bot>:<request>`. */
export function accessCardIds(itemId: string): { botId: string; accessId: string } | null {
  const match = /^bot-access:([0-9a-f-]{36}):([0-9a-f-]{36})$/.exec(itemId);
  const [, botId, accessId] = match ?? [];
  return botId && accessId ? { botId, accessId } : null;
}
