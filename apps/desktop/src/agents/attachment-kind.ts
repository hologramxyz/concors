import { isPreviewableImage } from "./attachment-cache";
import { mediaType } from "./use-media-source";

/**
 * How the chat shows a file an agent attached, decided from its name and type alone so nothing is
 * read to choose. A `file` is one Concors cannot show: it is saved when pressed, with no dialog
 * in between.
 */
export type AttachmentKind = "page" | "image" | "video" | "audio" | "document" | "file";

/**
 * The type of a picture that was kept without one, from its name: files an agent linked were
 * once all saved as plain bytes, and those replies should show their pictures too.
 */
export function imageMime(file: { name: string; mime: string }): string | null {
  if (isPreviewableImage(file.mime)) return file.mime;
  if (file.mime && file.mime !== "application/octet-stream") return null;
  const extension = /\.(png|jpe?g|webp|gif)$/i.exec(file.name)?.[1]?.toLowerCase();
  if (!extension) return null;
  return extension === "jpg" ? "image/jpeg" : `image/${extension}`;
}

export function attachmentKind(file: { name: string; mime: string }): AttachmentKind {
  if (file.mime === "text/html") return "page";
  if (imageMime(file)) return "image";
  const media = mediaType(file);
  if (media) return media.startsWith("video/") ? "video" : "audio";
  if (
    file.mime === "application/pdf" ||
    /\.pdf$/i.test(file.name) ||
    file.mime.startsWith("text/") ||
    ["application/json", "application/xml"].includes(file.mime)
  )
    return "document";
  return "file";
}

/** The first page in a reply runs in place; the others are a row each, opened on demand. */
export function firstPageIndex(attachments: readonly { name: string; mime: string }[] = []) {
  return attachments.findIndex((attachment) => attachmentKind(attachment) === "page");
}
