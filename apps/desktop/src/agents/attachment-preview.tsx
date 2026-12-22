import { lazy, Suspense, useContext, useEffect, useState, type ReactNode } from "react";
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
import { Check, Download, File, ImageOff, LoaderCircle, ZoomIn, ZoomOut } from "lucide-react";
import type { AgentAttachment, AgentItem } from "@concors/protocol";
import { Button } from "@/components/ui/button";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { canSaveFiles, saveAttachment, type FileToSave } from "@/tauri";
import { openDemo } from "@/tauri/open-page";
import { cachedAttachment, isPreviewableImage, loadAttachment } from "./attachment-cache";
import { downloadName } from "./download-name";
import { MAX_ZOOM, MIN_ZOOM, stepZoom } from "@/files/zoom";
import { ZoomableImage } from "@/files/zoomable-image";
import { CompactLayoutContext } from "@/components/compact-layout";
import { staticDemo } from "./static-demo";
const PdfView = lazy(() => import("@/files/pdf-view"));

/**
 * Saving a file from a preview, with its progress for the button and any error for the dialog.
 * With `lazy`, the button shows before the file is loaded, beside it in the message, and loads it
 * when pressed.
 */
function useSave(
  file: FileToSave | null,
  lazy?: {
    name: string;
    load: () => Promise<FileToSave>;
    className: string;
    onError: () => void;
  },
) {
  const [state, setState] = useState<"idle" | "saving" | "saved">("idle");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (state !== "saved") return;
    const timer = setTimeout(() => setState("idle"), 2000);
    return () => clearTimeout(timer);
  }, [state]);
  const save = async () => {
    const load = file ? async () => file : lazy?.load;
    if (!load || state === "saving") return;
    setState("saving");
    setError(null);
    try {
      const target = await load();
      await saveAttachment({ ...target, name: downloadName(target.name, target.mime) });
      setState("saved");
    } catch (cause) {
      setState("idle");
      setError(cause instanceof Error ? cause.message : String(cause));
      lazy?.onError();
    }
  };
  const name = file?.name ?? lazy?.name;
  const button = name ? (
    <SidebarTooltip
      place={lazy ? "above" : "title-bar"}
      content={state === "saved" ? (canSaveFiles ? "Saved to Downloads" : "Saved") : "Download"}
    >
      <Button
        variant="ghost"
        size="icon"
        aria-label={`Download ${name}`}
        className={lazy?.className}
        disabled={state === "saving"}
        onClick={() => void save()}
      >
        {state === "saving" ? (
          <LoaderCircle className="size-ds-icon-sm animate-spin" />
        ) : state === "saved" ? (
          <Check className="size-ds-icon-sm" />
        ) : (
          <Download className="size-ds-icon-sm" />
        )}
      </Button>
    </SidebarTooltip>
  ) : null;
  return { button, error };
}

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

/**
 * An attachment that is not an image: clicking opens it in a dialog. An `interactive` one is a demo
 * that opens in its own view, so its click opens that straight away and the dialog is only for what
 * went wrong.
 */
export function AttachmentPreview({
  item,
  attachment,
  index,
  label,
  interactive = false,
}: {
  item: AgentItem;
  attachment: { name: string; mime: string };
  index: number;
  label?: ReactNode;
  interactive?: boolean;
}) {
  const connection = useContext(TerminalConnectionContext);
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState<AgentAttachment | null>(null);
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
    interactive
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
  const demo = async () => {
    const attachment = value ?? (await load());
    const page = staticDemo(attachment.data);
    // Kept only once it could be read, so another click loads a damaged one again.
    setValue(attachment);
    return page;
  };
  const showDemo = async () => {
    if (opening) return;
    setOpening(true);
    setError(null);
    try {
      // Called from the click itself, before anything is awaited: a browser only opens a tab then.
      await openDemo(attachment.name, demo());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not open demo.");
      setOpen(true);
    } finally {
      setOpening(false);
    }
  };
  const show = async () => {
    setError(null);
    if (value) return;
    try {
      const attachment = await load();
      if (attachment.mime === "application/pdf" || /\.pdf$/i.test(attachment.name))
        setPdf(Uint8Array.from(atob(attachment.data), (char) => char.charCodeAt(0)));
      let previewText: string | null = null;
      if (
        attachment.mime.startsWith("text/") ||
        ["application/json", "application/xml"].includes(attachment.mime)
      ) {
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
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button
          type="button"
          // A demo opens in its own view: its button must not open, or announce, the dialog.
          {...(interactive && {
            "aria-haspopup": undefined,
            "aria-expanded": undefined,
            "aria-controls": undefined,
            "aria-busy": opening || undefined,
          })}
          onClick={(event) => {
            if (!interactive) return void show();
            event.preventDefault();
            void showDemo();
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
      {interactive && save.button}
      <DialogContent
        size="wide"
        closeLabel="Close attachment"
        className="max-w-5xl overflow-hidden"
        headerActions={interactive ? undefined : save.button}
      >
        <DialogHeader className={save.button && !interactive ? "pr-20" : undefined}>
          <DialogTitle className="truncate">{attachment.name}</DialogTitle>
          <DialogDescription className="sr-only">
            Attachment sent with this message.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          {interactive ? (
            <p role="alert">{error ?? save.error}</p>
          ) : error ? (
            <p role="alert">{error}</p>
          ) : !value ? (
            <p role="status">Loading attachment…</p>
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
          ) : text !== null ? (
            <pre className="text-sm break-words whitespace-pre-wrap">{text}</pre>
          ) : (
            <p className="text-sm">Download this attachment to open it.</p>
          )}
          {save.error && !interactive && (
            <p role="alert" className="mt-3 text-sm text-destructive">
              {save.error}
            </p>
          )}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
