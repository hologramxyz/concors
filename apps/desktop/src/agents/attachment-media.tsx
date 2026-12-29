import { useState } from "react";
import type { AgentAttachment } from "@concors/protocol";
import { useMediaSource } from "./use-media-source";

export function SentMedia({ file, type }: { file: AgentAttachment; type: string }) {
  const url = useMediaSource(file, type);
  return url ? (
    <MediaPlayer url={url} video={type.startsWith("video/")} name={file.name} />
  ) : (
    <p role="status">Loading attachment…</p>
  );
}

export function MediaPlayer({ url, video, name }: { url: string; video: boolean; name: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <p role="alert">This device couldn’t play the file.</p>;
  return video ? (
    <video
      controls
      playsInline
      preload="metadata"
      src={url}
      aria-label={name}
      onError={() => setFailed(true)}
      className="mx-auto max-h-[calc(100dvh-9rem)] max-w-full"
    />
  ) : (
    <audio
      controls
      preload="metadata"
      src={url}
      aria-label={name}
      onError={() => setFailed(true)}
      className="mx-auto w-full max-w-lg"
    />
  );
}
