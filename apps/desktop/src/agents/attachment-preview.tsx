import { lazy, Suspense, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { SentMedia } from "./attachment-media";
import { mediaType } from "./use-media-source";
import { useSave } from "./use-save";
import type { FileToSave } from "@/tauri";
import {
  Dialog,
  DialogContent,
  DialogBody,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogTrigger,
} from "@/components/ui/dialog";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { Check, File, ImageOff, LoaderCircle, ZoomIn, ZoomOut } from "lucide-react";
import type { AgentAttachment, AgentItem } from "@concors/protocol";
import { Button } from "@/components/ui/button";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { openDemo, pageTabs } from "@/tauri/open-page";
import { PageTabContext } from "@/files/context";
import {
  cachedAttachment,
  imageType,
  isPreviewableImage,
  loadAttachment,
} from "./attachment-cache";
import { MAX_ZOOM, MIN_ZOOM, stepZoom } from "@/files/zoom";
import { ZoomableImage } from "@/files/zoomable-image";
import { CompactLayoutContext } from "@/components/compact-layout";
const PdfView = lazy(() => import("@/files/pdf-view"));

/** A message's attachments: images as square thumbnails side by side, other files after them. */
export function MessageAttachments({
  item,
  className = "",
}: {
  item: AgentItem;
  className?: string;
}) {
  const attachments = (item.attachments ?? []).map((attachment, index) => ({ attachment, index }));
  if (!attachments.length) return null;
  const images = attachments.filter(({ attachment }) => isPreviewableImage(attachment.mime));
  const files = attachments.filter(({ attachment }) => !isPreviewableImage(attachment.mime));
  return (
    <div data-message-attachments className={`space-y-2 ${className}`}>
      {!!images.length && (
        <div className="flex flex-wrap gap-2">
          {images.map(({ attachment, index }) => (
            <ImageThumbnail key={index} item={item} attachment={attachment} index={index} />
          ))}
        </div>
      )}
      {!!files.length && (
        <div className="flex flex-wrap gap-2">
          {files.map(({ attachment, index }) => (
            <AttachmentPreview key={index} item={item} attachment={attachment} index={index} />
          ))}
        </div>
      )}
    </div>
  );
}

/** An attachment's image as a data URL, loaded once the message is on screen. */
function useAttachmentImage(item: AgentItem, index: number) {
  const connection = useContext(TerminalConnectionContext);
  const [value, setValue] = useState<AgentAttachment | null>(() =>
    cachedAttachment(item.sessionId, item.id, index),
  );
  const [failure, setFailure] = useState<string | null>(null);
  const error = failure ?? (!value && !connection ? "Reconnect to preview this image." : null);
  useEffect(() => {
    if (value || !connection) return;
    let current = true;
    loadAttachment(connection, item.sessionId, item.id, index)
      .then((loaded) => {
        if (current) setValue(loaded);
      })
      .catch((cause: unknown) => {
        if (current) setFailure(cause instanceof Error ? cause.message : "Could not load image");
      });
    return () => {
      current = false;
    };
  }, [connection, item.sessionId, item.id, index, value]);
  return { file: value, source: value && `data:${value.mime};base64,${value.data}`, error };
}

/**
 * Opens an image as large as the window allows when `children`, the trigger, is clicked, with a
 * button to save it unless `downloadable` is off.
 */
export function ImageViewer({
  file,
  name = file.name,
  description,
  downloadable = true,
  tooltip,
  children,
}: {
  file: FileToSave;
  /** The title to show, when it differs from the file's own name. */
  name?: string;
  description: string;
  downloadable?: boolean;
  tooltip?: string;
  children: ReactNode;
}) {
  return (
    <Dialog>
      <SidebarTooltip place="above" content={tooltip}>
        <DialogTrigger asChild>{children}</DialogTrigger>
      </SidebarTooltip>
      <ImageViewerContent
        file={file}
        name={name}
        description={description}
        downloadable={downloadable}
      />
    </Dialog>
  );
}

function ImageViewerContent({
  file,
  name,
  description,
  downloadable,
}: {
  file: FileToSave;
  name: string;
  description: string;
  downloadable: boolean;
}) {
  const save = useSave(downloadable ? file : null);
  const source = `data:${file.mime};base64,${file.data}`;
  const phone = useContext(CompactLayoutContext);
  // A sheet shows a screenshot no larger than the phone is wide: give it the screen and zoom.
  if (phone)
    return (
      <DialogContent
        size="fullscreen"
        closeLabel="Close image"
        headerActions={save.button}
        data-image-viewer="fullscreen"
      >
        <DialogHeader className="image-viewer-header">
          <DialogTitle className="truncate">{name}</DialogTitle>
          <DialogDescription className="sr-only">
            {description} Pinch or double tap to zoom.
          </DialogDescription>
        </DialogHeader>
        <ZoomableImage src={source} alt={name} />
        {save.error && (
          <p role="alert" className="image-viewer-error text-sm text-destructive">
            {save.error}
          </p>
        )}
      </DialogContent>
    );
  return (
    <DialogContent
      size="media"
      closeLabel="Close image"
      className="overflow-hidden"
      headerActions={save.button}
    >
      <DialogHeader className={save.button ? "pr-20" : undefined}>
        <DialogTitle className="truncate">{name}</DialogTitle>
        <DialogDescription className="sr-only">{description}</DialogDescription>
      </DialogHeader>
      <DialogBody className="flex flex-col items-center gap-3">
        {/* As large as the image itself, never past the window: tall images scale to fit. */}
        <img
          className="block max-h-[calc(100dvh-9rem)] max-w-full object-contain"
          src={source}
          alt={name}
        />
        {save.error && (
          <p role="alert" className="text-sm text-destructive">
            {save.error}
          </p>
        )}
      </DialogBody>
    </DialogContent>
  );
}

/**
 * An image the agent showed, drawn where it put it in the message, at a readable size. Clicking
 * opens it at full size.
 */
export function InlineImage({ item, index, alt }: { item: AgentItem; index: number; alt: string }) {
  const attachment = item.attachments?.[index];
  const { file, source, error } = useAttachmentImage(item, index);
  const name = alt || attachment?.name || "Image";
  if (!file || !source)
    return (
      <span
        data-inline-image={error ? "failed" : "loading"}
        role="img"
        aria-label={error ? `${name}: ${error}` : `Loading ${name}`}
        title={error ?? name}
        className={`my-2 flex h-40 w-full max-w-md items-center justify-center rounded-lg border bg-muted/60 text-muted-foreground ${error ? "" : "animate-pulse"}`}
      >
        {error && <ImageOff className="size-ds-icon-md" aria-hidden="true" />}
      </span>
    );
  return (
    <ImageViewer
      file={file}
      name={name}
      tooltip={name}
      description="Image the agent showed in its reply."
    >
      <button
        type="button"
        data-inline-image="ready"
        aria-label={`Open ${name}`}
        className="my-2 block max-w-full cursor-pointer overflow-hidden rounded-lg border hover:opacity-95 focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-none"
      >
        <img className="block max-h-[28rem] max-w-full object-contain" src={source} alt={name} />
      </button>
    </ImageViewer>
  );
}

/**
 * Shows the image itself, loaded as soon as the message is on screen; the one this client just
 * sent is already in memory. Clicking opens it at full size.
 */
export function ImageThumbnail({
  item,
  attachment,
  index,
}: {
  item: AgentItem;
  attachment: { name: string; mime: string };
  index: number;
}) {
  const { file, source, error } = useAttachmentImage(item, index);
  const tile =
    "relative flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-muted/60";
  if (!file || !source)
    return (
      <div
        data-image-attachment={error ? "failed" : "loading"}
        role="img"
        aria-label={error ? `${attachment.name}: ${error}` : `Loading ${attachment.name}`}
        title={error ?? attachment.name}
        className={`${tile} ${error ? "text-muted-foreground" : "animate-pulse"}`}
      >
        {error && <ImageOff className="size-ds-icon-md" aria-hidden="true" />}
      </div>
    );
  return (
    <ImageViewer
      file={file}
      name={attachment.name}
      tooltip={attachment.name}
      description="Image sent with this message."
    >
      <button
        type="button"
        data-image-attachment="ready"
        aria-label={`Open ${attachment.name}`}
        className={`${tile} cursor-pointer hover:opacity-90 focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-none`}
      >
        <img className="size-full object-cover" src={source} alt={attachment.name} />
      </button>
    </ImageViewer>
  );
}

// Loaded on use: the Markdown renderer draws this module's previews, so neither can import the other.
const KeptMarkdown = lazy(() =>
  import("./markdown").then(({ AgentMarkdown }) => ({ default: AgentMarkdown })),
);
const isMarkdownName = (name: string) => /\.(?:md|markdown|mdx)$/i.test(name);

const isText = (mime: string) =>
  mime.startsWith("text/") || ["application/json", "application/xml"].includes(mime);
const isPdf = ({ name, mime }: { name: string; mime: string }) =>
  mime === "application/pdf" || /\.pdf$/i.test(name);

/**
 * HTML deliverables open directly, and so does an image. Media, PDFs and text open in a dialog. A
 * file the chat cannot show downloads, since a dialog would have nothing in it but that button.
 */
export function AttachmentPreview({
  item,
  attachment,
  index,
  label,
  autoOpen,
  onDone,
}: {
  item: AgentItem;
  attachment: { name: string; mime: string };
  index: number;
  label?: ReactNode;
  /** Opens as soon as it appears: it took the place of a link the person just clicked. */
  autoOpen?: boolean;
  /** Called once what was opened is closed or handed on, where the link should come back. */
  onDone?: () => void;
}) {
  const htmlPreview = item.kind === "assistant" && attachment.mime === "text/html";
  const connection = useContext(TerminalConnectionContext);
  // In a project's chat, a page opens in a tab there; anywhere else, in the browser.
  const openTab = useContext(PageTabContext);
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState<AgentAttachment | null>(null);
  const media = value && mediaType(value);
  const image = value && imageType(value);
  // What the dialog has a reader for. Anything else is loaded first: an image opens once it can be
  // drawn, and the rest may turn out to have nothing to show.
  const readable = !!mediaType(attachment) || isPdf(attachment) || isText(attachment.mime);
  const mayDownload = !htmlPreview && !readable && !isPreviewableImage(attachment.mime);
  const [text, setText] = useState<string | null>(null);
  const [pdf, setPdf] = useState<Uint8Array | null>(null);
  const [zoom, setZoom] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  const load = async () => {
    if (!connection) throw new Error("Reconnect to preview this attachment.");
    return loadAttachment(connection, item.sessionId, item.id, index);
  };
  // A demo opens on click, so its download sits beside it in the message rather than in a dialog.
  const save = useSave(
    value,
    htmlPreview
      ? {
          name: attachment.name,
          // Not kept: only an opened demo is, once it could be read.
          load,
          className: "mobile-copy-button ml-ds-1 inline-flex align-middle",
          // What went wrong shows in the dialog, as a demo's other errors do.
          onError: () => {
            setError(null);
            setOpen(true);
          },
        }
      : undefined,
  );
  const loadPage = async () => {
    if (value) return value;
    const page = await load();
    // Validate the bytes before caching them so a failed read can be retried.
    atob(page.data);
    setValue(page);
    return page;
  };
  const showDemo = async () => {
    if (opening) return;
    setOpening(true);
    setError(null);
    try {
      if (pageTabs && openTab) {
        const page = await loadPage();
        openTab({
          id: `page:${item.sessionId}:${item.id}:${index}`,
          name: attachment.name,
          mime: page.mime,
          data: page.data,
        });
        onDone?.();
        return;
      }
      // Called from the click itself, before anything is awaited: a browser only opens a tab then.
      await openDemo(
        attachment.name,
        loadPage().then((page) => page.data),
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not open demo.");
      setOpen(true);
      return;
    } finally {
      setOpening(false);
    }
    onDone?.();
  };
  const show = async () => {
    setError(null);
    if (value) return;
    try {
      const attachment = await load();
      if (isPdf(attachment))
        setPdf(Uint8Array.from(atob(attachment.data), (char) => char.charCodeAt(0)));
      let previewText: string | null = null;
      if (isText(attachment.mime)) {
        try {
          previewText = new TextDecoder().decode(
            Uint8Array.from(atob(attachment.data), (c) => c.charCodeAt(0)),
          );
        } catch {
          throw new Error("This attachment is damaged and could not be previewed.");
        }
      }
      setText(previewText);
      setValue(attachment);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not load attachment");
    }
  };
  const showOrDownload = async () => {
    if (opening) return;
    setOpening(true);
    setError(null);
    try {
      const file = value ?? (await load());
      setValue(file);
      // A file that could not be saved opens the dialog to say so.
      if (imageType(file) || !(await save.save(file))) setOpen(true);
      else onDone?.();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load attachment");
      setOpen(true);
    } finally {
      setOpening(false);
    }
  };
  const opened = useRef(false);
  useEffect(() => {
    if (!autoOpen || opened.current) return;
    opened.current = true;
    // After this render, as the click it stands in for would have been.
    queueMicrotask(() => {
      if (htmlPreview) return void showDemo();
      if (!readable) return void showOrDownload();
      setOpen(true);
      void show();
    });
  });
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) onDone?.();
      }}
    >
      <DialogTrigger asChild>
        <button
          type="button"
          aria-busy={opening || undefined}
          // A demo opens in its own view and other files may just download: neither button may
          // open, or announce, the dialog.
          {...((htmlPreview || mayDownload) && {
            "aria-haspopup": undefined,
            "aria-expanded": undefined,
            "aria-controls": undefined,
          })}
          onClick={(event) => {
            if (!htmlPreview && readable) return void show();
            event.preventDefault();
            void (htmlPreview ? showDemo() : showOrDownload());
          }}
          className={
            label === undefined
              ? "flex max-w-full items-center gap-2 rounded-md border px-2.5 py-2 text-sm hover:bg-muted"
              : "inline cursor-pointer text-primary underline underline-offset-2 aria-busy:cursor-progress"
          }
        >
          {label ?? (
            <>
              <File className="size-ds-icon-sm shrink-0" />
              <span className="truncate">{attachment.name}</span>
            </>
          )}
          {opening && (
            <LoaderCircle
              className="ml-ds-1 inline size-ds-icon-xs shrink-0 animate-spin motion-reduce:animate-none"
              aria-hidden="true"
            />
          )}
        </button>
      </DialogTrigger>
      {htmlPreview && save.button}
      {mayDownload && save.saved && (
        <span role="status" className="ml-ds-1 inline-flex align-middle">
          <Check className="size-ds-icon-xs" aria-hidden="true" />
          <span className="sr-only">{save.saved}</span>
        </span>
      )}
      {image ? (
        <ImageViewerContent
          file={{ ...value, mime: image }}
          name={attachment.name}
          description="Image sent with this message."
          downloadable
        />
      ) : (
        <DialogContent
          size={media ? (media.startsWith("video/") ? "media" : "default") : "wide"}
          closeLabel="Close attachment"
          className={media ? "overflow-hidden" : "max-w-5xl overflow-hidden"}
          headerActions={htmlPreview ? undefined : save.button}
        >
          <DialogHeader className={save.button && !htmlPreview ? "pr-20" : undefined}>
            <DialogTitle className="truncate">{attachment.name}</DialogTitle>
            <DialogDescription className="sr-only">
              Attachment sent with this message.
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            {htmlPreview ? (
              <p role="alert">{error ?? save.error}</p>
            ) : error ? (
              <p role="alert">{error}</p>
            ) : !value ? (
              <p role="status">Loading attachment…</p>
            ) : media ? (
              <SentMedia file={value} type={media} />
            ) : pdf ? (
              <div className="flex min-h-0 flex-col gap-2">
                <div
                  role="group"
                  aria-label="PDF zoom"
                  className="flex shrink-0 items-center justify-end gap-1"
                >
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Zoom out"
                    disabled={zoom <= MIN_ZOOM}
                    onClick={() => setZoom(stepZoom(zoom, -1))}
                  >
                    <ZoomOut className="size-ds-icon-sm" />
                  </Button>
                  <Button
                    variant="ghost"
                    aria-label={`Zoom ${Math.round(zoom * 100)}%, reset to fit`}
                    onClick={() => setZoom(1)}
                  >
                    {Math.round(zoom * 100)}%
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Zoom in"
                    disabled={zoom >= MAX_ZOOM}
                    onClick={() => setZoom(stepZoom(zoom, 1))}
                  >
                    <ZoomIn className="size-ds-icon-sm" />
                  </Button>
                </div>
                <div className="h-[min(60dvh,40rem)] min-h-48">
                  <Suspense fallback={<p role="status">Opening PDF…</p>}>
                    <PdfView data={pdf} name={attachment.name} zoom={zoom} onZoom={setZoom} />
                  </Suspense>
                </div>
              </div>
            ) : text !== null && item.kind === "assistant" && isMarkdownName(attachment.name) ? (
              // Read, as the file's own tab shows it. Its links stay text: they pointed at files
              // beside the original, and the copy has none beside it.
              <div data-kept-markdown>
                <Suspense fallback={<p role="status">Loading attachment…</p>}>
                  <KeptMarkdown shared>{text}</KeptMarkdown>
                </Suspense>
              </div>
            ) : text !== null ? (
              <pre className="text-sm break-words whitespace-pre-wrap">{text}</pre>
            ) : null}
            {save.error && !htmlPreview && (
              <p role="alert" className="mt-3 text-sm text-destructive">
                {save.error}
              </p>
            )}
          </DialogBody>
        </DialogContent>
      )}
    </Dialog>
  );
}
