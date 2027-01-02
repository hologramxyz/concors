import { botInstruction } from "./bot-instruction";
import { memo, useRef, type ReactNode } from "react";
import { useFreshText } from "@/team/fresh-text";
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
  written = false,
  children,
  actions,
}: {
  kind: "user" | "assistant";
  text: string;
  item?: AgentItem;
  copy: boolean;
  /** Whether `text` is a reply being written out: what it grows by fades in (useFreshText). */
  written?: boolean;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  const words = useRef<HTMLDivElement>(null);
  useFreshText(words, text, written);
  // A bot's instruction carries lines for the coding agent around what the host wrote.
  const sent = kind === "user" ? botInstruction(text) : null;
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
      <div ref={words} className="chat-markdown break-words">
        {kind === "user" ? (
          sent ? (
            <>
              <p className="text-xs text-fg-secondary">From @{sent.bot}</p>
              <p className="whitespace-pre-wrap">{sent.note}</p>
            </>
          ) : (
            <p className="whitespace-pre-wrap">{text}</p>
          )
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
