import type { FileChange, FileEntry } from "@concors/protocol";
import type { DirectoryListing } from "./directory-cache";

/** Project paths are relative and use forward slashes; the project's own folder is "". */
export const baseName = (path: string) => path.slice(path.lastIndexOf("/") + 1);
export const parentOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));
export const joinPath = (folder: string, name: string) => (folder ? `${folder}/${name}` : name);
export const isWithin = (folder: string, path: string) =>
  !folder || path === folder || path.startsWith(`${folder}/`);
export const isHiddenPath = (path: string) => path.split("/").some((part) => part.startsWith("."));

/** Every folder above a path, outermost first. */
export function ancestorsOf(path: string): string[] {
  const parts = path.split("/").slice(0, -1);
  return parts.map((_, index) => parts.slice(0, index + 1).join("/"));
}

/** Without what a folder in the list already brings along. */
export const topmost = (paths: readonly string[]) =>
  paths.filter((path) => !paths.some((other) => other !== path && isWithin(other, path)));

/** Where a path is after `from` became `to`, or null when it was not inside it. */
export const movedPath = (path: string, from: string, to: string) =>
  path === from ? to : path.startsWith(`${from}/`) ? to + path.slice(from.length) : null;

export const visibleEntries = (entries: readonly FileEntry[], showHidden: boolean) =>
  showHidden ? entries : entries.filter((entry) => !entry.name.startsWith("."));

type Peek = (path: string) => DirectoryListing | undefined;

/**
 * A folder holding nothing but one folder shares its row with it, and so on down, as far as has
 * been loaded. What creating or opening means for the row is the last of them.
 */
export function folderChain(path: string, peek: Peek, showHidden: boolean): string[] {
  const chain = [path];
  for (
    let next = onlyFolder(peek(path), showHidden);
    next;
    next = onlyFolder(peek(next), showHidden)
  )
    chain.push(next);
  return chain;
}
export function onlyFolder(listing: DirectoryListing | undefined, showHidden: boolean) {
  if (!listing || listing.truncated) return null;
  const entries = visibleEntries(listing.entries, showHidden);
  const only = entries[0];
  return entries.length === 1 && only?.kind === "directory" ? only.path : null;
}

export interface NewEntryCheck {
  /** Where it would be created. */
  path: string;
  /** Folders on the way that do not exist yet. */
  creates: string[];
  exists: boolean;
}
/**
 * What a name typed into the tree would create. It answers from what is already loaded, so a
 * folder nobody opened is left out rather than guessed at; the machine has the last word.
 */
export function checkNewEntry(folder: string, typed: string, peek: Peek): NewEntryCheck | null {
  const text = typed.trim().replaceAll("\\", "/");
  // A leading slash starts from the project instead of the selected folder.
  const parts = text.split("/").filter((part) => part && part !== ".");
  const name = parts.pop();
  if (!name) return null;
  let at = text.startsWith("/") ? "" : folder;
  const creates: string[] = [];
  let known = true;
  for (const part of parts) {
    const listing: DirectoryListing | undefined = known && !creates.length ? peek(at) : undefined;
    const next = joinPath(at, part);
    if (creates.length) creates.push(part);
    else if (!listing || listing.truncated) known = false;
    else if (!listing.entries.some((entry) => entry.name === part)) creates.push(part);
    at = next;
  }
  return {
    path: joinPath(at, name),
    creates,
    exists: known && !creates.length && !!peek(at)?.entries.some((entry) => entry.name === name),
  };
}

/** How many changed files each folder holds, at any depth. */
export function changesByFolder(changes: readonly FileChange[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const { path } of changes)
    for (const folder of ancestorsOf(path)) counts.set(folder, (counts.get(folder) ?? 0) + 1);
  return counts;
}
