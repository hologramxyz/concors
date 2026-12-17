import { useContext, useEffect, useState } from "react";
import { Download, RefreshCw } from "lucide-react";
import { FILE_RANGE_DOWNLOAD_CAPABILITY } from "@concors/protocol";
import { CompactLayoutContext } from "@/components/compact-layout";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { Button } from "@/components/ui/button";
import { canSaveFiles, saveFile } from "@/tauri";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import type { OpenFile } from "./context";
import { downloadProjectFile, FileTooLargeError, projectFileStat } from "./download";
import { formatSize } from "./file-size";
import { audioMime, videoMime } from "./preview-kind";
import { useFileRequest } from "./use-file-request";
import { VideoCache } from "./video-cache";

/** The most a video tab holds in memory; a phone's webview is killed long before a computer's. */
const MAX_VIDEO_BYTES = 512 * 1024 * 1024;
const MAX_COMPACT_VIDEO_BYTES = 128 * 1024 * 1024;
/** What the videos kept for coming back to may hold together, as much as one may on its own. */
let cacheBudget = MAX_VIDEO_BYTES;
const caches = new WeakMap<object, VideoCache>();
function videoCache(machine: object) {
  let cache = caches.get(machine);
  if (!cache) caches.set(machine, (cache = new VideoCache(() => cacheBudget)));
  return cache;
}

type Loaded =
  | { attempt: number; status: "ready"; url: string; size: number }
  | { attempt: number; status: "too-large"; size: number }
  | { attempt: number; status: "failed"; message: string };

/**
 * A read-only tab that plays a video. The machine may be far away and only sends files in pieces
 * over its connection, so the whole file comes first, with progress, and plays from memory. That
 * bounds what can be shown, but needs nothing the app's connection does not already carry.
 * Which formats play is up to each platform's webview, so failure is an ordinary outcome here.
 */
