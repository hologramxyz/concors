/**
 * Keeps a copy of the files a reply names, so their links still open after the original is moved
 * or deleted: a worktree removed, a branch switched, a temp folder emptied. Files shared as
 * `attachment:` links are kept by `deliverables.ts`; this covers the far more common plain mention
 * ("Saved to docs/plan.md").
 *
 * A reply can name anything, so what is copied is deliberately limited: only files inside the
 * agent's folder, or ones its own edit tool wrote during the same turn; never anything that looks
 * like a secret; and within the size and count limits attachments already have. A file written
 * outside the agent's folder by a shell command leaves no record of who wrote it and is not kept.
 */
import { realpathSync, statSync } from "node:fs";
import { basename, isAbsolute, relative, resolve, sep } from "node:path";
import {
  findFileMentions,
  isFileMention,
  MAX_ATTACHMENT_READ_BYTES,
  MAX_MESSAGE_IMAGES,
  namedFileSource,
  type AgentUpload,
  type UnkeptReason,
} from "@concors/protocol";
import { readRegularFile, saveKeptFile } from "./deliverables.ts";
import { imageMime } from "./images.ts";

/** How many mentions of one reply are looked at: a long listing of files is not a hand-over. */
const MAX_MENTIONS = 24;
/** One reply's searches for names that are not where they were written share this much time. */
const LOCATE_MS = 3000;

const SECRET_FOLDERS = new Set([".ssh", ".aws", ".gnupg", ".kube", ".docker", ".azure", ".gcloud"]);
const SECRET_NAME =
  /^(?:\.env(?:\..*)?|\.envrc|\.npmrc|\.netrc|\.pypirc|\.pgpass|\.htpasswd|id_(?:rsa|dsa|ecdsa|ed25519)(?:\..*)?|.*\.(?:pem|key|p12|pfx|jks|keystore|kdbx|ppk|asc|gpg))$|(?:^|[._-])(?:secrets?|credentials?|passwords?|tokens?)(?:[._-]|$)/i;

/** Whether a path reads as holding credentials, by its name or a folder it sits in. */
export function isSecretPath(path: string): boolean {
  const parts = path.split(/[\\/]+/).filter(Boolean);
  return (
    parts.slice(0, -1).some((part) => SECRET_FOLDERS.has(part)) ||
    SECRET_NAME.test(parts.at(-1) ?? "")
  );
}

/** The files a reply names, as the chat links them: plain mentions and relative Markdown links. */
export function namedFiles(markdown: string): string[] {
  const prose = markdown.replace(/^(```|~~~)[^\n]*\n[\s\S]*?(?:^\1[^\n]*$|(?![\s\S]))/gm, "");
  const found = new Set<string>();
  const text = prose.replace(
    /(`+)([\s\S]*?)\1|(!?)\[(?:\\.|[^\]\\])*\]\(\s*([^\s()<>]+)[^)]*\)/g,
    (_whole, ticks: string | undefined, code: string, image: string, target: string) => {
      if (ticks) {
        if (isFileMention(code)) found.add(code.trim());
      } else if (!image && !/^(?:[a-z][a-z\d+.-]*:|#|\/\/)/i.test(target)) {
        const [only] = findFileMentions(target);
        if (only?.href === target) found.add(target);
      }
      return " ";
    },
  );
  for (const mention of findFileMentions(text)) found.add(mention.href);
  const sources = new Set<string>();
  for (const href of found) sources.add(namedFileSource(href));
  return [...sources].slice(0, MAX_MENTIONS).map((source) => source.slice("file:".length));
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

function inside(root: string, file: string): boolean {
  const local = relative(root, file);
  return !!local && !isAbsolute(local) && local !== ".." && !local.startsWith(".." + sep);
}

function real(path: string): string | null {
  try {
    return realpathSync(path);
  } catch {
    return null;
  }
}

