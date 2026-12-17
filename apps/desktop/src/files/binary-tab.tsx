import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
import { FILE_DOWNLOAD_CAPABILITY, FILE_RANGE_DOWNLOAD_CAPABILITY } from "@concors/protocol";
import { Button } from "@/components/ui/button";
import type { OpenFile } from "./context";
import { decodeBase64 } from "./download";
import { formatSize } from "./file-size";
import { extraImageMime, type BinaryPreviewKind } from "./preview-kind";
import { useFileRequest } from "./use-file-request";

const SpreadsheetView = lazy(() => import("./spreadsheet-view"));
const DocumentView = lazy(() => import("./document-view"));
const HEX_BYTES = 256;

export function BinaryFileTab({
  file,
  kind,
}: {
  file: OpenFile;
  kind: BinaryPreviewKind | "binary";
}) {
  const { available, capabilities, request } = useFileRequest(file);
  const range = kind === "binary" && capabilities.includes(FILE_RANGE_DOWNLOAD_CAPABILITY);
  const supported = range || capabilities.includes(FILE_DOWNLOAD_CAPABILITY);
  const ready = available && supported;
  const { target } = file.document;
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{
    attempt: number;
    data?: string;
    size?: number;
    error?: string;
  }>();
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    const settle = (value: Omit<NonNullable<typeof result>, "attempt">) => {
      if (!cancelled) setResult({ attempt, ...value });
    };
    request(
      range
        ? { kind: "download-range", ...target, offset: 0, length: HEX_BYTES }
        : { kind: "download", ...target },
    ).then(
      (outcome) => {
        if (outcome.status === "downloaded" || outcome.status === "range") {
          const { data, size } = outcome.status === "downloaded" ? outcome.download : outcome.range;
          settle({
            data: kind === "binary" ? data.slice(0, Math.ceil(HEX_BYTES / 3) * 4) : data,
            size,
          });
        } else {
          settle({ error: "message" in outcome ? outcome.message : "Could not open this file." });
        }
      },
      (cause: unknown) =>
        settle({ error: cause instanceof Error ? cause.message : "Could not open this file." }),
    );
    return () => {
      cancelled = true;
    };
  }, [ready, range, request, target, attempt, kind]);

  const busy = ready && result?.attempt !== attempt;
  const data = result?.data;
  const bytes = useMemo(
    () => (data === undefined || kind === "extra-image" ? null : decodeBase64(data)),
    [data, kind],
  );
  const name = file.path.split("/").pop() ?? file.path;
  const mime = kind === "extra-image" ? extraImageMime(file.path) : null;
  return (
    <section
      aria-label={`File ${file.path}`}
      className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden border-t"
    >
      <div data-file-toolbar className="flex shrink-0 items-center gap-1.5 border-b px-3 py-2">
        <span
          data-file-path
          title={`${file.directory}/${file.path}`}
          className="min-w-20 flex-1 truncate font-mono text-ui text-muted-foreground"
        >
          {file.path}
        </span>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label="Reload file from disk"
          disabled={!ready || busy}
          onClick={() => setAttempt((value) => value + 1)}
        >
          <RefreshCw />
        </Button>
      </div>
      {result?.error && (
        <p role="alert" className="border-b px-3 py-2 text-ui text-destructive">
          {result.error}
        </p>
      )}
      <div className="min-h-0 min-w-0 flex-1 overflow-hidden">
        <Suspense fallback={<Message>Opening preview…</Message>}>
          {data !== undefined && mime ? (
            <ImagePreview key={result?.attempt} src={`data:${mime};base64,${data}`} name={name} />
          ) : bytes && kind === "spreadsheet" ? (
            <SpreadsheetView data={bytes} path={file.path} />
          ) : bytes && kind === "document" ? (
            <DocumentView key={result?.attempt} data={bytes} />
          ) : bytes && kind === "binary" ? (
            <HexPreview bytes={bytes.subarray(0, HEX_BYTES)} size={result?.size ?? bytes.length} />
          ) : (
            <Message>
              {!available
                ? "Disconnected. Reconnect to this machine to open this file."
                : !supported
                  ? "Update this machine’s Concors service from Machines to preview this file."
                  : busy
                    ? "Reading file…"
                    : "Choose another file or retry with Reload."}
            </Message>
          )}
        </Suspense>
      </div>
      <div className="shrink-0 border-t px-3 py-1 font-mono text-xs text-muted-foreground">
        Read-only preview{result?.size !== undefined ? `, ${formatSize(result.size)}` : ""}
      </div>
    </section>
  );
}

export function ImagePreview({ src, name }: { src: string; name: string }) {
  const [failedSource, setFailedSource] = useState<string>();
  if (failedSource === src)
    return (
      <Message>This image couldn’t be displayed. It may be damaged or unsupported here.</Message>
    );
  return (
    <div className="flex h-full items-center justify-center bg-muted/50 p-4">
      <img
        src={src}
        alt={name}
        onError={() => setFailedSource(src)}
        className="max-h-full max-w-full object-contain"
      />
    </div>
  );
}

function HexPreview({ bytes, size }: { bytes: Uint8Array; size: number }) {
  const lines: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += 16) {
    const row = Array.from(bytes.subarray(offset, offset + 16));
    const hex = row.map((byte) => byte.toString(16).padStart(2, "0")).join(" ");
    const characters = row
      .map((byte) => (byte >= 32 && byte <= 126 ? String.fromCharCode(byte) : "."))
      .join("");
    lines.push(`${offset.toString(16).padStart(8, "0")}  ${hex.padEnd(47)}  ${characters}`);
  }
  return (
    <div className="selectable h-full overflow-auto p-4">
      <p className="mb-3 text-sm text-muted-foreground">
        No viewer for this format. Showing {bytes.length < size ? "the first " : ""}
        {bytes.length} bytes.
      </p>
      <pre aria-label="Hex preview" className="font-mono text-ui">
        {lines.join("\n")}
      </pre>
    </div>
  );
}

function Message({ children }: { children: React.ReactNode }) {
  return (
    <p role="status" className="p-4 text-sm text-muted-foreground">
      {children}
    </p>
  );
}
