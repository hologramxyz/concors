import { useContext, useEffect, useState } from "react";
import type { AgentInfo } from "@concors/protocol";
import { isPreviewableImage } from "@/agents/attachment-cache";
import { AttachmentPreview, ImageThumbnail } from "@/agents/attachment-preview";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { readTaskImages, type TaskImages } from "./task-images";

export function TaskMedia({
  agent,
  names,
}: {
  agent: AgentInfo;
  names?: readonly string[] | undefined;
}) {
  const connection = useContext(TerminalConnectionContext);
  const { id, turnId, status } = agent;

  const [loaded, setLoaded] = useState<{
    connection: typeof connection;
    turnId: string;
    names: readonly string[] | undefined;
    images: TaskImages;
  }>();
  useEffect(() => {
    if (!connection || connection.state.status !== "ready" || !turnId) return;
    let current = true;
    const read = async () => {
      const images = await readTaskImages(
        id,
        turnId,
        async (before) => {
          const { outcome } = await connection.requestAgent(
            { kind: "read", sessionId: id, before },
            crypto.randomUUID(),
          );
          return current && outcome.status === "ok" ? outcome.conversation : undefined;
        },
        names,
      );
      if (current && images) setLoaded({ connection, turnId, names, images });
    };
    void read().catch(() => undefined);
    return () => {
      current = false;
    };
  }, [connection, id, status, turnId, names]);
  const images =
    loaded && loaded.connection === connection && loaded.turnId === turnId && loaded.names === names
      ? loaded.images
      : [];
  if (!images.length) return null;
  return (
    <div aria-label="Task attachments" role="group" className="flex flex-wrap gap-ds-3">
      {images.map(({ item, attachment, index }) =>
        isPreviewableImage(attachment.mime) ? (
          <figure key={JSON.stringify([item.id, index])} className="grid min-w-0 gap-ds-1">
            <ImageThumbnail item={item} attachment={attachment} index={index} />
            <figcaption className="text-xs wrap-anywhere text-fg-secondary">
              {attachment.name}
            </figcaption>
          </figure>
        ) : (
          <AttachmentPreview
            key={JSON.stringify([item.id, index])}
            item={item}
            attachment={attachment}
            index={index}
          />
        ),
      )}
    </div>
  );
}
