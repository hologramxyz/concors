import { useContext, useEffect, useState } from "react";
import type { AgentInfo } from "@concors/protocol";
import { ImageThumbnail } from "@/agents/attachment-preview";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { readTaskImages, type TaskImages } from "./task-images";

export function TaskMedia({ agent }: { agent: AgentInfo }) {
  const connection = useContext(TerminalConnectionContext);
  const { id, turnId, status } = agent;
  const [loaded, setLoaded] = useState<{
    connection: typeof connection;
    turnId: string;
    images: TaskImages;
  }>();
  useEffect(() => {
    if (!connection || connection.state.status !== "ready" || !turnId) return;
    let current = true;
    const read = async () => {
      const images = await readTaskImages(id, turnId, async (before) => {
        const { outcome } = await connection.requestAgent(
          { kind: "read", sessionId: id, before },
          crypto.randomUUID(),
        );
        return current && outcome.status === "ok" ? outcome.conversation : undefined;
      });
      if (current && images) setLoaded({ connection, turnId, images });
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