export interface NamedFileOptions {
  /** The agent's folder, which relative names are read against. */
  directory: string;
  /** Where kept copies go. */
  destination: string;
  /** How many files this reply may still keep. */
  count: number;
  /** Paths the agent's edit tool wrote during this turn: the only files kept from outside its folder. */
  edited: readonly string[];
  /** Finds a name that is not where it was written, best match first, as opening its link does. */
  locate(root: string, path: string, ms: number): Promise<string[]>;
  /** Asked after the search, before anything is written: false once the reply's chat is gone. */
  wanted?(): boolean;
  /** Told of each file that would have been kept but for a limit, so its link can say which. */
  skipped?(source: string, reason: UnkeptReason): void;
}

function size(file: string): number {
  try {
    return statSync(file).size;
  } catch {
    return 0;
  }
}

export async function keepNamedFiles(
  markdown: string,
  { directory, destination, count, edited, locate, wanted, skipped }: NamedFileOptions,
): Promise<{ source: string; attachment: AgentUpload }[]> {
  const names = namedFiles(markdown);
  const root = names.length ? real(directory) : null;
  if (!root) return [];
  const written = edited.map((path) => resolve(root, path));
  let remaining = MAX_ATTACHMENT_READ_BYTES;
  const read = (name: string, file: string | null) => {
    if (!file || isSecretPath(file) || isSecretPath(name)) return null;
    const bytes = readRegularFile(file, remaining);
    if (bytes) remaining -= bytes.length;
    else if (size(file) > remaining) skipped?.(namedFileSource(name), "size");
    return bytes && { name: basename(file).slice(-200), bytes };
  };
  // Files that are where the reply says are read at once, before anything is awaited: a queued
  // follow-up may already be rewriting them. The exact path wins, as it does when a link opens.
  const limit = Math.max(0, Math.min(count, MAX_MESSAGE_IMAGES));
  let taken = 0;
  const found = names.map((name) => {
    const literal = resolve(root, name);
    const file = real(literal);
    const allowed = file && (inside(root, file) || written.includes(literal));
    // No more than can be kept, so files past the limit do not use up the size allowance.
    const copy = allowed && taken < limit ? read(name, file) : null;
    if (copy) taken++;
    else if (allowed && taken >= limit && !isSecretPath(file) && !isSecretPath(name))
      skipped?.(namedFileSource(name), "count");
    return { name, searched: !!file, copy };
  });
  const deadline = Date.now() + LOCATE_MS;
  for (const entry of found) {
    if (entry.searched || isAbsolute(entry.name) || !limit) continue;
    // A live file picker can offer several matches. An automatic attachment has no
    // such choice, and the most recently modified file can belong to another project.
    const edits = [...new Set(written.filter((path) => path.endsWith(sep + entry.name)))];
    if (edits.length > 1) continue;
    let file = edits[0] ? real(edits[0]) : null;
    if (!edits.length && Date.now() < deadline)
      try {
        const matches = await locate(root, entry.name, deadline - Date.now());
        if (matches.length !== 1) continue;
        const [match] = matches;
        const located = match ? real(resolve(root, match)) : null;
        if (located && inside(root, located)) file = located;
      } catch {
        // A name the search will not take is simply not kept.
      }
    entry.copy = read(entry.name, file);
  }
  const files: { source: string; attachment: AgentUpload }[] = [];
  if (wanted && !wanted()) return files;
  for (const { name, copy } of found) {
    if (!copy) continue;
    if (files.length >= limit) {
      skipped?.(namedFileSource(name), "count");
      continue;
    }
    const attachment = saveKeptFile(
      destination,
      copy.name,
      copy.bytes,
      // Told from the bytes, as uploads are: the chat draws an image only when the type says so.
      /\.html?$/i.test(copy.name)
        ? "text/html"
        : (imageMime(copy.bytes) ?? (isText(copy.bytes) ? "text/plain" : undefined)),
    );
    if (!attachment) continue;
    files.push({ source: namedFileSource(name), attachment });
  }
  return files;
}
