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
    items: AgentItem[];
  }>();
  useEffect(() => {
    if (!connection || connection.state.status !== "ready" || !turnId) return;
    let current = true;
    // An explicit history cursor reads saved messages without waking a dormant agent.
    void connection
      .requestAgent(
        { kind: "read", sessionId: id, before: Number.MAX_SAFE_INTEGER },
        crypto.randomUUID(),
      )
      .then(({ outcome }) => {
        if (current && outcome.status === "ok")
          setLoaded({ connection, turnId, items: outcome.conversation.items });
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [connection, id, status, turnId]);
  const items =
    loaded && loaded.connection === connection && loaded.turnId === turnId ? loaded.items : [];
  const images = items
    .filter(
      (item) => item.sessionId === id && item.turnId === turnId && item.status === "completed",
    )
    .flatMap((item) =>
      (item.attachments ?? []).flatMap((attachment, index) =>
        isPreviewableImage(attachment.mime) ? [{ item, attachment, index }] : [],
      ),
    )
    .slice(-3);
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
