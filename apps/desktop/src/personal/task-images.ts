import type { AgentConversation, AgentItem } from "@concors/protocol";
import { isPreviewableImage } from "@/agents/attachment-cache";

const MAX_HISTORY_PAGES = 5;

export type TaskImages = ReturnType<typeof previewImages>;

export async function readTaskImages(
  id: string,
  turnId: string,
  readPage: (before: number) => Promise<Pick<AgentConversation, "items" | "hasMore"> | undefined>,
) {
  const images: TaskImages = [];
  // An explicit history cursor reads saved messages without waking a dormant agent.
  let before = Number.MAX_SAFE_INTEGER;
  for (let page = 0; page < MAX_HISTORY_PAGES; page++) {
    const conversation = await readPage(before);
    if (!conversation) return;
    const { items, hasMore } = conversation;
    const turn = items.filter((item) => item.sessionId === id && item.turnId === turnId);
    images.unshift(...previewImages(turn));
    const first = items[0]?.position;
    if (
      images.length >= 3 ||
      !hasMore ||
      first === undefined ||
      first >= before ||
      turn.some((item) => item.kind === "user" && item.id.startsWith("prompt:"))
    )
      break;
    before = first;
  }
  return images.slice(-3);
}

function previewImages(items: AgentItem[]) {
  return items
    .filter((item) => item.status === "completed")
    .flatMap((item) =>
      (item.attachments ?? []).flatMap((attachment, index) =>
        isPreviewableImage(attachment.mime) ? [{ item, attachment, index }] : [],
      ),
    );
}
