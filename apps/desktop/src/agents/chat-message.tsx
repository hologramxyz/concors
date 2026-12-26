import { memo, type ReactNode } from "react";
import type { AgentItem } from "@concors/protocol";
import { AgentMarkdown, CopyButton } from "./markdown";
import { MessageAttachments } from "./attachment-preview";

// Live snapshots refresh the fork controls, even for earlier unchanged replies.
const ReplyMarkdown = memo(AgentMarkdown);

/** One layout for a local turn and its read-only channel view. Only the local
 * form has a real item that can resolve attachments on this machine. */
export const ChatMessage = memo(function ChatMessage({
  kind,
  text,
  item,
  copy,
  children,
  actions,
}: {
  kind: "user" | "assistant";
  text: string;
  item?: AgentItem;
  copy: boolean;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <article
      className={
        kind === "user"
          ? "mobile-user-bubble ml-auto w-fit max-w-[90%] rounded-2xl bg-raised-fill px-4 py-3"
          : "py-1"
      }
    >
      {children}
      {item && kind === "user" && <MessageAttachments item={item} className="mb-2" />}
      <div className="chat-markdown break-words">
        {kind === "user" ? (
          <p className="whitespace-pre-wrap">{text}</p>
        ) : (
          <ReplyMarkdown {...(item ? { item } : { shared: true })}>{text}</ReplyMarkdown>
        )}
      </div>
      {(copy || actions) && (
        <div className="mt-2 flex items-center gap-2">
          {copy && <CopyButton text={text} />}
          {actions}
        </div>
      )}
    </article>
  );
});
