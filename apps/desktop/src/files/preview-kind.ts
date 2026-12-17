/** Files a tab shows read-only instead of in the editor. The machine checks the actual bytes. */
export type PreviewKind = "pdf" | "image" | "video" | "audio" | BinaryPreviewKind;
export type BinaryPreviewKind = "spreadsheet" | "document" | "extra-image";

export function previewKind(path: string): PreviewKind | null {
  if (/\.pdf$/i.test(path)) return "pdf";
  if (/\.(png|jpe?g|gif|webp)$/i.test(path)) return "image";
  if (videoMime(path)) return "video";
  if (audioMime(path)) return "audio";
  if (/\.(xlsx|xls|xlsm|xlsb|ods)$/i.test(path)) return "spreadsheet";
  if (/\.docx$/i.test(path)) return "document";
  if (extraImageMime(path)) return "extra-image";
  return null;
}

export function textPreviewKind(path: string): "markdown" | "table" | "svg" | null {
  if (/\.(md|markdown)$/i.test(path)) return "markdown";
  if (/\.(csv|tsv)$/i.test(path)) return "table";
  if (/\.svg$/i.test(path)) return "svg";
  return null;
}

export function extraImageMime(path: string): string | null {
  if (/\.bmp$/i.test(path)) return "image/bmp";
  if (/\.ico$/i.test(path)) return "image/x-icon";
  if (/\.avif$/i.test(path)) return "image/avif";
  return null;
}

/** The type a video tab tells the player; whether it can really play it is the webview's call. */
export function videoMime(path: string): string | null {
  if (/\.(mp4|m4v)$/i.test(path)) return "video/mp4";
  if (/\.mov$/i.test(path)) return "video/quicktime";
  if (/\.webm$/i.test(path)) return "video/webm";
  if (/\.ogv$/i.test(path)) return "video/ogg";
  return null;
}

export function audioMime(path: string): string | null {
  if (/\.mp3$/i.test(path)) return "audio/mpeg";
  if (/\.wav$/i.test(path)) return "audio/wav";
  if (/\.(ogg|oga|opus)$/i.test(path)) return "audio/ogg";
  if (/\.flac$/i.test(path)) return "audio/flac";
  if (/\.m4a$/i.test(path)) return "audio/mp4";
  if (/\.aac$/i.test(path)) return "audio/aac";
  return null;
}
