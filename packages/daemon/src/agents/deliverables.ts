import {
  closeSync,
  copyFileSync,
  constants,
  fstatSync,
  mkdirSync,
  openSync,
  readSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { randomUUID } from "node:crypto";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";
import { MAX_ATTACHMENT_READ_BYTES, MAX_MESSAGE_IMAGES, type AgentUpload } from "@concors/protocol";
import { safeFileName } from "./attachments.ts";
import { imageMime } from "./images.ts";

function attachmentLinks(markdown: string): Set<string> {
  const prose = markdown.replace(/^(```|~~~)[^\n]*\n[\s\S]*?(?:^\1[^\n]*$|(?![\s\S]))/gm, "");
  const links = new Set<string>();
  for (const match of prose.matchAll(
    /(`+)[\s\S]*?\1|(?<!\\|!)\[(?:\\.|[^\]\\])*\]\(\s*(attachment:[^\s()<>]+)\s*\)/g,
  )) {
    if (match[2] && match[2].length <= 4096) links.add(match[2]);
  }
  return links;
}

/** The bytes of a regular file no larger than `limit`, or null: never a link, device or pipe. */
export function readRegularFile(file: string, limit: number): Buffer | null {
  let fd: number | undefined;
  try {
    fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > limit) return null;
    const bytes = Buffer.alloc(stat.size);
    for (let offset = 0; offset < bytes.length;) {
      const count = readSync(fd, bytes, offset, bytes.length - offset, offset);
      if (!count) return null;
      offset += count;
    }
    if (fstatSync(fd).size !== bytes.length) return null;
    return bytes;
  } catch {
    return null;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/** Whether a file reads as text, so its kept copy previews as the file would have opened. */
function isText(bytes: Buffer): boolean {
  if (bytes.subarray(0, 8192).includes(0)) return false;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

/** Told from the bytes, as uploads are: the chat draws an image or text only when the type says so. */
function keptMime(name: string, bytes: Buffer): string {
  if (/\.html?$/i.test(name)) return "text/html";
  return imageMime(bytes) ?? (isText(bytes) ? "text/plain" : "application/octet-stream");
}

/** Writes a kept copy into its own folder under `destination`, or returns null when it cannot. */
export function saveKeptFile(destination: string, name: string, bytes: Buffer): AgentUpload | null {
  const uploadId = randomUUID();
  const target = join(destination, uploadId);
  try {
    mkdirSync(target, { recursive: true, mode: 0o700 });
    writeFileSync(join(target, safeFileName(name)), bytes, { flag: "wx", mode: 0o600 });
  } catch {
    try {
      rmSync(target, { recursive: true, force: true });
    } catch {
      // Cleanup must not interrupt the reply when storage is unavailable.
    }
    return null;
  }
  return { uploadId, name, mime: keptMime(name, bytes), size: bytes.length };
}

function snapshot(root: string, source: string, limit: number) {
  try {
    const path = decodeURIComponent(source.slice("attachment:".length));
    if (!path || isAbsolute(path) || /^[a-z]:/i.test(path)) return null;
    const file = realpathSync(resolve(root, path));
    const local = relative(root, file);
    if (!local || isAbsolute(local) || local === ".." || local.startsWith(".." + sep)) return null;
    const bytes = readRegularFile(file, limit);
    return bytes && { name: basename(path).slice(-200), bytes };
  } catch {
    return null;
  }
}

export function keepDeliverables(
  markdown: string,
  directory: string,
  destination: string,
  count: number,
): { source: string; attachment: AgentUpload }[] {
  const links = attachmentLinks(markdown);
  if (!links.size || count <= 0) return [];
  let root: string;
  try {
    root = realpathSync(directory);
  } catch {
    return [];
  }
  const files: { source: string; attachment: AgentUpload }[] = [];
  let remaining = MAX_ATTACHMENT_READ_BYTES;
  for (const source of links) {
    const file = snapshot(root, source, remaining);
    if (!file) continue;
    const attachment = saveKeptFile(destination, file.name, file.bytes);
    if (!attachment) continue;
    files.push({ source, attachment });
    remaining -= file.bytes.length;
    if (files.length >= Math.min(count, MAX_MESSAGE_IMAGES) || !remaining) break;
  }
  return files;
}

/** A fork owns its files even after the original conversation is deleted. */
export function copyDeliverable(
  root: string,
  from: string,
  to: string,
  file: AgentUpload,
): AgentUpload {
  const uploadId = randomUUID();
  const target = join(root, to, uploadId);
  const name = safeFileName(file.name);
  mkdirSync(target, { recursive: true, mode: 0o700 });
  copyFileSync(
    join(root, from, file.uploadId, name),
    join(target, name),
    constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE,
  );
  return { ...file, uploadId };
}
