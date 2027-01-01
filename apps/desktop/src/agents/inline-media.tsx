import { lazy, Suspense, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { Check, Download, File, FileCode, ImageOff, LoaderCircle } from "lucide-react";
import type { AgentAttachment, AgentItem } from "@concors/protocol";

import { Button } from "@/components/ui/button";
import { PageTabContext } from "@/files/context";
import { canFrameMcpApps, saveAttachment } from "@/tauri";
import { openDemo, pageTabs } from "@/tauri/open-page";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { PageBesideContext } from "./page-beside";
import { loadAttachment } from "./attachment-cache";
import { attachmentKind, firstPageIndex } from "./attachment-kind";
import { AttachmentPreview, InlineImage } from "./attachment-preview";
import { downloadName } from "./download-name";
import { demoDocument, staticDemo } from "./static-demo";
import { useMediaSource } from "./use-media-source";
import { useSave } from "./use-save";

/**
 * What an agent attached, shown in its reply where the link to it was written: a page runs in
 * place, an image and a video show at reading size, and a file Concors cannot show is a chip that
 * saves it. Everything is a span, since the link sits inside the reply's paragraph.
 */
interface Shown {
  item: AgentItem;
  attachment: { name: string; mime: string };
  index: number;
}

// The page frame comes with the page tab's chunk, which a chat without a page never needs.
const PageFrame = lazy(() =>
  import("@/files/page-tab").then((tab) => ({ default: tab.PageFrame })),
);

/** Media is as wide as the reply up to reading width, so a phone gets the whole message width. */
const MEDIA = "my-2 block w-full max-w-md overflow-hidden rounded-lg border";

/** The attached file, read once the reply is on screen. Not kept: only images are cached. */
function useAttachment({ item, index }: Shown, wanted = true) {
  const connection = useContext(TerminalConnectionContext);
  const [file, setFile] = useState<AgentAttachment | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  useEffect(() => {
    if (!wanted || file || !connection) return;
    let current = true;
    loadAttachment(connection, item.sessionId, item.id, index).then(
      (loaded) => current && setFile(loaded),
      (cause: unknown) =>
        current && setFailure(cause instanceof Error ? cause.message : "Could not load this file."),
    );
    return () => {
      current = false;
    };
  }, [wanted, connection, item.sessionId, item.id, index, file]);
  const load = async () => {
    if (file) return file;
    if (!connection) throw new Error("Reconnect to open this file.");
    return loadAttachment(connection, item.sessionId, item.id, index);
  };
  const error =
    failure ?? (wanted && !file && !connection ? "Reconnect to preview this file." : null);
  return { file, error, load };
}

function text(label: ReactNode): string {
  return typeof label === "string"
    ? label
    : Array.isArray(label)
      ? label.map(text).join("")
      : typeof label === "number"
        ? String(label)
        : "";
}

export function InlineAttachment({ label, ...shown }: Shown & { label: ReactNode }) {
  const { item, attachment, index } = shown;
  const kind = attachmentKind(attachment);
  const title = text(label).trim() || attachment.name;
  if (kind === "image")
    return (
      // Reading size, like the video: the page is the widest thing in a reply.
      <span data-inline-image className="block max-w-md">
        <InlineImage item={item} index={index} alt={title} />
      </span>
    );
  if (kind === "video" || kind === "audio")
    return <InlineMedia {...shown} video={kind === "video"} />;
  if (kind === "page")
    return <PageCard {...shown} title={title} live={firstPageIndex(item.attachments) === index} />;
  if (kind === "file") return <FileChip {...shown} />;
  // A PDF or text file still opens in its reader from the link.
  return <AttachmentPreview {...shown} label={label} />;
}

function InlineMedia({ video, ...shown }: Shown & { video: boolean }) {
  const { attachment } = shown;
  const { file, error } = useAttachment(shown);
  const type = file && (file.mime.startsWith(video ? "video/" : "audio/") ? file.mime : null);
  const url = useMediaSource(file, file ? (type ?? (video ? "video/mp4" : "audio/mpeg")) : null);
  const [failed, setFailed] = useState(false);
  const problem = error ?? (failed ? "This device couldn’t play the file." : null);
  if (problem || !url)
    return (
      <>
        <span
          data-inline-media={problem ? "failed" : "loading"}
          role={problem ? "img" : "status"}
          aria-label={problem ? `${attachment.name}: ${problem}` : `Loading ${attachment.name}`}
          className={`${MEDIA} flex ${video ? "h-40" : "h-12"} items-center justify-center bg-muted/60 text-muted-foreground ${problem ? "" : "animate-pulse motion-reduce:animate-none"}`}
        >
          {problem && <ImageOff className="size-ds-icon-md" aria-hidden="true" />}
        </span>
        {problem && <Problem name={attachment.name}>{problem}</Problem>}
        {/* A clip that cannot play here can still be saved and played elsewhere. */}
        {failed && <FileChip {...shown} />}
      </>
    );
  return video ? (
    <video
      data-inline-media="ready"
      controls
      playsInline
      preload="metadata"
      src={url}
      aria-label={attachment.name}
      onError={() => setFailed(true)}
      className={`${MEDIA} max-h-[28rem] bg-black`}
    />
  ) : (
    <audio
      data-inline-media="ready"
      controls
      preload="metadata"
      src={url}
      aria-label={attachment.name}
      onError={() => setFailed(true)}
      className="my-2 block w-full max-w-md"
    />
  );
}

/** Why the media is not there, with the file's name so the reply still says what it was. */
export function Problem({ name, children }: { name: string; children: ReactNode }) {
  return (
    <span data-inline-problem className="mb-2 block text-sm text-muted-foreground">
      <span className="mr-ds-2 text-foreground">{name}</span>
      {children}
    </span>
  );
}

function PageCard({ title, live, ...shown }: Shown & { title: string; live: boolean }) {
  const { item, attachment, index } = shown;
  const openTab = useContext(PageTabContext);
  const beside = useContext(PageBesideContext);
  const id = `page:${item.sessionId}:${item.id}:${index}`;
  // Open beside the chat, the page is not also run in the reply: the card is what is left of it.
  const besideNow = beside?.shown === id;
  const running = live && !besideNow;
  const { file, error, load } = useAttachment(shown, live);
  const [opening, setOpening] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const save = useSave(file, {
    name: attachment.name,
    load,
    className: "mobile-copy-button",
    onError: () => undefined,
  });
  const html = useMemo(() => {
    if (!file) return null;
    try {
      return canFrameMcpApps() ? demoDocument(file.data) : staticDemo(file.data);
    } catch {
      return null;
    }
  }, [file]);
  const open = async () => {
    if (opening) return;
    setOpening(true);
    setFailure(null);
    try {
      if (pageTabs && (beside || openTab)) {
        if (besideNow) return;
        const page = await load();
        const opened = {
          id,
          name: attachment.name,
          ...(title === attachment.name ? {} : { title }),
          mime: page.mime,
          data: page.data,
        };
        // Beside the chat it came from; where there is no chat to sit beside, a tab of the project.
        if (beside) beside.open(opened);
        else openTab?.(opened);
      } else {
        // Called from the click itself, before anything is awaited: a browser only opens a tab then.
        await openDemo(
          attachment.name,
          load().then((page) => page.data),
        );
      }
    } catch (cause) {
      setFailure(cause instanceof Error ? cause.message : "Could not open this page.");
    } finally {
      setOpening(false);
    }
  };
  const problem =
    failure ?? save.error ?? error ?? (file && !html ? "The page could not open." : null);
  return (
    <span
      data-inline-page={running ? "live" : "row"}
      className={`${MEDIA.replace("max-w-md", "max-w-full")} bg-surface-raised`}
    >
      <span className="flex items-center gap-ds-2 py-ds-1 pr-ds-2 pl-ds-3">
        <FileCode className="size-ds-icon-sm shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate text-ui font-medium" title={attachment.name}>
          {title}
        </span>
        {save.button}
        <Button
          size="sm"
          variant="secondary"
          disabled={opening}
          aria-pressed={beside ? besideNow : undefined}
          data-page-open={id}
          aria-label={`Open ${title}`}
          onClick={() => void open()}
        >
          {opening ? "Opening…" : "Open"}
        </Button>
      </span>
      {problem && (
        <span role="alert" className="block border-t px-ds-3 py-ds-2 text-sm text-muted-foreground">
          {problem}
        </span>
      )}
      {running && !error && (
        <span className="block border-t">
          {html ? (
            <Suspense fallback={<PageLoading title={title} />}>
              <PageFrame inline name={title} html={html} />
            </Suspense>
          ) : (
            !problem && <PageLoading title={title} />
          )}
        </span>
      )}
    </span>
  );
}

function PageLoading({ title }: { title: string }) {
  return (
    <span
      role="status"
      aria-label={`Loading ${title}`}
      className="block h-96 animate-pulse bg-muted/60 motion-reduce:animate-none"
    />
  );
}

/** Saved through the browser or the system's download in one press, with no dialog. */
function FileChip(shown: Shown) {
  const { attachment } = shown;
  const { load } = useAttachment(shown, false);
  const [state, setState] = useState<"idle" | "saving" | "saved">("idle");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (state !== "saved") return;
    const timer = setTimeout(() => setState("idle"), 2000);
    return () => clearTimeout(timer);
  }, [state]);
  const save = async () => {
    if (state === "saving") return;
    setState("saving");
    setError(null);
    try {
      const file = await load();
      await saveAttachment({ ...file, name: downloadName(file.name, file.mime) });
      setState("saved");
    } catch (cause) {
      setState("idle");
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };
  return (
    <>
      <button
        type="button"
        data-file-chip
        aria-label={`Download ${attachment.name}`}
        aria-busy={state === "saving" || undefined}
        onClick={() => void save()}
        className="my-1 inline-flex max-w-full items-center gap-2 rounded-md border px-2.5 py-2 align-middle text-sm hover:bg-muted focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-none aria-busy:cursor-progress"
      >
        <File className="size-ds-icon-sm shrink-0" aria-hidden="true" />
        <span className="truncate">{attachment.name}</span>
        {state === "saving" ? (
          <LoaderCircle
            className="size-ds-icon-sm shrink-0 animate-spin text-muted-foreground motion-reduce:animate-none"
            aria-hidden="true"
          />
        ) : state === "saved" ? (
          <Check className="size-ds-icon-sm shrink-0 text-muted-foreground" aria-hidden="true" />
        ) : (
          <Download className="size-ds-icon-sm shrink-0 text-muted-foreground" aria-hidden="true" />
        )}
      </button>
      {error && <Problem name={attachment.name}>{error}</Problem>}
    </>
  );
}
