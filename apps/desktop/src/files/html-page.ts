/**
 * Packs a web page from the agent's machine into one HTML file a browser can open on its own: the
 * stylesheets, scripts, images and fonts it loads from beside it are written into it. The page
 * names those files relative to itself, and they exist only on the machine; opened as it is, the
 * page showed without its styles, scripts or pictures. Addresses on the web stay as they are.
 */

import type { DaemonConnection } from "@concors/daemon-client";
import type { FileLinkTarget } from "./context";
import { downloadProjectFile } from "./download";

/** The most of any one file written into a page: past this it is left as a reference. */
const MAX_PAGE_FILE_BYTES = 20 * 1024 * 1024;

export const isHtmlPath = (path: string) => /\.html?$/i.test(path);

/** Reads a file of the page's project, by its path in the project; null if it cannot be read. */
export type ReadProjectFile = (path: string) => Promise<Uint8Array | null>;

const TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  svg: "image/svg+xml",
  ico: "image/x-icon",
  bmp: "image/bmp",
  woff: "font/woff",
  woff2: "font/woff2",
  ttf: "font/ttf",
  otf: "font/otf",
  mp4: "video/mp4",
  webm: "video/webm",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  ogg: "audio/ogg",
  css: "text/css",
  js: "text/javascript",
  json: "application/json",
};

function typeOf(path: string) {
  return TYPES[path.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream";
}

/**
 * The project path a reference in the page (or one of its stylesheets) names, resolved from the
 * file it appears in; null for anything that is not a file beside it: a web address, a data URI,
 * an anchor, or a path from the machine's root.
 */
export function besidePath(reference: string, from: string): string | null {
  const trimmed = reference.trim();
  if (!trimmed || /^(#|\/|[a-z][a-z0-9+.-]*:)/i.test(trimmed)) return null;
  let path: string;
  try {
    path = decodeURIComponent(trimmed.split(/[?#]/)[0] ?? "");
  } catch {
    return null;
  }
  const parts = from.split("/").slice(0, -1);
  // A page named by its full path on the machine keeps its leading "/" (an empty first part).
  const root = from.startsWith("/") ? 1 : 0;
  for (const part of path.split("/")) {
    if (!part || part === ".") continue;
    if (part !== "..") parts.push(part);
    else if (parts.length <= root) return null;
    else parts.pop();
  }
  return parts.join("/") || null;
}

function base64(bytes: Uint8Array) {
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

const CSS_URL = /url\(\s*(['"]?)([^'")]+)\1\s*\)/g;

export async function bundlePage(
  html: string,
  pagePath: string,
  read: ReadProjectFile,
): Promise<string> {
  const page = new DOMParser().parseFromString(html, "text/html");
  const files = new Map<string, Promise<Uint8Array | null>>();
  const file = (path: string) => {
    let pending = files.get(path);
    if (!pending) files.set(path, (pending = read(path).catch(() => null)));
    return pending;
  };
  const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
  const dataUri = async (reference: string, from: string) => {
    const path = besidePath(reference, from);
    const bytes = path ? await file(path) : null;
    return path && bytes ? `data:${typeOf(path)};base64,${base64(bytes)}` : null;
  };
  const css = async (source: string, from: string) => {
    const found = [...source.matchAll(CSS_URL)];
    const uris = await Promise.all(found.map((match) => dataUri(match[2] ?? "", from)));
    let index = 0;
    return source.replace(CSS_URL, (match) => {
      const uri = uris[index++];
      return uri ? `url("${uri}")` : match;
    });
  };
  const work: Promise<void>[] = [];
  for (const link of page.querySelectorAll<HTMLLinkElement>('link[rel~="stylesheet" i][href]'))
    work.push(
      (async () => {
        const path = besidePath(link.getAttribute("href") ?? "", pagePath);
        const bytes = path ? await file(path) : null;
        if (!path || !bytes) return;
        const style = page.createElement("style");
        const media = link.getAttribute("media");
        if (media) style.setAttribute("media", media);
        style.textContent = await css(text(bytes), path);
        link.replaceWith(style);
      })(),
    );
  for (const script of page.querySelectorAll<HTMLScriptElement>("script[src]"))
    work.push(
      (async () => {
        const path = besidePath(script.getAttribute("src") ?? "", pagePath);
        const bytes = path ? await file(path) : null;
        if (!bytes) return;
        script.removeAttribute("src");
        // A closing tag inside the code would end the script early once it is written inline.
        script.textContent = text(bytes).replace(/<\/script/gi, "<\\/script");
      })(),
    );
  const sources: [string, string][] = [
    ["img, source, video, audio, embed, input[type='image' i]", "src"],
    ["video", "poster"],
    ["link[rel~='icon' i]", "href"],
  ];
  for (const [selector, attribute] of sources)
    for (const element of page.querySelectorAll(selector)) {
      const reference = element.getAttribute(attribute);
      if (reference)
        work.push(
          dataUri(reference, pagePath).then((uri) => {
            if (uri) element.setAttribute(attribute, uri);
          }),
        );
    }
  for (const style of page.querySelectorAll("style"))
    work.push(
      css(style.textContent ?? "", pagePath).then((source) => {
        style.textContent = source;
      }),
    );
  for (const element of page.querySelectorAll<HTMLElement>("[style]"))
    work.push(
      css(element.getAttribute("style") ?? "", pagePath).then((source) => {
        element.setAttribute("style", source);
      }),
    );
  await Promise.all(work);
  return `${page.doctype ? "<!DOCTYPE html>\n" : ""}${page.documentElement.outerHTML}`;
}

/**
 * The page at `target` on the machine, packed with the files beside it. `html` is the page as the
 * person has it open, unsaved edits included; without it the saved page is read.
 */
export async function projectPage(
  connection: DaemonConnection,
  target: FileLinkTarget,
  html?: string,
): Promise<string> {
  const source = html ?? new TextDecoder().decode(await downloadProjectFile(connection, target));
  return bundlePage(source, target.path, (path) =>
    downloadProjectFile(connection, { ...target, path }, undefined, {
      maxBytes: MAX_PAGE_FILE_BYTES,
    }),
  );
}
