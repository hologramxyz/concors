import { useContext, useEffect, useState } from "react";
import type { AgentInfo, AgentItem } from "@concors/protocol";
import { isPreviewableImage } from "@/agents/attachment-cache";
import { ImageThumbnail } from "@/agents/attachment-preview";
import { TerminalConnectionContext } from "@/terminal/connection-context";

export function TaskMedia({ agent }: { agent: AgentInfo }) {
  const connection = useContext(TerminalConnectionContext);
  const { id, turnId, status } = agent;
  const [loaded, setLoaded] = useState<{
    connection: typeof connection;
    turnId: string;
    images: ReturnType<typeof previewImages>;
  }>();
  useEffect(() => {
    if (!connection || connection.state.status !== "ready" || !turnId) return;
    let current = true;
    const read = async () => {
      const images: ReturnType<typeof previewImages> = [];
      // An explicit history cursor reads saved messages without waking a dormant agent.
      let before = Number.MAX_SAFE_INTEGER;
      while (current) {
        const { outcome } = await connection.requestAgent(
          { kind: "read", sessionId: id, before },
          crypto.randomUUID(),
        );
        if (!current || outcome.status !== "ok") return;
        const { items, hasMore } = outcome.conversation;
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
      if (current) setLoaded({ connection, turnId, images: images.slice(-3) });
    };
    void read().catch(() => undefined);
    return () => {
      current = false;
    };
  }, [connection, id, status, turnId]);
  const images =
    loaded && loaded.connection === connection && loaded.turnId === turnId ? loaded.images : [];
  if (!images.length) return null;
  return (
    <div aria-label="Task attachments" role="group" className="flex flex-wrap gap-ds-3">
      {images.map(({ item, attachment, index }) => (
        <figure key={JSON.stringify([item.id, index])} className="grid min-w-0 gap-ds-1">
          <ImageThumbnail item={item} attachment={attachment} index={index} />
          <figcaption className="text-xs wrap-anywhere text-fg-secondary">
            {attachment.name}
          </figcaption>
        </figure>
      ))}
    </div>
  );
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
