import type { AgentConversation, AgentItem } from "@concors/protocol";
import { isPreviewableImage } from "@/agents/attachment-cache";

const MAX_HISTORY_PAGES = 5;

export type TaskImages = ReturnType<typeof previewImages>;

export async function readTaskImages(
  id: string,
  turnId: string,
  readPage: (before: number) => Promise<Pick<AgentConversation, "items" | "hasMore"> | undefined>,
  names?: readonly string[],
) {
  const images: TaskImages = [];
  const requested = names && [...new Set(names)];
  if (requested?.length === 0) return [];
  // An explicit history cursor reads saved messages without waking a dormant agent.
  let before = Number.MAX_SAFE_INTEGER;
  for (let page = 0; page < MAX_HISTORY_PAGES; page++) {
    const conversation = await readPage(before);
    if (!conversation) return;
    const { items, hasMore } = conversation;
    const turn = items.filter((item) => item.sessionId === id && item.turnId === turnId);
    images.unshift(...previewImages(turn, requested));
    const first = items[0]?.position;
    if (
      (requested
        ? requested.every((name) => images.some((file) => file.attachment.name === name))
        : images.length >= 3) ||
      !hasMore ||
      first === undefined ||
      first >= before ||
      turn.some((item) => item.kind === "user" && item.id.startsWith("prompt:"))
    )
      break;
    before = first;
  }
  // Match only stored references from this turn. The agent never supplies a path to open.
  if (requested)
    return requested.slice(0, 3).flatMap((name) => {
      const file = images.findLast(({ attachment }) => attachment.name === name);
      return file ? [file] : [];
    });
  return images.slice(-3);
}

function previewImages(items: AgentItem[], names?: readonly string[]) {
  return items
    .filter((item) => item.status === "completed")
    .flatMap((item) =>
      (item.attachments ?? []).flatMap((attachment, index) =>
        (names ? names.includes(attachment.name) : isPreviewableImage(attachment.mime))
          ? [{ item, attachment, index }]
          : [],
      ),
    );
}