export function PlaybackFileTab({ file, kind }: { file: OpenFile; kind: "video" | "audio" }) {
  const connection = useContext(TerminalConnectionContext);
  const compact = useContext(CompactLayoutContext);
  const { available, capabilities } = useFileRequest(file);
  const supported = capabilities.includes(FILE_RANGE_DOWNLOAD_CAPABILITY);
  const ready = available && supported && !!connection;
  const { target } = file.document;
  const { directory } = file;
  const [attempt, setAttempt] = useState(0);
  const [progress, setProgress] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [unplayable, setUnplayable] = useState(false);
  const [saving, setSaving] = useState<number | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const maxBytes = compact ? MAX_COMPACT_VIDEO_BYTES : MAX_VIDEO_BYTES;
  const name = file.path.split("/").pop() ?? file.path;
  const mime = (kind === "audio" ? audioMime(file.path) : videoMime(file.path)) ?? "";

  useEffect(() => {
    if (!ready || !connection) return;
    cacheBudget = maxBytes;
    const abort = new AbortController();
    // Kept per machine and file, so switching back to the tab, or opening the file again, plays
    // the copy already read. Reload reads the file again.
    const cache = videoCache(connection);
    const key = JSON.stringify([target.projectId, directory, target.path]);
    if (attempt > 0) cache.drop(key);
    let shown: string | null = null;
    const show = (url: string, size: number) => {
      if (shown) cache.release(shown);
      shown = url;
      setUnplayable(false);
      setLoaded({ attempt, status: "ready", url, size });
    };
    const read = () => {
      let stat: { size: number; modified: number } | undefined;
      setProgress(0);
      downloadProjectFile(connection, { ...target, directory }, setProgress, {
        signal: abort.signal,
        maxBytes,
        onStat: (value) => (stat = value),
      }).then(
        (bytes) => {
          if (abort.signal.aborted) return;
          const url = URL.createObjectURL(
            new Blob([bytes as Uint8Array<ArrayBuffer>], { type: mime }),
          );
          cache.put(key, url, stat ?? { size: bytes.length, modified: -1 });
          show(url, bytes.length);
        },
        (cause: unknown) => {
          if (abort.signal.aborted) return;
          setLoaded(
            cause instanceof FileTooLargeError
              ? { attempt, status: "too-large", size: cause.size }
              : {
                  attempt,
                  status: "failed",
                  message: cause instanceof Error ? cause.message : "Could not open this file.",
                },
          );
        },
      );
    };
    const cached = cache.take(key);
    if (!cached) read();
    else {
      show(cached.url, cached.size);
      // Plays at once, and is read again only if the file changed since, which one byte tells.
      projectFileStat(connection, { ...target, directory }).then(
        (stat) => {
          if (abort.signal.aborted) return;
          if (stat?.size === cached.size && stat.modified === cached.modified) return;
          cache.drop(key);
          read();
        },
        () => {
          if (abort.signal.aborted) return;
          cache.drop(key);
          read();
        },
      );
    }
    return () => {
      // Closing a tab halfway stops the transfer; what was asked for is not read for nothing.
      abort.abort();
      if (shown) cache.release(shown);
    };
  }, [ready, connection, target, directory, attempt, maxBytes, mime]);

  const current = loaded?.attempt === attempt ? loaded : null;
  const busy = ready && !current;
  const save =
    connection && canSaveFiles
      ? async () => {
          setSaving(0);
          setSaveError(null);
          try {
            await saveFile({
              name,
              mime: mime || "application/octet-stream",
              data: await downloadProjectFile(connection, { ...target, directory }, setSaving),
            });
          } catch (cause) {
            setSaveError(cause instanceof Error ? cause.message : "Could not download this file.");
          } finally {
            setSaving(null);
          }
        }
      : null;
  const error = current?.status === "failed" ? current.message : saveError;
  return (
    <section
      aria-label={`File ${file.path}`}
      className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden border-t"
    >
      <div
        data-file-toolbar
        className="flex shrink-0 flex-wrap items-center gap-1.5 border-b px-3 py-2"
      >
        <span
          data-file-path
          title={`${file.directory}/${file.path}`}
          className="min-w-20 flex-1 truncate font-mono text-ui text-muted-foreground"
        >
          {file.path}
        </span>
        {save && (
          <SidebarTooltip place="title-bar" content="Download" disabled={!ready || saving !== null}>
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label={
                saving === null ? `Download ${kind}` : `Downloading ${Math.round(saving * 100)}%`
              }
              disabled={!ready || saving !== null}
              onClick={() => void save()}
            >
              <Download />
            </Button>
          </SidebarTooltip>
        )}
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label="Reload file from disk"
          disabled={!ready || busy}
          onClick={() => {
            setProgress(0);
            setAttempt((value) => value + 1);
          }}
        >
          <RefreshCw />
        </Button>
      </div>
      {!available && (
        <p role="status" className="border-b px-3 py-2 text-ui text-muted-foreground">
          Disconnected. Reconnect to this machine to open this file.
        </p>
      )}
      {error && (
        <p role="alert" className="border-b px-3 py-2 text-ui text-destructive">
          {error}
        </p>
      )}
      <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden bg-muted/50">
        {available && !supported ? (
          <Message>
            This machine’s Concors service is too old to preview{" "}
            {kind === "audio" ? "audio" : "videos"}. Update it from Machines, then reopen this file.
          </Message>
        ) : current?.status === "ready" && !unplayable && kind === "audio" ? (
          <div className="flex w-full items-center justify-center p-4">
            <audio
              key={current.url}
              src={current.url}
              controls
              preload="metadata"
              aria-label={`Audio ${name}`}
              onError={() => setUnplayable(true)}
              className="w-full max-w-lg"
            />
          </div>
        ) : current?.status === "ready" && !unplayable ? (
          <video
            key={current.url}
            src={current.url}
            controls
            playsInline
            // The whole file is already in memory, so loading it costs nothing. WebKit (the Mac
            // and iPhone webviews) also draws no frame of a video nobody has played or moved, so
            // stepping to its first instant shows that frame instead of an empty box.
            preload="auto"
            onLoadedMetadata={(event) => {
              if (event.currentTarget.currentTime === 0) event.currentTarget.currentTime = 0.001;
            }}
            aria-label={`Video ${name}`}
            onError={() => setUnplayable(true)}
            // Fills the tab whatever the clip's own size, as a player fills its window, keeping
            // its shape: a small or low-resolution clip is scaled up rather than left in a frame.
            className="block h-full w-full bg-black object-contain"
          />
        ) : current?.status === "ready" ? (
          <Message>
            This {kind} can’t play here: this device may not support its format, or the file may be
            damaged.
            {save ? " Download it to open it in another app." : ""}
          </Message>
        ) : current?.status === "too-large" ? (
          <Message>
            This {kind} is {formatSize(current.size)}, too large to preview here (the limit is{" "}
            {formatSize(maxBytes)}).{save ? " Download it to open it in another app." : ""}
          </Message>
        ) : current?.status === "failed" ? (
          <Message>Choose another file or retry with Reload.</Message>
        ) : (
          <Message>
            {busy ? `Reading ${kind}… ${Math.round(progress * 100)}%` : "Waiting for the machine…"}
          </Message>
        )}
      </div>
      <div className="shrink-0 border-t px-3 py-1 font-mono text-xs text-muted-foreground">
        Read-only preview{current && "size" in current ? `, ${formatSize(current.size)}` : ""}
      </div>
    </section>
  );
}

function Message({ children }: { children: React.ReactNode }) {
  return (
    <p role="status" className="p-4 text-sm text-muted-foreground">
      {children}
    </p>
  );
}
