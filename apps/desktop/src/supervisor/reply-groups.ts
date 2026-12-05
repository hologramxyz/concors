/** What a bot's own chat draws in order: the person's messages, and the bot's groups between them. */
export type ChatBlock<T> =
  | { kind: "user"; item: T }
  /** `key` stays the same while the group grows, so its character stays mounted. */
  | { kind: "group"; key: string; items: T[] };

/**
 * A bot's chat as groups: everything the bot sends between two messages from the person (reply
 * text, tool steps, notices) is one group, named by the person's message before it ("start" before
 * the first). `open`: the chat is in a turn the view has nothing of yet, so the last message ends
 * in an empty group, which holds the live line.
 */
export function replyGroups<T extends { id: string; kind: string }>(
  view: readonly T[],
  open: boolean,
): ChatBlock<T>[] {
  const blocks: ChatBlock<T>[] = [];
  let group: Extract<ChatBlock<T>, { kind: "group" }> | null = null;
  let after = "start";
  for (const item of view) {
    if (item.kind === "user") {
      blocks.push({ kind: "user", item });
      group = null;
      after = item.id;
      continue;
    }
    if (!group) {
      group = { kind: "group", key: `group:${after}`, items: [] };
      blocks.push(group);
    }
    group.items.push(item);
  }
  if (open && !group) blocks.push({ kind: "group", key: `group:${after}`, items: [] });
  return blocks;
}

/** A finished turn's own "Worked for" line (a turn with no reply to carry it). */
export function isWorkedFor(item: {
  id: string;
  kind: string;
  turnId?: string;
  status?: string;
  text?: string;
}) {
  return (
    item.kind === "system" &&
    item.id === `turn:${item.turnId}` &&
    item.status === "completed" &&
    /^\d+s$/.test(item.text ?? "")
  );
}
