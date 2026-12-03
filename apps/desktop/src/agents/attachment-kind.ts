/**
 * What an attachment stands for, by its MIME type. Context brought along from a channel
 * (channels/start-chat.ts) is Markdown whose `variant` names it: a thread, a link, a chat, or a
 * file a chat changed. Anything else is a plain file.
 */
export type AttachmentKind = "thread" | "link" | "chat" | "changed-file" | "file";

export function attachmentKind(mime: string): AttachmentKind {
  const [type, ...parameters] = mime.split(";").map((part) => part.trim().toLowerCase());
  if (type !== "text/markdown") return "file";
  const variant = parameters.find((p) => p.startsWith("variant="))?.slice("variant=".length);
  switch (variant) {
    case "concors-thread":
      return "thread";
    case "concors-link":
      return "link";
    case "concors-chat":
      return "chat";
    case "concors-file":
      return "changed-file";
    default:
      return "file";
  }
}
