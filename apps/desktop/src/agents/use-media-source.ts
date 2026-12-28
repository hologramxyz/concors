import { useEffect, useState } from "react";
import { decodeBase64 } from "@/files/download";
import { audioMime, videoMime } from "@/files/preview-kind";
import type { AgentAttachment } from "@concors/protocol";

export function mediaType({ mime, name }: { mime: string; name: string }) {
  if (mime.startsWith("video/") || mime.startsWith("audio/")) return mime;
  if (mime && mime !== "application/octet-stream") return null;
  return videoMime(name) ?? audioMime(name);
}

/** Drafts can play the original local file without reading back an upload or encoding it. */
export function useMediaSource(file: Blob | AgentAttachment | null, type: string | null) {
  const [source, setSource] = useState<{ file: Blob | AgentAttachment; url: string }>();
  useEffect(() => {
    if (!file || !type) return;

    // Paint the shell before decoding a potentially large attachment from the chat.
    let url: string | undefined;
    const frame = requestAnimationFrame(() => {
      let blob: Blob;
      if (file instanceof Blob) {
        blob = file.type === type ? file : file.slice(0, file.size, type);
      } else {
        try {
          blob = new Blob([decodeBase64(file.data)], { type });
        } catch {
          // Invalid base64 follows the same fallback as an unreadable codec.
          blob = new Blob([], { type });
        }
      }
      url = URL.createObjectURL(blob);
      setSource({ file, url });
    });
    return () => {
      cancelAnimationFrame(frame);
      if (url) URL.revokeObjectURL(url);
    };
  }, [file, type]);
  return source?.file === file ? source.url : null;
}
