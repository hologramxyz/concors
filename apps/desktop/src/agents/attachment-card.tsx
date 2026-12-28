import { useState } from "react";
import {
  File,
  FileArchive,
  FileCode,
  FileImage,
  FileText,
  FileSpreadsheet,
  Music,
  Play,
  Presentation,
  Video,
} from "lucide-react";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { formatSize } from "@/files/file-size";
import { previewKind } from "@/files/preview-kind";
import { MediaPlayer } from "./attachment-media";
import { mediaType, useMediaSource } from "./use-media-source";
import { isUpload, localFile, type DraftAttachment } from "./attachment-uploads";

function FileIcon({ file }: { file: DraftAttachment }) {
  const props = {
    "aria-hidden": true,
    className: "size-ds-icon-lg shrink-0 text-muted-foreground",
  };
  const type = mediaType(file);
  if (type) return type.startsWith("video/") ? <Video {...props} /> : <Music {...props} />;
  const kind = previewKind(file.name);
  if (file.mime.startsWith("image/") || kind === "image" || kind === "extra-image")
    return <FileImage {...props} />;
  if (kind === "spreadsheet" || /\.(csv|tsv)$/i.test(file.name))
    return <FileSpreadsheet {...props} />;
  if (/\.(zip|tar|gz|7z|rar|bz2|xz)$/i.test(file.name)) return <FileArchive {...props} />;
  if (/\.(pptx?|key|odp)$/i.test(file.name)) return <Presentation {...props} />;
  if (/\.(js|jsx|ts|tsx|py|json|html|css|rs|go|xml|sh|sql)$/i.test(file.name))
    return <FileCode {...props} />;
  if (kind === "document" || kind === "pdf" || file.mime.startsWith("text/"))
    return <FileText {...props} />;
  return <File {...props} />;
}

function clock(seconds: number) {
  return Math.floor(seconds / 60) + ":" + String(Math.floor(seconds % 60)).padStart(2, "0");
}

/** Keep the extension in view even when the name has to give way. */
export function AttachmentCard({
  file,
  error,
}: {
  file: DraftAttachment;
  error?: string | undefined;
}) {
  const type = mediaType(file);
  const video = type?.startsWith("video/");
  const source = useMediaSource(isUpload(file) ? localFile(file.id) : file, type);
  const [failed, setFailed] = useState<string | null>(null);
  const [duration, setDuration] = useState<number>();
  const playable = source && source !== failed && !error;
  const extension = file.name.match(/^.+(\.[a-z0-9]{1,10})$/i)?.[1] ?? "";
  const size = isUpload(file)
    ? file.size
    : Math.floor((file.data.replace(/=+$/, "").length * 3) / 4);
  const contents = (
    <>
      {playable ? (
        <span className="relative grid size-ds-8 shrink-0 place-items-center overflow-hidden rounded-ds-sm bg-background">
          {video ? (
            <video
              muted
              playsInline
              aria-hidden="true"
              preload="metadata"
              src={source}
              className="absolute inset-0 size-full object-cover"
              onLoadedMetadata={({ currentTarget: media }) => {
                // Seek just into the clip to expose a frame in WebKit without starting playback.
                if (!media.videoWidth) {
                  setFailed(source);
                  return;
                }
                setDuration(media.duration);
                media.currentTime = 0.001;
              }}
              onError={() => setFailed(source)}
            />
          ) : (
            <audio
              aria-hidden="true"
              preload="metadata"
              src={source}
              onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
              onError={() => setFailed(source)}
            />
          )}
          <span className="relative grid size-(--ds-size-control-sm) place-items-center rounded-full bg-background/80">
            <Play className="size-ds-icon-xs fill-current" aria-hidden="true" />
          </span>
        </span>
      ) : (
        <FileIcon file={file} />
      )}
      <span className="min-w-0 flex-1">
        <span className="flex text-ui leading-tight font-medium">
          <span className="truncate">
            {extension ? file.name.slice(0, -extension.length) : file.name}
          </span>
          <span className="max-w-full shrink-0 truncate">{extension}</span>
        </span>
        <span
          className={`block truncate text-xs leading-tight ${error ? "text-destructive" : "text-muted-foreground"}`}
        >
          {error ? (
            "Upload failed"
          ) : (
            <>
              {playable && duration !== undefined && Number.isFinite(duration) && (
                <span className="mr-ds-2">{clock(duration)}</span>
              )}
              {formatSize(size)}
            </>
          )}
        </span>
      </span>
    </>
  );
  const style =
    "flex h-full min-w-0 flex-1 items-center gap-ds-2 overflow-hidden rounded-lg px-ds-2 text-left";
  if (!playable)
    return (
      <SidebarTooltip place="above" content={error ?? file.name}>
        <div className={style}>{contents}</div>
      </SidebarTooltip>
    );
  return (
    <Dialog>
      <SidebarTooltip place="above" content={file.name}>
        <DialogTrigger asChild>
          <button
            type="button"
            className={
              style +
              " hover:bg-fill-hover focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset"
            }
            aria-label={"Preview " + file.name}
          >
            {contents}
          </button>
        </DialogTrigger>
      </SidebarTooltip>
      <DialogContent size={video ? "media" : "default"} closeLabel="Close preview">
        <DialogHeader>
          <DialogTitle className="truncate">{file.name}</DialogTitle>
          <DialogDescription className="sr-only">Attached to your draft.</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <MediaPlayer name={file.name} url={source} video={!!video} />
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
